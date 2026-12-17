-- M14: a family's own trackers (docs/decisions.md). Instant trackers with typed fields; entries of
-- one use tracker_key = key, and their attrs are checked against `fields` when they arrive.
create table custom_trackers (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families(id) on delete cascade,
  key text not null check (key ~ '^x_[a-z]{4,12}$'),
  label text not null check (char_length(label) between 1 and 30),
  color text not null check (color ~ '^[a-z]{3,12}$'),
  icon text not null check (icon ~ '^[a-z]{3,12}$'),
  fields jsonb not null check (jsonb_typeof(fields) = 'array' and octet_length(fields::text) <= 12288),
  archived_at timestamptz,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (key)
);
create index custom_trackers_family on custom_trackers (family_id, created_at);
