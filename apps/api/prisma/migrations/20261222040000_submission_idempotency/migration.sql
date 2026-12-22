CREATE TABLE submission_receipts (
 requester_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 key VARCHAR(128) NOT NULL,
 payload_hash CHAR(64) NOT NULL,
 request_id UUID NOT NULL REFERENCES requests(id) ON DELETE RESTRICT,
 response JSONB NOT NULL,
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(requester_id,key),
 CONSTRAINT submission_key_format CHECK(key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$')
);
CREATE INDEX submission_receipts_request_id_idx ON submission_receipts(request_id);
