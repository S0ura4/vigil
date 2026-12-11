#!/usr/bin/env bash
# Vigil server agent: install, update or remove. Read-only checkups, outgoing HTTPS only.
#   connect:  curl -fsSL https://VIGIL/agent/install.sh | sudo bash -s -- --url https://VIGIL --code CODE
#   update :  same command without --code
#   remove :  curl -fsSL https://VIGIL/agent/install.sh | sudo bash -s -- --remove
set -euo pipefail
main() {
  local url="" code="" remove=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --url) url="${2:-}"; shift 2 ;;
      --code) code="${2:-}"; shift 2 ;;
      --remove) remove=1; shift ;;
      *) echo "Unknown option: $1" >&2; exit 1 ;;
    esac
  done
  local lib=/usr/local/lib/vigil-agent unit=/etc/systemd/system/vigil-agent.service conf=/etc/vigil-agent/config.json
  [ "$(id -u)" = 0 ] || { echo "Please run this with sudo." >&2; exit 1; }
  if [ "$remove" = 1 ]; then
    systemctl disable --now vigil-agent.service 2>/dev/null || true
    rm -f "$unit" "$lib/vigil-agent.py" "$conf"
    rmdir "$lib" /etc/vigil-agent 2>/dev/null || true
    systemctl daemon-reload
    echo "Vigil agent removed."
    exit 0
  fi
  local need
  for need in python3 curl systemctl; do command -v "$need" >/dev/null || { echo "Missing: $need" >&2; exit 1; }; done
  [ -d /etc/nginx ] || { echo "This agent finds sites through nginx, and /etc/nginx is not here." >&2; exit 1; }
  case "$url" in https://*|http://127.0.0.1:*) ;; *) echo "Use --url https://your-vigil-address" >&2; exit 1 ;; esac
  [ -n "$code" ] || [ -f "$conf" ] || { echo "Use --code with the code from Vigil's Servers page." >&2; exit 1; }

  mkdir -p "$lib"
  curl -fsSL "$url/agent/vigil-agent.py" -o "$lib/vigil-agent.py.new"
  python3 -c 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())' "$lib/vigil-agent.py.new"
  chmod 755 "$lib/vigil-agent.py.new"; mv "$lib/vigil-agent.py.new" "$lib/vigil-agent.py"
  if [ -n "$code" ]; then python3 "$lib/vigil-agent.py" enroll --url "$url" --code "$code"; fi

  cat > "$unit" <<'UNIT'
[Unit]
Description=Vigil server agent (read-only checkups)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/env python3 /usr/local/lib/vigil-agent/vigil-agent.py run
Restart=always
RestartSec=30
# It can look, not touch: the whole file system is read-only for it, and it may not take much of the machine.
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
CapabilityBoundingSet=CAP_DAC_READ_SEARCH CAP_SYS_PTRACE
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
MemoryMax=200M
CPUQuota=25%
Nice=10

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable vigil-agent.service >/dev/null 2>&1
  systemctl restart vigil-agent.service
  echo "Vigil agent is running. Sites found on this server:"
  python3 "$lib/vigil-agent.py" sites | sed 's/^/  /'
}
main "$@"
