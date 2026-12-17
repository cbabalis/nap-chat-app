-- M13: Web Push reminders (docs/spec/11).

-- Small server settings; holds the VAPID keypair, made on first use.
create table meta (
  key text primary key,
  value jsonb not null
);

-- One per browser that said yes. Signing that device out removes it.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  session_hash bytea references sessions(token_hash) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1024),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on push_subscriptions (user_id);

-- What each member wants to be reminded of, per family. No row = the defaults.
create table reminder_prefs (
  family_id uuid not null references families(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  missed_meal boolean not null default true,
  long_sleep boolean not null default true,
  quiet_start text check (quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_end text check (quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  primary key (family_id, user_id)
);

-- One reminder per rule, child and day: the scheduler checks every 5 minutes.
create table sent_reminders (
  family_id uuid not null references families(id) on delete cascade,
  child_id uuid not null references children(id) on delete cascade,
  rule text not null,
  key text not null default '',
  day date not null,
  sent_at timestamptz not null default now(),
  primary key (child_id, rule, key, day)
);
create index sent_reminders_day on sent_reminders (day);
