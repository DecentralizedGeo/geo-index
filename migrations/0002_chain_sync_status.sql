-- Each chain's attestation sync status, served by GET /v1/chain/list: when a
-- sync run last finished the chain without error, and the error of the last
-- run that did not (cleared when a run succeeds).
ALTER TABLE chains ADD COLUMN last_synced_at timestamptz, ADD COLUMN last_sync_error text;
