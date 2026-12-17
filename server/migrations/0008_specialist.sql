-- M15: the specialist role and the log of what they open (docs/spec/16, SEC-44..47).
-- A specialist is a family member whose "grant" is a specialist grant; nothing else changes shape.
alter type member_role add value if not exists 'specialist';

-- Every time a specialist opens a child's care page or report. Parents read it; the specialist
-- can neither delete nor skip it. Rows older than twelve months are purged as new ones arrive.
create table specialist_views (
  id bigint generated always as identity primary key,
  family_id uuid not null references families(id) on delete cascade,
  child_id uuid not null,
  specialist_id uuid not null references users(id) on delete cascade,
  what text not null check (what in ('care_page','report')),
  at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);
create index specialist_views_by_specialist on specialist_views (family_id, specialist_id, at desc);
