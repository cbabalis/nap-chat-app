#!/usr/bin/env bash
# Start or update Nap Chat. Run it on the server, in this folder (your git clone). To update:
#   git pull && ./run.sh
#
# Rebuilds the app with the latest Node and Alpine fixes, restarts it, removes its previous
# build, and checks that https://<your domain> answers. Ends with "✓ Up" only if the
# containers are healthy AND the confinement proof passed: the app container is kept away from
# this server and, on the internet, from everything but HTTPS (for reminders) by firewall rules,
# and if that doesn't hold it is deleted.
# Needs ./install.sh to have run once (it runs this too).
set -euo pipefail

# Needs root (Docker, Caddy, nftables): runs itself again with sudo.
[ "$(id -u)" = 0 ] || exec sudo bash "$0" "$@"

ETC="${ETC:-/etc}"                     # only changed by tests
CADDY_MAIN="$ETC/caddy/Caddyfile"
CADDY_SITE="$ETC/caddy/child-monitor.caddy"
ADDED_IMPORT=0

fail() { echo "✗ $*" >&2; exit 1; }
# A setting from .env. Docker Compose would take the last of two lines for one setting and
# this script the first, so two are refused.
env_value() {
  [ "$(grep -c "^$1=" .env || true)" -le 1 ] || fail "$1 is set more than once in .env: keep one line."
  { grep -m1 "^$1=" .env || true; } | cut -d= -f2-
}
public_ip() { ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") print $(i + 1)}'; }

# Root builds and runs files from this folder, so only root or the folder's owner may change
# them.
check_folder() {
  local f
  for f in . deploy deploy/Caddyfile deploy/firewall.nft deploy/db-init.sh deploy/backup.sh docker-compose.yml Dockerfile; do
    [ -z "$(find "$f" -maxdepth 0 -perm -0002)" ] || fail "Any user of this server can change $PWD/$f, and root runs it: chmod o-w it first."
  done
  [[ $PWD =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "Keep this folder at a plain path (letters, digits, . _ - /), not $PWD."
}

# Whether your Caddyfile imports our file already: by name, or with a pattern such as
# /etc/caddy/*.caddy.
caddy_imports_site() {
  local word pattern dir
  dir=$(dirname "$CADDY_MAIN")
  while read -r word pattern _; do
    [ "$word" = import ] && [ -n "$pattern" ] || continue
    [[ $pattern = /* ]] || pattern="$dir/$pattern"
    # shellcheck disable=SC2053  # the pattern is meant as a glob
    [[ $CADDY_SITE == $pattern ]] && return 0
  done < "$CADDY_MAIN"
  return 1
}

# Our site block for the Caddy on the server, in our own file, which your Caddyfile imports. The
# first time, that one import line is added at the end of your Caddyfile, after a copy of it
# is kept as Caddyfile.before-child-monitor. A change goes in whole, is validated with your
# whole config, is undone if Caddy rejects it or this script stops halfway, and only then is
# Caddy reloaded.
update_host_caddy() {
  local main="$CADDY_MAIN" site="$CADDY_SITE" tpl new errors access=''
  if [ -n "$ALLOW_FROM" ]; then
    access=$'\t# Only these addresses may open it (ALLOW_FROM in .env).\n'
    access+=$'\t@outside not remote_ip '"$ALLOW_FROM"$'\n'
    access+=$'\trespond @outside "Not available from this network." 403\n'
  fi
  tpl=$(<deploy/Caddyfile)
  new=${tpl//'{$DOMAIN}'/"$DOMAIN"}
  new=${new//'{$APP_PORT}'/"$APP_PORT"}
  new=${new//'{$ACCESS}'/"$access"}
  if caddy_imports_site && [ -f "$site" ] && [ "$new" = "$(cat "$site")" ]; then return; fi  # already up to date
  [ -f "$site" ] && cp -p "$site" "$site.before"
  trap put_back_caddy EXIT
  trap 'exit 130' INT TERM HUP
  printf '%s\n' "$new" > "$site.new" && chmod 644 "$site.new" && mv -f "$site.new" "$site"
  if ! caddy_imports_site; then
    cp -p "$main" "$main.before-child-monitor"
    ADDED_IMPORT=1
    printf '\n# Nap Chat (added by its run.sh)\nimport %s\n' "$site" >> "$main"
  fi
  if ! errors=$(caddy validate --adapter caddyfile --config "$main" 2>&1); then
    echo "$errors" | tail -n 5 >&2
    fail "Caddy rejected the config (above): your Caddyfile and the app's file are back as they were, Caddy wasn't reloaded.
  A wrong answer? ./install.sh --reconfigure"
  fi
  trap - EXIT INT TERM HUP
  rm -f "$site.before"
  [ "$ADDED_IMPORT" = 0 ] || echo "✓ Added 'import $site' to $main (the old one: $main.before-child-monitor)"
  systemctl reload caddy
  echo "✓ Caddy on the server serves https://$DOMAIN${ALLOW_FROM:+ (only from $ALLOW_FROM)}"
}

# Your Caddyfile and the app's file as they were before update_host_caddy.
put_back_caddy() {
  if [ -f "$CADDY_SITE.before" ]; then mv -f "$CADDY_SITE.before" "$CADDY_SITE"; else rm -f "$CADDY_SITE"; fi
  rm -f "$CADDY_SITE.new"
  if [ "$ADDED_IMPORT" = 1 ]; then mv -f "$CADDY_MAIN.before-child-monitor" "$CADDY_MAIN"; fi
}

# The rules that keep the containers away from this server (deploy/firewall.nft), loaded now and
# at every boot. If they can't be loaded, the app isn't (re)started.
confine_containers() {
  local rules="$ETC/child-monitor.nft" unit="$ETC/systemd/system/child-monitor-firewall.service"
  nft -c -f deploy/firewall.nft || fail "nft rejected deploy/firewall.nft (above). The app wasn't (re)started."
  { install -m 644 deploy/firewall.nft "$rules" &&
    install -m 644 deploy/child-monitor-firewall.service "$unit"; } ||
    fail "The firewall rules couldn't be copied (above). The app wasn't (re)started."
  systemctl daemon-reload
  systemctl enable --quiet child-monitor-firewall
  systemctl restart child-monitor-firewall || fail "The firewall rules didn't load (above). The app wasn't (re)started."
  echo "✓ Firewall: the containers can only talk to each other, and HTTPS out for reminders"
}

# The proof, from inside the app container: it must reach db:5432 and, outside, only HTTPS on
# public addresses (not this server, not DNS or any other port). If it fails, or this can't be
# checked, the app container is deleted.
check_confined() {
  if docker compose exec -T app node dist/server.js probe "$(public_ip)"; then
    echo "✓ The app container can reach its database and, outside, only HTTPS"; return
  fi
  docker compose logs --tail 30 app >&2
  docker compose rm -sf app >/dev/null 2>&1 || true
  fail "The app container is NOT confined (or couldn't be checked), so it was deleted.
  Check: sudo nft list table inet child_monitor; ip link show br-childmon"
}

# The nightly encrypted backup (deploy/backup.sh) as a systemd timer. Needs the age key from
# install.sh and the `age` command on this server.
install_backup_timer() {
  local unit_dir="$ETC/systemd/system"
  if [ -z "$AGE_RECIPIENT" ]; then
    echo "! Backups are off (no age key in .env): ./install.sh --reconfigure" >&2
    systemctl disable --quiet --now child-monitor-backup.timer 2>/dev/null || true
    return
  fi
  if ! command -v age >/dev/null; then
    echo "! Backups need the 'age' command: sudo apt install age, then ./run.sh" >&2
    return
  fi
  sed "s#@REPO_DIR@#$PWD#g" deploy/child-monitor-backup.service > "$unit_dir/child-monitor-backup.service"
  install -m 644 deploy/child-monitor-backup.timer "$unit_dir/child-monitor-backup.timer"
  systemctl daemon-reload
  systemctl enable --quiet --now child-monitor-backup.timer
  echo "✓ Nightly encrypted backup is scheduled (/var/backups/child-monitor)"
}

# Caddy is only pointed at APP_PORT if nothing else listens there (another app, say), or the
# app's own container does.
port_is_ours() {
  [ -n "$(docker compose ps --status running -q app 2>/dev/null)" ] && return 0
  local rc=0
  curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$APP_PORT/" || rc=$?
  [ "$rc" = 7 ] || fail "Something else already listens on 127.0.0.1:$APP_PORT: pick a free APP_PORT in .env."
}

wait_for_app() {
  for _ in $(seq 60); do
    curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/api/health" 2>/dev/null && { echo "✓ Nap Chat is running"; return; }
    sleep 1
  done
  docker compose logs --tail 30 app >&2
  fail "The app didn't start (last log lines above)."
}

# Through the domain, like a visitor: proves DNS, HTTPS and the certificate.
check_https() {
  local code
  for _ in $(seq 30); do
    code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "https://$DOMAIN/api/health" 2>/dev/null || true)
    # With ALLOW_FROM, Caddy turns this server away (403): HTTPS works, which is the point.
    if [ "$code" = 200 ] || { [ -n "$ALLOW_FROM" ] && [ "$code" = 403 ]; }; then
      echo "✓ Up: https://$DOMAIN"; return 0
    fi
    sleep 3
  done
  echo "✗ The app runs, but https://$DOMAIN isn't answering yet${ALLOW_FROM:+ (or this server is not in ALLOW_FROM)}." >&2
  if [ "$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}')" != "$(public_ip)" ]; then
    echo "  DNS: add an A record $DOMAIN -> $(public_ip)." >&2
  fi
  echo "  Caddy keeps trying to get the certificate: run ./run.sh again in a few minutes." >&2
  return 2
}

cd "$(dirname "$0")"
[ -f .env ] || fail "No .env here: run ./install.sh first."
check_folder
chown root:root .env && chmod 600 .env
DOMAIN=$(env_value DOMAIN)
APP_PORT=$(env_value APP_PORT)
ALLOW_FROM=$(env_value ALLOW_FROM)
AGE_RECIPIENT=$(env_value AGE_RECIPIENT)
PHOTOS_DIR=$(env_value PHOTOS_DIR); PHOTOS_DIR=${PHOTOS_DIR:-/var/lib/child-monitor/photos}
if [ -z "$DOMAIN" ] || [ -z "$APP_PORT" ] || [ -z "$(env_value DB_PASSWORD)" ] || [ -z "$(env_value DB_ADMIN_PASSWORD)" ]; then
  fail "DOMAIN, APP_PORT or the database passwords are missing from .env: run ./install.sh."
fi
# They go into Caddy's config: only a plain domain name and a port number.
[[ $DOMAIN =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || fail "DOMAIN in .env isn't a plain domain name: $DOMAIN"
[[ $APP_PORT =~ ^[1-9][0-9]{0,4}$ ]] && [ "$APP_PORT" -le 65535 ] || fail "APP_PORT in .env isn't a port number: $APP_PORT"
[ -z "$ALLOW_FROM" ] || [[ $ALLOW_FROM =~ ^[0-9a-fA-F:./\ ]+$ ]] || fail "ALLOW_FROM in .env should be addresses or networks: $ALLOW_FROM"
[[ $PHOTOS_DIR =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "PHOTOS_DIR in .env isn't a plain path: $PHOTOS_DIR"
# Docker 28 and later also keep other machines on the server's network from reaching the
# containers directly.
docker_version=$(docker version --format '{{.Server.Version}}' 2>/dev/null || true)
[ "${docker_version%%.*}" -ge 28 ] 2>/dev/null || echo "! Docker ${docker_version:-?} is older than 28: update it when you can (SECURITY.md)." >&2

# The photos live here, owned by the app's own uid (compose: user 10005).
install -d -m 700 -o 10005 -g 10005 "$PHOTOS_DIR"

port_is_ours
update_host_caddy
confine_containers
old_build=$(docker image inspect -f '{{.Id}}' child-monitor-app:latest 2>/dev/null || true)
docker compose build --pull       # the latest Node and Alpine fixes (the running app is untouched meanwhile)
docker compose up -d --wait --remove-orphans
check_confined
# The previous build would stay on disk; only the app's own is removed.
new_build=$(docker image inspect -f '{{.Id}}' child-monitor-app:latest 2>/dev/null || true)
if [ -n "$old_build" ] && [ "$old_build" != "$new_build" ]; then docker image rm "$old_build" >/dev/null 2>&1 || true; fi
wait_for_app
install_backup_timer
check_https || true

# Until somebody has an account, print a fresh one-time "create your own family" link.
docker compose exec -T app node dist/server.js new-family-link --if-none
echo
echo "Open: https://$DOMAIN   (logs: sudo docker compose logs -f app)"
