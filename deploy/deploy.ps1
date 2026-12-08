# Push Vigil to the server and (re)deploy. Uses your ~/.ssh/config host alias.
#   powershell -ExecutionPolicy Bypass -File D:\vigil\deploy\deploy.ps1
#   powershell -ExecutionPolicy Bypass -File D:\vigil\deploy\deploy.ps1 -Server openvpn -Domain records.milologic.com
param(
  [string]$Server = "openvpn",
  [string]$Domain = "records.milologic.com",
  [string]$RemoteDir = "/var/www/vigil"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$tgz  = Join-Path $env:TEMP "vigil-deploy.tgz"

Write-Host "==> Packing $root" -ForegroundColor Cyan
if (Test-Path $tgz) { Remove-Item $tgz }
tar.exe -czf $tgz --exclude=node_modules --exclude=.next --exclude=.git --exclude=.env -C $root .
if ($LASTEXITCODE -ne 0) { throw "tar failed" }

Write-Host "==> Uploading to ${Server}" -ForegroundColor Cyan
scp $tgz "${Server}:/tmp/vigil-deploy.tgz"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }

Write-Host "==> Running setup on ${Server} (sudo may ask for your password)" -ForegroundColor Cyan
$remote = "mkdir -p $RemoteDir && tar -xzf /tmp/vigil-deploy.tgz -C $RemoteDir && rm -f /tmp/vigil-deploy.tgz && sed -i 's/\r$//' $RemoteDir/deploy/*.sh $RemoteDir/deploy/*.conf && bash $RemoteDir/deploy/server-setup.sh $Domain"
ssh -t $Server $remote
if ($LASTEXITCODE -ne 0) { throw "remote setup failed (exit $LASTEXITCODE)" }
Remove-Item $tgz -ErrorAction SilentlyContinue
