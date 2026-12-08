ALTER TABLE sites_meta ADD COLUMN cert_mode TEXT NOT NULL DEFAULT 'new_host';
ALTER TABLE sites_meta ADD COLUMN cert_subjects_json TEXT NOT NULL DEFAULT '[]';
