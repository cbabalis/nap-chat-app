-- A device signed in with a code that someone else made. If that person is removed, so is the
-- session: otherwise a code made for a grandparent would outlive the parent who kept it.
alter table sessions add column issued_by uuid references users(id);
