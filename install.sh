#!/usr/bin/env bash
# Sets Nap Chat up on this server, from this folder (your git clone, for example
# ~/nap-chat):
#
#   ./install.sh                 first setup; safe to run again (skips what's done)
#   ./install.sh --reconfigure   asks the questions again, your answers as defaults
#
# The first time it asks three questions: the site's address, who may open it, and
# the public age key backups are encrypted to. The answers go into .env (root's only,
# never in git), with the database passwords it makes itself, so it never asks again.
# Then it installs what is missing (nftables), and ./run.sh adds the app to the Caddy
# on this server (one import line at the end of your Caddyfile, after a backup copy),
# starts it and checks https://<address>.
#
# Answers can also come from the environment, without questions:
#   DOMAIN=chat.example.com ALLOW_FROM=203.0.113.0/24 AGE_RECIPIENT=age1... ./install.sh
#
# Later, to update: git pull && ./run.sh
set -euo pipefail

RECONFIGURE=0
case "${1:-}" in
  --reconfigure) RECONFIGURE=1 ;;
  "") ;;
  *) echo "usage: ./install.sh [--reconfigure]" >&2; exit 2 ;;
esac
# Needs root (Docker, Caddy, nftables): runs itself again with sudo, keeping the answers
# given as variables. ALLOW_FROM and AGE_RECIPIENT may be set to nothing on purpose, so
# whether they were set at all is passed along too.
[ "$(id -u)" = 0 ] || exec sudo env DOMAIN="${DOMAIN:-}" \
  ALLOW_FROM="${ALLOW_FROM:-}" ALLOW_FROM_SET="${ALLOW_FROM+1}" \
  AGE_RECIPIENT="${AGE_RECIPIENT:-}" AGE_SET="${AGE_RECIPIENT+1}" bash "$0" "$@"
[ -n "${ALLOW_FROM_SET+x}" ] || ALLOW_FROM_SET=${ALLOW_FROM+1}
[ -n "${AGE_SET+x}" ] || AGE_SET=${AGE_RECIPIENT+1}

DEFAULT_DOMAIN=chat.example.com

fail() { echo "✗ $*" >&2; exit 1; }
public_ip() { ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") print $(i + 1)}'; }

# Docker, and the Caddy service with its Caddyfile: HTTPS comes from there.
check_server() {
  docker compose version >/dev/null 2>&1 || fail "Docker with its compose plugin isn't installed. Nothing changed."
  systemctl is-active --quiet caddy || fail "No Caddy service runs here. Nothing changed."
  [ -f /etc/caddy/Caddyfile ] || fail "Caddy runs here, but not with /etc/caddy/Caddyfile. Nothing changed."
  command -v caddy >/dev/null || fail "The caddy command isn't on the PATH (it checks the config before a reload). Nothing changed."
  command -v curl >/dev/null || fail "curl is missing (sudo apt install curl). Nothing changed."
  command -v openssl >/dev/null || fail "openssl is missing (sudo apt install openssl). Nothing changed."
  command -v git >/dev/null || echo "! git isn't installed: you need it to update (git pull)." >&2
}

# Only the nft command: the package leaves its own service off, so nothing else on the
# server changes.
install_tools() {
  command -v nft >/dev/null && return
  echo "… installing nftables"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nftables >/dev/null
}

# The first free port from 6000.
free_port() {
  local port=6000
  while ss -ltnH | awk '{print $4}' | grep -qE ":$port$"; do port=$((port + 1)); done
  echo "$port"
}

# ---- .env: answers kept once ----
env_value() { { grep -m1 "^$1=" .env 2>/dev/null || true; } | cut -d= -f2-; }
has_env() { grep -q "^$1=" .env 2>/dev/null; }
set_env() {
  sed -i "/^$1=/d" .env
  printf '%s=%s\n' "$1" "$2" >> .env
}

# ask "question" default: asks on the terminal and puts the answer in REPLY
# (Enter = the default, "-" = nothing). Without a terminal it takes the default.
ask() {
  local prompt=$1 def=$2
  REPLY=''
  if [ -t 0 ]; then
    read -r -p "  $prompt${def:+ [$def]}: " REPLY || true
  fi
  REPLY=${REPLY:-$def}
  [ "$REPLY" != - ] || REPLY=''
}

valid_domain() { [[ $1 =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$ ]]; }
# Addresses or networks (IPv4 or IPv6, with an optional /prefix), space separated.
valid_nets() {
  local n ip bits o
  [[ $1 =~ ^[0-9a-fA-F:./\ ]+$ && $1 =~ [^\ ] ]] || return 1
  for n in $1; do
    ip=${n%%/*} bits=''
    [[ $n == */* ]] && { bits=${n#*/}; [[ $bits =~ ^(0|[1-9][0-9]{0,2})$ ]] || return 1; }
    if [[ $ip =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]]; then
      for o in "${BASH_REMATCH[@]:1}"; do [ "$o" -le 255 ] || return 1; done
      [ -z "$bits" ] || [ "$bits" -le 32 ] || return 1
    elif [[ $ip =~ ^[0-9a-fA-F]{0,4}(:[0-9a-fA-F]{0,4}){2,7}$ ]]; then
      [ -z "$bits" ] || [ "$bits" -le 128 ] || return 1
    else
      return 1
    fi
  done
}
valid_age() { [[ $1 =~ ^age1[a-z0-9]{50,}$ ]]; }

# Should we (re)ask for KEY? When .env doesn't have it, or with --reconfigure.
needs() { [ "$RECONFIGURE" = 1 ] || ! has_env "$1"; }

configure() {
  local cur ip resolved who first=0
  [ -f .env ] || { ( umask 077; echo "# Written by install.sh (not in git). Holds the database passwords: keep it root's only." > .env ); first=1; }
  chown root:root .env && chmod 600 .env
  if [ "$first" = 1 ] || [ "$RECONFIGURE" = 1 ]; then
    echo "Three questions (asked once; change them later with ./install.sh --reconfigure):"
  fi

  # The site's address.
  if [ -n "${DOMAIN:-}" ]; then
    valid_domain "$DOMAIN" || fail "DOMAIN isn't a plain domain name: $DOMAIN"
    set_env DOMAIN "$DOMAIN"
  elif needs DOMAIN || [ -z "$(env_value DOMAIN)" ]; then
    cur=$(env_value DOMAIN)
    while :; do
      ask "Web address of Nap Chat, a DNS name for this server" "${cur:-$DEFAULT_DOMAIN}"
      valid_domain "$REPLY" && break
      echo "  That isn't a plain domain name (letters, digits, dots, dashes); try again."
      [ -t 0 ] || fail "Give it as: DOMAIN=chat.example.com ./install.sh"
    done
    set_env DOMAIN "$REPLY"
  fi
  DOMAIN=$(env_value DOMAIN)
  ip=$(public_ip)
  resolved=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR == 1 {print $1}' || true)
  if [ -n "$ip" ] && [ "$resolved" != "$ip" ]; then
    echo "! DNS: $DOMAIN points to ${resolved:-nothing yet}, but this server is $ip. Add an A record $DOMAIN -> $ip;" >&2
    echo "  everything else carries on, and HTTPS starts working once DNS is right." >&2
  fi

  # Who may open it.
  if [ "${ALLOW_FROM_SET:-}" = 1 ]; then
    [ -z "$ALLOW_FROM" ] || valid_nets "$ALLOW_FROM" || fail "ALLOW_FROM should be addresses or networks like 203.0.113.0/24, or empty."
    set_env ALLOW_FROM "$ALLOW_FROM"
  elif needs ALLOW_FROM; then
    while :; do
      cur=$(env_value ALLOW_FROM)
      ask "Who may open it? ${cur:+Enter = keep these; - = anyone with the link; or other}${cur:-Enter = anyone with the link; or only these} addresses/networks, e.g. 203.0.113.0/24" "$cur"
      [ -z "$REPLY" ] || valid_nets "$REPLY" && break
      echo "  Give addresses or networks like 203.0.113.0/24 (several: space between), or nothing."
    done
    set_env ALLOW_FROM "$REPLY"
  fi

  # The public age key the nightly backups are encrypted to (make the pair on your own PC:
  # age-keygen; the private half never comes to this server).
  if [ "${AGE_SET:-}" = 1 ]; then
    [ -z "$AGE_RECIPIENT" ] || valid_age "$AGE_RECIPIENT" || fail "AGE_RECIPIENT should be an age public key (age1...), or empty."
    set_env AGE_RECIPIENT "$AGE_RECIPIENT"
  elif needs AGE_RECIPIENT; then
    while :; do
      cur=$(env_value AGE_RECIPIENT)
      ask "Public age key for encrypted backups (age1...; - = no backups yet, not recommended)" "$cur"
      [ -z "$REPLY" ] || valid_age "$REPLY" && break
      echo "  That isn't an age public key (it starts with age1 and is about 62 characters)."
    done
    set_env AGE_RECIPIENT "$REPLY"
  fi

  # Never asked: a free port on 127.0.0.1, the database passwords (made once; the database
  # volume keeps them, so they are never changed afterwards) and the optional off-site copy.
  has_env APP_PORT && [ -n "$(env_value APP_PORT)" ] || set_env APP_PORT "$(free_port)"
  [ -n "$(env_value DB_PASSWORD)" ] || set_env DB_PASSWORD "$(openssl rand -hex 24)"
  [ -n "$(env_value DB_ADMIN_PASSWORD)" ] || set_env DB_ADMIN_PASSWORD "$(openssl rand -hex 24)"
  has_env BACKUP_RCLONE_REMOTE || set_env BACKUP_RCLONE_REMOTE ""
  who=$(env_value ALLOW_FROM)
  echo "✓ Settings in .env: https://$DOMAIN on port $(env_value APP_PORT), ${who:+only from }${who:-open to anyone with the link}"
  [ -n "$(env_value AGE_RECIPIENT)" ] || echo "! No backup key: nothing will be backed up until you run ./install.sh --reconfigure." >&2
}

cd "$(dirname "$0")"
check_server
configure
install_tools
exec ./run.sh
