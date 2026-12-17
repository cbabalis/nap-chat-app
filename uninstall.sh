#!/usr/bin/env bash
# Takes Nap Chat off this server again, from this folder:   ./uninstall.sh
#
# Stops and deletes the containers and the app image, takes the site out of the Caddy on this
# server (its file and the import line run.sh added; Caddy checks your config before it is
# reloaded, so the other sites keep working), and removes the firewall rules, their boot service
# and the backup timer. Your folder (the git clone and .env), the database volume
# (child-monitor_db-data), the photos and the backups stay: ./install.sh puts everything back.
# Asks first.
#   ./uninstall.sh --purge-data   also deletes the database volume and the photos (asks to type DELETE)
set -euo pipefail

[ "$(id -u)" = 0 ] || exec sudo bash "$0" "$@"

ETC="${ETC:-/etc}"                     # only changed by tests
CADDY_MAIN="$ETC/caddy/Caddyfile"
CADDY_SITE="$ETC/caddy/child-monitor.caddy"

fail() { echo "✗ $*" >&2; exit 1; }

cd "$(dirname "$0")"
PURGE=0
[ "${1:-}" = "--purge-data" ] && PURGE=1
if [ -t 0 ]; then
  read -r -p "Take Nap Chat off this server? [y/N] " REPLY || true
  case $REPLY in [yY]*) ;; *) echo "Nothing changed."; exit 0 ;; esac
fi
if [ "$PURGE" = 1 ]; then
  read -r -p "This also deletes the database and the photos. Type DELETE to continue: " REPLY || true
  [ "$REPLY" = DELETE ] || { echo "Nothing changed."; exit 0; }
fi

# Caddy first, so the address stops pointing at an app that's gone.
if [ -f "$CADDY_SITE" ] || grep -qF "import $CADDY_SITE" "$CADDY_MAIN"; then
  cp -p "$CADDY_MAIN" "$CADDY_MAIN.before-uninstall-child-monitor"
  # The two lines run.sh added (the comment and the import), nothing else.
  sed -i -e "\\|^# Nap Chat (added by its run.sh)$|d" -e "\\|^import $CADDY_SITE$|d" "$CADDY_MAIN"
  [ -f "$CADDY_SITE" ] && mv -f "$CADDY_SITE" "$CADDY_SITE.removed"
  if ! errors=$(caddy validate --adapter caddyfile --config "$CADDY_MAIN" 2>&1); then
    echo "$errors" | tail -n 5 >&2
    mv -f "$CADDY_MAIN.before-uninstall-child-monitor" "$CADDY_MAIN"
    [ -f "$CADDY_SITE.removed" ] && mv -f "$CADDY_SITE.removed" "$CADDY_SITE"
    fail "Caddy rejected the config without the app (above), so nothing was changed. Does another line import $CADDY_SITE?"
  fi
  rm -f "$CADDY_SITE.removed"
  systemctl reload caddy
  echo "✓ The site is out of Caddy (your Caddyfile as it was: $CADDY_MAIN.before-uninstall-child-monitor)"
fi

if [ "$PURGE" = 1 ]; then
  photos=$(grep -m1 '^PHOTOS_DIR=' .env 2>/dev/null | cut -d= -f2- || true)
  docker compose down --rmi local --remove-orphans --volumes 2>/dev/null || true
  rm -rf "${photos:-/var/lib/child-monitor/photos}"
  echo "✓ The containers, image, database and photos are gone"
else
  docker compose down --rmi local --remove-orphans 2>/dev/null || true
  echo "✓ The containers and image are gone (database volume and photos kept)"
fi
docker image rm child-monitor-app:latest >/dev/null 2>&1 || true

systemctl disable --quiet --now child-monitor-backup.timer 2>/dev/null || true
rm -f "$ETC/systemd/system/child-monitor-backup.service" "$ETC/systemd/system/child-monitor-backup.timer"
systemctl disable --quiet --now child-monitor-firewall 2>/dev/null || true
rm -f "$ETC/systemd/system/child-monitor-firewall.service" "$ETC/child-monitor.nft"
systemctl daemon-reload
nft delete table inet child_monitor 2>/dev/null || true
echo "✓ The firewall rules, backup timer and boot services are gone"
echo "This folder and its .env are kept: ./install.sh sets it all up again. Backups in /var/backups/child-monitor stay."
