ALTER TABLE accounts ADD COLUMN nickname VARCHAR(40);
CREATE TABLE resident_profile_photos (
    account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    version UUID NOT NULL,
    content_type VARCHAR(16) NOT NULL,
    image_data BYTEA NOT NULL
);

ALTER TABLE properties ADD COLUMN require_visitor_approval BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE visitor_requests ADD COLUMN guest_email VARCHAR(254);
ALTER TABLE visitor_requests ADD COLUMN guest_link_id UUID;
ALTER TABLE visitor_requests ADD COLUMN guest_link_hash VARCHAR(64) UNIQUE;
ALTER TABLE visitor_requests ADD COLUMN client_request_id UUID;
ALTER TABLE visitor_requests ADD CONSTRAINT visitor_request_retry UNIQUE(tenancy_id,client_request_id);

CREATE TABLE visitor_updates (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL REFERENCES visitor_requests(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE INDEX visitor_updates_request_date ON visitor_updates(request_id,created_at);
