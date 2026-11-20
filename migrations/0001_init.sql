-- The five tables of design §8. Every time is a timestamptz; sessions run in UTC.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE chains (
  chain_id bigint PRIMARY KEY,
  name text NOT NULL,
  testnet boolean NOT NULL,
  eas_address text NOT NULL,
  schema_registry_address text NOT NULL,
  eas_scan_url text,
  explorer_url text,
  synced boolean NOT NULL,
  discovery_cursor_time timestamptz,
  discovery_cursor_id text,
  discovery_last_run_at timestamptz,
  discovery_last_error text,
  revocation_cursor_time timestamptz,
  revocation_cursor_id text,
  revocation_last_run_at timestamptz,
  revocation_last_error text
);

CREATE TABLE schemas (
  uid text PRIMARY KEY,
  schema_string text NOT NULL,
  resolver text NOT NULL,
  revocable boolean NOT NULL,
  indexable boolean NOT NULL,
  generation text CHECK (generation IN ('legacy', '0.1', '0.2')),
  field_map jsonb,
  problems jsonb,
  rules_version text,
  origin text NOT NULL CHECK (origin IN ('eas_scan', 'registered')),
  first_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE schema_chains (
  chain_id bigint NOT NULL REFERENCES chains,
  uid text NOT NULL REFERENCES schemas,
  creator text,
  registered_at timestamptz,
  attestation_count integer,
  PRIMARY KEY (chain_id, uid)
);

CREATE TABLE records (
  chain_id bigint NOT NULL REFERENCES chains,
  uid text NOT NULL,
  schema_uid text NOT NULL REFERENCES schemas,
  type text NOT NULL CHECK (type IN ('onchain', 'offchain')),
  source text NOT NULL CHECK (source IN ('eas_scan', 'geo_index')),
  attester text NOT NULL,
  recipient text,
  time timestamptz NOT NULL,
  expiration_time timestamptz,
  revocation_time timestamptz,
  ref_uid text,
  revocable boolean NOT NULL,
  tx_hash text,
  lp_version text,
  srs text,
  location_type text,
  location jsonb,
  event_timestamp text,
  event_time timestamptz,
  geom geometry(Geometry, 4326),
  source_srid integer,
  extras jsonb NOT NULL DEFAULT '{}',
  data_hex text,
  signed_package text,
  signature_status text CHECK (signature_status IN ('verified', 'failed', 'not_verified')),
  location_valid boolean NOT NULL,
  compliant boolean NOT NULL,
  issues jsonb NOT NULL DEFAULT '[]',
  engine_version text NOT NULL,
  rules_version text NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, uid)
);
CREATE INDEX records_geom_idx ON records USING gist (geom);
CREATE INDEX records_extras_idx ON records USING gin (extras);

CREATE TABLE sync_state (
  chain_id bigint NOT NULL REFERENCES chains,
  schema_uid text NOT NULL REFERENCES schemas,
  cursor_time timestamptz,
  cursor_id text,
  last_run_at timestamptz,
  last_error text,
  PRIMARY KEY (chain_id, schema_uid)
);
