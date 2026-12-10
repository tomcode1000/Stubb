#!/usr/bin/env bash
# One-time setup of Stubb on an Ubuntu 24.04 server (AWS Lightsail), next to any other sites on it.
# Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/tomcode1000/fairlock/main/deploy/lightsail-setup.sh -o stubb-setup.sh
#   bash stubb-setup.sh stubb.54-255-109-186.sslip.io
#
# It installs Node 22, Docker and Caddy if missing, clones the repo to /opt/stubb, builds the web app,
# starts Stubb's two Fiber nodes on the public Fiber testnet (Docker), opens the hub -> organizer
# channel, and runs the server as a service on 127.0.0.1:$PORT behind Caddy (HTTPS from Let's Encrypt).
# Other sites already in the Caddyfile are kept.
#
# Keys: the script stops and asks you to paste the key bundle into /opt/stubb/keys.bundle (one
# NAME=value per line: testnet keys only, plus the DeepSeek key). It never prints them.
set -euo pipefail
DOMAIN="${1:?usage: bash stubb-setup.sh your.domain}"
APP=/opt/stubb
PORT=8795

# --- tools -------------------------------------------------------------------------------------
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  sudo apt-get install -y curl gpg debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y caddy
fi
command -v git >/dev/null || sudo apt-get install -y git
command -v docker >/dev/null || { sudo apt-get update && sudo apt-get install -y --fix-missing docker.io; }
sudo systemctl enable --now docker
id -nG "$USER" | grep -qw docker || sudo usermod -aG docker "$USER"

# Two Fiber nodes and Node on a small box: make sure there is swap, so a spike can't kill the other sites.
if [ "$(swapon --show --noheadings | wc -l)" = 0 ]; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# On a first install, make sure no other site on this server already uses Stubb's ports.
if [ ! -f /etc/systemd/system/stubb.service ] && ! sudo docker ps -a --format '{{.Names}}' | grep -q '^stubb-testnet-'; then
  for p in $PORT 8401 8402 8238 8248; do
    if sudo ss -ltnH "sport = :$p" | grep -q .; then echo "port $p is already in use by something else on this server; stopping"; exit 1; fi
  done
fi

# --- code --------------------------------------------------------------------------------------
if [ ! -d "$APP/.git" ]; then
  sudo git clone https://github.com/tomcode1000/fairlock.git "$APP"
  sudo chown -R "$USER":"$USER" "$APP"
fi
cd "$APP"
npm ci
npm run web:build

# --- keys --------------------------------------------------------------------------------------
if [ ! -s "$APP/keys.bundle" ]; then
  touch "$APP/keys.bundle" && chmod 600 "$APP/keys.bundle"
  echo
  echo "Paste the key bundle now:  nano $APP/keys.bundle   (paste, Ctrl+O, Enter, Ctrl+X)"
  echo "Then run this script again:  bash stubb-setup.sh $DOMAIN"
  exit 0
fi
mkdir -p keys && chmod 700 keys
DEEPSEEK=""
while IFS='=' read -r name value; do
  name="${name//[$'\r\t ']/}"; value="${value//[$'\r\t ']/}"
  [ -z "$name" ] && continue
  case "$name" in
    DEEPSEEK_API_KEY) DEEPSEEK="$value" ;;
    *[!a-z0-9.-]*) echo "skipping a line with an unexpected name" ;;
    *) printf '%s\n' "$value" > "keys/$name"; chmod 600 "keys/$name" ;;
  esac
done < "$APP/keys.bundle"
for k in bsc-testnet-hub.key testnet-organizer.key testnet-hub.key testnet-fiber-hub.key testnet-fiber-organizer.key testnet-fiber-password; do
  [ -s "keys/$k" ] || { echo "keys/$k is missing from the bundle"; exit 1; }
done

if [ ! -f "$APP/.env" ]; then
  umask 077
  cat > "$APP/.env" <<ENV
DEEPSEEK_API_KEY=$DEEPSEEK
STUBB_ORIGIN=https://$DOMAIN
PORT=$PORT
STUBB_TRUST_PROXY=1
ENV
fi
chmod 600 "$APP/.env"

# --- Fiber nodes and the channel ----------------------------------------------------------------
sg docker -c "cd $APP && npx tsx scripts/testnet-nodes.mts"
echo "Waiting for both nodes to sync with the Fiber testnet..."
for i in $(seq 1 60); do
  if curl -s -X POST -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"node_info","params":[]}' http://127.0.0.1:8402 | grep -q '"result"'; then break; fi
  sleep 5
done
sg docker -c "cd $APP && npx tsx scripts/testnet-channel.mts 1500"

# --- the service --------------------------------------------------------------------------------
sudo tee /etc/systemd/system/stubb.service >/dev/null <<UNIT
[Unit]
Description=Stubb
After=network-online.target docker.service
Wants=docker.service

[Service]
User=$USER
WorkingDirectory=$APP
EnvironmentFile=$APP/.env
ExecStart=$APP/node_modules/.bin/tsx src/server/main.ts
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable stubb
sudo systemctl restart stubb

# Add this site to the Caddyfile without touching the others. The new file is checked first and only
# then swapped in, so a mistake can't take other sites down.
if ! sudo grep -q "^$DOMAIN {" /etc/caddy/Caddyfile 2>/dev/null; then
  NEW=$(mktemp)
  sudo cat /etc/caddy/Caddyfile > "$NEW" 2>/dev/null || true
  cat >> "$NEW" <<CADDY

$DOMAIN {
  encode gzip
  reverse_proxy 127.0.0.1:$PORT
}
CADDY
  sudo caddy validate --config "$NEW" --adapter caddyfile
  sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-stubb 2>/dev/null || true
  sudo cp "$NEW" /etc/caddy/Caddyfile
  rm -f "$NEW"
fi
sudo systemctl enable caddy
sudo systemctl reload caddy

shred -u "$APP/keys.bundle" 2>/dev/null || rm -f "$APP/keys.bundle"
sleep 20
sudo systemctl --no-pager status stubb | head -n 5
echo
echo "Done: https://$DOMAIN/"
echo "Logs: journalctl -u stubb -f      Update later: bash $APP/deploy/update.sh"
