#!/usr/bin/env bash
# * * * * * flock -n /tmp/capstone-deploy.lock /opt/capstone/autopull.sh >> /var/log/capstone-autopull.log 2>&1
# chmod +x /opt/capstone/autopull.sh.
set -Eeuo pipefail
cd /opt/capstone

git fetch origin main --quiet
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)

if [[ "$LOCAL" != "$REMOTE" ]]; then
  echo "$(date -Is) new commit $REMOTE, deploying"
  git pull --ff-only origin main
  ./deploy.sh
  echo "$(date -Is) deploy finished"
fi