ALTER TABLE dns_providers ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE dns_providers ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0;
UPDATE dns_providers SET kind = id WHERE kind = '';
