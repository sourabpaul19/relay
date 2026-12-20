#!/bin/sh
# Nightly backup of the database and uploaded media. Run from the project folder on the server.
# Cron example (2:30am daily, keeps 14 days):
#   30 2 * * * cd /opt/relay && ./scripts/backup.sh >> backups/backup.log 2>&1
set -eu
KEEP_DAYS="${KEEP_DAYS:-14}"
DIR="$(pwd)/backups"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"

docker compose exec -T postgres pg_dump -U relay -d relay --format=custom > "$DIR/db-$STAMP.dump"
docker compose exec -T app tar -czf - -C /app uploads > "$DIR/uploads-$STAMP.tar.gz"

find "$DIR" -name 'db-*.dump' -mtime +"$KEEP_DAYS" -delete
find "$DIR" -name 'uploads-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: db-$STAMP.dump uploads-$STAMP.tar.gz"
# Copy $DIR off the server too (e.g. rclone to S3/Backblaze); a backup on the same disk isn't enough.
