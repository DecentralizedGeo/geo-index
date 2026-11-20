---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-20
---

# Records carry two flags and their issues; whether a record has a geometry is read, not flagged

Each record carries two flags: location-valid, which is the index's only judgement about a location, and compliant. It also carries every issue that applies to it. The flags are set in two passes over every record whose data decodes. A lenient location pass runs first: it judges whether the location is valid for its location type, sets location-valid, and derives the geometry where it can. A strict compliance pass runs second: it runs the spec's validation flow for the version the record claims and records the compliance issues. Neither pass stops early; every check runs ([ADR 0010](0010-both-passes-run-every-check-location-pass-first.md), which replaced an early stop at a missing base field or an unlisted version). A record is compliant when the compliance pass finds no issue that affects compliant and the location pass finds it location-valid, so a compliant record is always location-valid. (The range and bounds checks belong to the location pass, so a record can pass the compliance pass and still fail the location pass.) An undecodable or unfetchable record, or one the engine faulted on, goes through neither pass and carries one issue with both flags false ([ADR 0003](0003-every-attestation-gets-a-record-flagged-never-dropped.md)). The issue lookup table says which flag each issue code affects, if any, and every false flag is explained by at least one issue. Whether a record has a geometry is a separate fact, read from the geometry itself (mappable) and not stored as a flag. By default a list query returns mappable records that are not revoked. Each default is lifted by its filter (`has_geometry`, `revoked`), and asking for an `issue` or for `location_valid` lifts the geometry default too. We chose this so that a caller of a geospatial service gets records it can put on a map without adding a filter to every query, while the flags and `issue=<code>` still let anyone diagnose why a record fails.

## Considered options

- **Status and severity words** (such as "warning-level"). Replaced by issues that each say which flag they affect.
- **Continuing the compliance pass under the newest version when a record's version is unknown.** It would list more issues per record, but they would judge the record by rules it never claimed. The pass does now continue, but against every listed version, raising an issue only where all of them agree ([ADR 0010](0010-both-passes-run-every-check-location-pass-first.md)).
- **A `geometry_valid` flag.** Confusing next to location-valid.
- **Serving records that are not location-valid only by UID.** List queries return them on request instead, so that anyone can see which records fail and why.

## Consequences

- Records that are location-valid but have no geometry are hidden by default. On today's data these are 343 records: addresses, text pairs whose axis order is not proven, and `EPSG:3857` over degree values. Coordinates under an unsupported SRS, and degrees under a UTM zone, leave a record with no geometry too, though none is in today's 343.
- A consumer of `updated_since` must ask with `has_geometry=any` to learn of a record that lost its geometry on a reprocess. The public documentation has to say so.
