-- M16: goals and home exercises (docs/spec/16). Practice is not here: it is an ordinary entry with
-- tracker_key 'practice' and the exercise's id in its attrs.
create table care_goals (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  discipline text not null check (discipline in ('ot','speech','psych','special_ed','physio','other')),
  title text not null check (char_length(title) between 1 and 80),
  description text check (char_length(description) <= 500),
  measure text not null check (measure in ('help_level','count','yes_no','scale5')),
  baseline text check (char_length(baseline) <= 200),
  target text check (char_length(target) <= 200),
  review_on date,
  status text not null default 'active' check (status in ('active','paused','achieved','archived')),
  -- the family owns the record: a specialist who leaves keeps their goals here, marked as theirs
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);
create index care_goals_by_child on care_goals (family_id, child_id);
create unique index care_goals_id_family on care_goals (id, family_id);

create table care_exercises (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null,
  family_id uuid not null references families(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  instructions text check (char_length(instructions) <= 1000),
  freq_per text not null check (freq_per in ('day','week')),
  freq_times int not null check (freq_times between 1 and 14),
  suggested_time text check (char_length(suggested_time) <= 10),
  duration_min int check (duration_min between 1 and 120),
  -- who besides the parents sees it: a subset of {'grandparent','teacher'}
  visible_to text[] not null default '{}' check (visible_to <@ array['grandparent','teacher']),
  count_label text check (char_length(count_label) <= 20),
  status text not null default 'active' check (status in ('active','paused','archived')),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (goal_id, family_id) references care_goals (id, family_id) on delete cascade
);
create index care_exercises_by_goal on care_exercises (family_id, goal_id);
create unique index care_exercises_id_family on care_exercises (id, family_id);
