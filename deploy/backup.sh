#!/usr/bin/env bash
# Nightly: pg_dump + a tar of the photos directory, each encrypted with `age` to a key the owner
# holds (the private key is NOT on this server), 30 of each kept (SEC-42).
# Restore: see DEPLOY.md ("Restore drill").
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
# shellcheck disable=SC1091
. ./.env
set +a
: "${AGE_RECIPIENT:?AGE_RECIPIENT is not set in .env}"
dir="${BACKUP_DIR:-/var/backups/child-monitor}"
photos="${PHOTOS_DIR:-/var/lib/child-monitor/photos}"
keep=30
stamp="$(date -u +%Y%m%dT%H%M%SZ)"

umask 077
mkdir -p "$dir"

# Written under a .partial name and renamed only when the whole pipeline succeeded.
docker compose exec -T db pg_dump -U postgres -Fc child_monitor \
  | age -r "$AGE_RECIPIENT" -o "$dir/db-$stamp.dump.age.partial"
mv "$dir/db-$stamp.dump.age.partial" "$dir/db-$stamp.dump.age"

tar -C "$photos" -cf - . | age -r "$AGE_RECIPIENT" -o "$dir/photos-$stamp.tar.age.partial"
mv "$dir/photos-$stamp.tar.age.partial" "$dir/photos-$stamp.tar.age"

for pattern in 'db-*.dump.age' 'photos-*.tar.age'; do
  # shellcheck disable=SC2012
  ls -1t "$dir"/$pattern 2>/dev/null | tail -n +"$((keep + 1))" | xargs -r rm --
done

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  rclone copy "$dir" "$BACKUP_RCLONE_REMOTE" --include '*.age'
fi
echo "backup ok: $stamp"
