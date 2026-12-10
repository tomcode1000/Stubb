#!/usr/bin/env bash
# Pull the latest Stubb from GitHub, rebuild the web app and restart. Run on the server:
#   bash /opt/stubb/deploy/update.sh
# The Fiber nodes keep running; the drops database (data/) and keys (keys/) are kept.
set -euo pipefail
cd /opt/stubb
git pull --ff-only
npm ci
npm run web:build
sudo systemctl restart stubb
sleep 15
sudo systemctl --no-pager status stubb | head -n 5
