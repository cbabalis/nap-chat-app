-- A family's own places ("Σπίτι μαμάς"), besides the built-in ones (docs/spec/04).
alter table families add column places text[] not null default '{}';
