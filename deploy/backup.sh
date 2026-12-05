#!/usr/bin/env bash
# Nightly backup. Cron: 30 2 * * * /opt/dilber/deploy/backup.sh >> /var/log/dilber-backup.log 2>&1
# Then copy $DEST off the VPS (e.g. rclone/rsync). DOCS_ENC_KEY is never included.
set -euo pipefail
APP_DIR=${APP_DIR:-/opt/dilber/apps/api}
DB=${DB:-$APP_DIR/data/dilber.db}
DOCS=${DOCS:-$APP_DIR/data/docs}
DEST=${DEST:-/var/backups/dilber}
STAMP=$(date +%F)
mkdir -p "$DEST"
sqlite3 "$DB" ".backup '$DEST/dilber-$STAMP.db'"
tar -czf "$DEST/docs-$STAMP.tar.gz" -C "$(dirname "$DOCS")" "$(basename "$DOCS")"   # files are already encrypted
find "$DEST" -type f -mtime +14 -delete
echo "$(date -Is) backup ok"
