-- M10: questions a family saved on Τάσεις (docs/spec/10). Shared by its owners and parents.
create table saved_queries (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  query jsonb not null check (octet_length(query::text) <= 2048),
  created_at timestamptz not null default now()
);
create index saved_queries_family on saved_queries (family_id, created_at);
