-- 0001_init: Phase 1 schema (docs/spec/03-data-model.md).
-- No row-level security: the database only keeps data consistent. Who may see what is decided
-- in shared/policy.ts + server/access.ts, enforced on every route in server/routes.ts.
-- `"grant"` is quoted because GRANT is a reserved word in Postgres.

create type member_role as enum ('owner','parent','grandparent','teacher');
create type member_status as enum ('active','removed','left');
create type tracker_kind as enum ('instant','range');
create type entry_source as enum ('app','bulk','import','timer');

-- One row per person. Replaces profiles + auth.users: there is no separate auth service.
create table users (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) <= 60),
  color text not null default '#2747b8',
  locale text not null default 'el',
  simple_mode boolean not null default false,
  last_family_id uuid,
  last_child_id uuid,
  created_at timestamptz not null default now(),
  deleted_at timestamptz                          -- tombstone on account deletion; display_name becomes "Πρώην μέλος"
);

-- A signed-in device. The cookie holds the raw token; only its hash is ever stored.
create table sessions (
  token_hash bytea primary key,
  user_id uuid not null references users(id) on delete cascade,
  device text check (char_length(device) <= 80),  -- a short description, e.g. a user-agent summary
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Short-lived codes for signing in on a second device (SEC-11, SEC-39). Expired rows are purged
-- whenever a new one is made.
create table signin_codes (
  code_hash bytea primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_by uuid references users(id),           -- null = made by the user themself
  expires_at timestamptz not null,
  used_at timestamptz
);

create table families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) <= 60),
  timezone text not null default 'Europe/Athens',
  created_at timestamptz not null default now()
  -- no owner_id column: the owner is whoever holds role='owner' in family_members.
);

create table family_members (
  family_id uuid not null references families(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role member_role not null,
  label text check (char_length(label) <= 60),     -- how the family calls them: "Γιαγιά Ελένη"
  history_days int,                                -- null = unlimited; grandparents default 7
  child_ids uuid[],                                -- null = all children of the family
  "grant" jsonb,                                      -- teacher only: {trackers:[...], weekdays:[...], start, end, valid_until}
  status member_status not null default 'active',
  invited_by uuid references users(id),
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
create unique index family_members_one_owner on family_members (family_id)
  where role = 'owner' and status = 'active';

create table children (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families(id) on delete cascade,
  name text not null check (char_length(name) <= 60),
  birth_date date,
  gender text check (gender in ('m','f','n')),      -- for Greek articles (ο/η), see file 12
  color text not null default '#ffc531',
  photo_id uuid,                                     -- set after insert; see `photos` below
  school jsonb,                                       -- {"type":"kindergarten","days":[1,2,3,4,5],"start":"08:00","end":"16:00"}
  sort_order int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, family_id)                              -- lets entries carry a composite FK (below)
);

-- Per-child tracker configuration (enabled + settings such as meal slots)
create table child_trackers (
  child_id uuid references children(id) on delete cascade,
  tracker_key text not null,
  enabled boolean not null default true,
  config jsonb not null default '{}',
  sort_order int not null default 0,
  primary key (child_id, tracker_key)
);

create table entries (
  id uuid primary key,                              -- client-generated UUID v7
  family_id uuid not null,
  child_id uuid not null,
  tracker_key text not null check (tracker_key ~ '^[a-z_]{1,32}$'),
  slot_key text,
  start_at timestamptz not null,
  end_at timestamptz,
  attrs jsonb not null default '{}',
  place text check (char_length(place) <= 40),
  note text,
  photo_id uuid,
  logged_by uuid not null references users(id),
  source entry_source not null default 'app',
  field_clock jsonb not null default '{}',          -- per-field hybrid logical clock, see file 06
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                            -- soft delete (undo + sync)
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade,
  check (end_at is null or end_at >= start_at),
  check (octet_length(attrs::text) <= 4096),
  check (note is null or char_length(note) <= 1000)
);
create index on entries (child_id, start_at desc);
create index on entries (family_id, updated_at);
create index on entries (child_id, tracker_key, slot_key, start_at);

create table entry_history (
  id bigint generated always as identity primary key,
  entry_id uuid not null references entries(id) on delete cascade,
  changed_by uuid references users(id),
  changed_at timestamptz not null default now(),
  before jsonb,
  after jsonb
);

create table day_tags (
  child_id uuid references children(id) on delete cascade,
  family_id uuid not null,
  day date not null,                                -- child-day date, see file 05
  tags text[] not null default '{}',                -- 'sick','holiday','travel'
  updated_at timestamptz not null default now(),
  primary key (child_id, day)
);

-- Single-use invites. A null family_id + role='owner' is the "create your own family" link
-- (printed by the CLI); everything else invites into an existing family.
create table invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid references families(id) on delete cascade,
  token_hash bytea not null unique,
  role member_role not null,
  label text check (char_length(label) <= 60),
  child_ids uuid[],
  history_days int,
  "grant" jsonb,
  expires_at timestamptz not null,
  created_by uuid references users(id),             -- null for the CLI-made owner link
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  used_at timestamptz,
  used_by uuid references users(id),
  check ((family_id is null) = (role = 'owner'))
);

create table photos (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  created_by uuid references users(id),
  bytes int not null,
  created_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);

create table audit_log (
  id bigint generated always as identity primary key,
  family_id uuid,
  actor uuid,
  action text not null,                             -- 'member.removed','role.changed','family.deleted',…
  target text,
  meta jsonb,
  at timestamptz not null default now()
);
