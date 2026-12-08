#!/usr/bin/env bash
# Vigil server setup. Idempotent: safe to re-run for every deploy.
#   bash deploy/server-setup.sh [domain]
# Env overrides: VIGIL_MODE=auto|nginx|tunnel
set -euo pipefail

DOMAIN="${1:-records.milologic.com}"
MODE="${VIGIL_MODE:-auto}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '\033[1;33m !! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m xx %s\033[0m\n' "$*"; exit 1; }

getenv() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
setenv() { if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi; }
port_used()  { $SUDO ss -Hltn "sport = :$1" 2>/dev/null | grep -q .; }
port_owner() { $SUDO ss -Hltnp "sport = :$1" 2>/dev/null | grep -o 'users:(("[^"]*' | head -1 | cut -d'"' -f2 || true; }

# ---------------------------------------------------------------- preflight
say "Preflight"
command -v docker >/dev/null || die "docker not installed -> curl -fsSL https://get.docker.com | sh"
DOCKER="docker"; docker ps >/dev/null 2>&1 || DOCKER="$SUDO docker"
$DOCKER compose version >/dev/null 2>&1 || die "docker compose v2 plugin missing -> apt-get install docker-compose-plugin"
command -v ss >/dev/null || die "ss (iproute2) missing"
command -v openssl >/dev/null || die "openssl missing"
info "docker: $($DOCKER --version)"
info "app dir: $APP_DIR"

# ---------------------------------------------------------------- .env
say ".env"
if [ ! -f .env ]; then
  cp .env.example .env
  setenv POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  setenv ADMIN_PASS "$(openssl rand -hex 16)"
  setenv SESSION_SECRET "$(openssl rand -hex 32)"
  info "created .env with generated DB + admin passwords"
fi
chmod 600 .env
setenv PUBLIC_BASE_URL "https://$DOMAIN"
[ "$(getenv POSTGRES_PASSWORD)" = "change-me" ] && setenv POSTGRES_PASSWORD "$(openssl rand -hex 24)"
[ "$(getenv ADMIN_PASS)" = "change-me-long-random" ] && setenv ADMIN_PASS "$(openssl rand -hex 16)"
[ -z "$(getenv SESSION_SECRET)" ] && setenv SESSION_SECRET "$(openssl rand -hex 32)"

# ---------------------------------------------------------------- web port
say "Host port for web (127.0.0.1 only)"
WEB_PORT=""
CUR="$(getenv VIGIL_WEB_PORT)"
if [ -n "$CUR" ]; then
  if ! port_used "$CUR" || $DOCKER ps --format '{{.Names}} {{.Ports}}' | grep -q "^vigil-web.*:$CUR->"; then WEB_PORT="$CUR"; fi
fi
if [ -z "$WEB_PORT" ]; then
  for p in $(seq 3100 3199); do port_used "$p" || { WEB_PORT="$p"; break; }; done
fi
[ -n "$WEB_PORT" ] || die "no free port in 3100-3199"
setenv VIGIL_WEB_PORT "$WEB_PORT"
info "web -> 127.0.0.1:$WEB_PORT"

# ---------------------------------------------------------------- docker subnet
say "Docker network subnet (must not overlap OpenVPN / existing networks)"
if $DOCKER network inspect vigil_net >/dev/null 2>&1; then
  SUBNET="$($DOCKER network inspect -f '{{range .IPAM.Config}}{{.Subnet}}{{end}}' vigil_net)"
  info "vigil_net exists: $SUBNET"
else
  USED="$(ip -4 route show 2>/dev/null | awk '{print $1}'; $DOCKER network ls -q | xargs -r $DOCKER network inspect -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' 2>/dev/null | tr ' ' '\n')"
  SUBNET=""
  for n in $(seq 231 250); do
    echo "$USED" | grep -qE "^10\.$n\.|^10\.0\.0\.0/8" || { SUBNET="10.$n.0.0/24"; break; }
  done
  [ -n "$SUBNET" ] || die "could not find a free 10.x subnet; set VIGIL_SUBNET in .env manually"
  info "picked $SUBNET"
fi
setenv VIGIL_SUBNET "$SUBNET"

# ---------------------------------------------------------------- front door
say "Front door for https://$DOMAIN"
O80="$(port_owner 80)"; O443="$(port_owner 443)"
info "port 80 : ${O80:-free}"
info "port 443: ${O443:-free}"
nginx_ok() { [ -z "$1" ] || [ "$1" = "nginx" ]; }
if [ "$MODE" = "auto" ]; then
  if nginx_ok "$O80" && nginx_ok "$O443"; then MODE="nginx"; else MODE="tunnel"; fi
fi
info "mode: $MODE"

if [ "$MODE" = "tunnel" ] && [ -z "$(getenv CF_TUNNEL_TOKEN)" ]; then
  die "Ports 80/443 are used by '${O80:-?}/${O443:-?}', so Nginx can't take them without breaking that service.
    Use a Cloudflare Tunnel instead (no inbound ports needed):
      1. Cloudflare dashboard -> Zero Trust -> Networks -> Tunnels -> Create tunnel (cloudflared) -> name 'vigil'
      2. Copy the token, then on this server:  echo 'CF_TUNNEL_TOKEN=<token>' >> $APP_DIR/.env
      3. Public hostname: $DOMAIN  ->  Service: HTTP  web:3000
         (delete the existing A record for $DOMAIN first, the tunnel creates a CNAME)
      4. Re-run:  bash $APP_DIR/deploy/server-setup.sh $DOMAIN"
fi

# ---------------------------------------------------------------- build + run
say "Build and start containers (first build takes a few minutes)"
PROFILE=(); [ "$MODE" = "tunnel" ] && PROFILE=(--profile tunnel)
$DOCKER compose "${PROFILE[@]}" build
$DOCKER compose "${PROFILE[@]}" up -d --remove-orphans

info "waiting for web..."
CODE=000
for _ in $(seq 1 40); do
  CODE="$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WEB_PORT/" || true)"
  case "$CODE" in 401|307) break;; esac
  sleep 3
done
case "$CODE" in 401|307) ;; *) false;; esac || { $DOCKER compose logs --tail=50 web migrate; die "web did not come up (last HTTP $CODE)"; }
info "web is up ($CODE = auth gate working)"

# ---------------------------------------------------------------- nginx
if [ "$MODE" = "nginx" ]; then
  say "Nginx reverse proxy"
  if ! command -v nginx >/dev/null; then
    command -v apt-get >/dev/null || die "nginx not installed and apt-get unavailable; install nginx and re-run"
    $SUDO apt-get update -qq && $SUDO DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx
  fi

  CERT_DIR=/etc/ssl/vigil
  $SUDO mkdir -p "$CERT_DIR"
  if [ ! -f "$CERT_DIR/origin.pem" ]; then
    info "no origin cert found -> generating self-signed (valid for Cloudflare SSL mode 'Full')"
    $SUDO openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
      -keyout "$CERT_DIR/origin.key" -out "$CERT_DIR/origin.pem" -subj "/CN=$DOMAIN" \
      -addext "subjectAltName=DNS:$DOMAIN" >/dev/null 2>&1
    $SUDO chmod 600 "$CERT_DIR/origin.key"
  fi

  if [ -d /etc/nginx/sites-available ]; then
    CONF=/etc/nginx/sites-available/vigil.conf; LINK=/etc/nginx/sites-enabled/vigil.conf
  else
    CONF=/etc/nginx/conf.d/vigil.conf; LINK=""
  fi
  LE_DIR="/etc/letsencrypt/live/$DOMAIN"
  render_vhost() {  # $1 cert, $2 key
    sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__PORT__|$WEB_PORT|g" -e "s|__CERT__|$1|g" -e "s|__KEY__|$2|g" \
      deploy/nginx-vigil.conf | $SUDO tee "$CONF" >/dev/null
    [ -n "$LINK" ] && $SUDO ln -sf "$CONF" "$LINK"
    $SUDO nginx -t
    if $SUDO systemctl is-active --quiet nginx; then $SUDO systemctl reload nginx; else $SUDO systemctl enable --now nginx; fi
  }

  # Self-signed first so nginx can load the vhost, then upgrade to Let's Encrypt.
  # certbot "certonly" never edits our vhost, so re-running this script stays idempotent.
  if [ ! -f "$LE_DIR/fullchain.pem" ] && command -v certbot >/dev/null; then
    render_vhost "$CERT_DIR/origin.pem" "$CERT_DIR/origin.key"
    info "requesting Let's Encrypt cert for $DOMAIN"
    $SUDO certbot certonly --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email \
      --deploy-hook "systemctl reload nginx" || warn "certbot failed; staying on self-signed (Cloudflare SSL 'Full' still works)"
  fi
  if [ -f "$LE_DIR/fullchain.pem" ]; then
    render_vhost "$LE_DIR/fullchain.pem" "$LE_DIR/privkey.pem"; info "TLS: Let's Encrypt"
  else
    render_vhost "$CERT_DIR/origin.pem" "$CERT_DIR/origin.key"; info "TLS: self-signed"
  fi
  info "nginx: $CONF"

  if command -v ufw >/dev/null && $SUDO ufw status 2>/dev/null | grep -q "Status: active"; then
    $SUDO ufw allow 80/tcp >/dev/null; $SUDO ufw allow 443/tcp >/dev/null
    info "ufw: allowed 80,443/tcp"
  fi

  CODE="$(curl --noproxy '*' -sk -o /dev/null -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" || true)"
  case "$CODE" in 401|307) info "nginx -> web OK";; *) warn "nginx local test returned $CODE";; esac
fi

# ---------------------------------------------------------------- summary
say "Done"
cat <<EOF
    URL        : https://$DOMAIN
    Login      : $(getenv ADMIN_USER) / $(getenv ADMIN_PASS)
    Mode       : $MODE
    Web port   : 127.0.0.1:$WEB_PORT
    Subnet     : $SUBNET
    .env       : $APP_DIR/.env   (add GRAPH_* and TELEGRAM_* there, then re-run this script)

    Cloudflare : DNS record for $DOMAIN must be Proxied (orange cloud).
                 SSL/TLS mode: Full. For Full (strict), put a Cloudflare Origin Certificate at
                 /etc/ssl/vigil/origin.pem + origin.key and run: sudo systemctl reload nginx
    Logs       : cd $APP_DIR && $DOCKER compose logs -f worker web
EOF
