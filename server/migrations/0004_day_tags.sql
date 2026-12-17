-- Day tags arrive at M8: pulled by what changed since a device last asked, like entries.
create index day_tags_family_updated on day_tags (family_id, updated_at);
