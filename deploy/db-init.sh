#!/bin/sh
# Runs once, when the database volume is first created (postgres image entrypoint).
# Creates the app's own role: not a superuser, with a statement timeout (SEC-40). The superuser
# `postgres` is reachable only over the container's local socket (pg_dump, the healthcheck).
set -eu

psql -v ON_ERROR_STOP=1 -U postgres -d postgres --set=pw="$APP_DB_PASSWORD" <<'SQL'
create role app login password :'pw'
  nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create database child_monitor owner app;
alter role app set statement_timeout = '15s';
alter role app set idle_in_transaction_session_timeout = '30s';
SQL

# Refuse the superuser over TCP, before any other rule in pg_hba.conf.
hba="$PGDATA/pg_hba.conf"
{
  echo "host all postgres 0.0.0.0/0 reject"
  echo "host all postgres ::/0 reject"
  cat "$hba"
} > "$hba.new"
mv "$hba.new" "$hba"
