-- The event timestamp is kept in extras under the schema's own name, like every
-- other optional field, and only the normalized event_time is a column
-- (ADR 0011). Each stored value moves into extras under the name the earlier
-- rule set read it from: the first of event_timestamp, eventTimestamp and
-- timestamp that the schema gives an integer field. Extras then match what the
-- new rule set gives, so its reprocess moves updated_at only where the event
-- time or the issues change.
UPDATE records r
SET extras = r.extras || jsonb_build_object(
  CASE
    WHEN s.schema_string ~ '(^|,)\s*u?int\d*\s+event_timestamp\s*(,|$)' THEN 'event_timestamp'
    WHEN s.schema_string ~ '(^|,)\s*u?int\d*\s+eventTimestamp\s*(,|$)' THEN 'eventTimestamp'
    ELSE 'timestamp'
  END,
  r.event_timestamp
)
FROM schemas s
WHERE s.uid = r.schema_uid AND r.event_timestamp IS NOT NULL;

ALTER TABLE records DROP COLUMN event_timestamp;
