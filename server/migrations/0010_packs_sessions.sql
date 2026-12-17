-- M17: observation packs, session notes and the parents' questions (docs/spec/16).
-- A pack's trackers are ordinary custom trackers (M14) that remember which pack they belong to.
alter table custom_trackers
  add column pack text check (pack in ('speech','ot','behaviour')),
  add column pack_key text check (pack_key ~ '^[a-z]{3,12}$'),
  add constraint custom_trackers_pack_pair check ((pack is null) = (pack_key is null));
create unique index custom_trackers_pack_once on custom_trackers (family_id, pack, pack_key)
  where pack is not null;

create table care_sessions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  -- the family owns the note: it stays when the specialist leaves
  specialist_id uuid references users(id) on delete set null,
  discipline text not null check (discipline in
    ('ot','speech','psych','special_ed','physio','paediatric','other')),
  session_on date not null,
  attended boolean not null default true,
  worked_on uuid[] not null default '{}' check (cardinality(worked_on) <= 10),
  progress jsonb not null default '{}' check (octet_length(progress::text) <= 4096),
  for_home text check (char_length(for_home) <= 1000),
  next_session_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);
create index care_sessions_by_child on care_sessions (family_id, child_id, session_on desc);

create table care_questions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  specialist_id uuid not null references users(id) on delete cascade,
  asked_by uuid references users(id) on delete set null,
  text text not null check (char_length(text) between 1 and 300),
  answered_in uuid references care_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);
create index care_questions_by_child on care_questions (family_id, child_id, created_at desc);
