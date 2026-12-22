-- Additive migration: preserve UUIDs, existing data, constraints and audit triggers.
BEGIN;
CREATE SEQUENCE request_reference_seq AS bigint NO CYCLE;
CREATE FUNCTION next_request_reference() RETURNS text LANGUAGE sql VOLATILE AS $$
 SELECT 'AEG-REQ-' || to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY') || '-' ||
        CASE WHEN length(n::text) < 5 THEN lpad(n::text, 5, '0') ELSE n::text END
 FROM (SELECT nextval('request_reference_seq') AS n) counter;
$$;
ALTER TABLE requests ADD COLUMN version integer NOT NULL DEFAULT 1;
ALTER TABLE requests ADD COLUMN reference text;
-- Backfill references using the migration's UTC year; original timestamps are unchanged.
UPDATE requests SET reference = next_request_reference();
ALTER TABLE requests ALTER COLUMN reference SET DEFAULT next_request_reference();
ALTER TABLE requests ALTER COLUMN reference SET NOT NULL;
CREATE UNIQUE INDEX requests_reference_key ON requests(reference);
COMMIT;
