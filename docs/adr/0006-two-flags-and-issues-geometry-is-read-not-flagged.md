---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# Records carry two flags and their issues; whether a record has a geometry is read, not flagged

Each record carries two flags: location-valid, which is the index's only judgement about a location, and compliant. It also carries every issue that applies to it. The issue lookup table says which flag each issue code affects, if any, and every false flag is explained by at least one issue. Whether a record has a geometry is a separate fact, read from the geometry itself (mappable) and not stored as a flag. By default a list query returns mappable records that are not revoked. Each default is lifted by its filter (`has_geometry`, `revoked`), and asking for an `issue` or for `location_valid` lifts the geometry default too. We chose this so that a caller of a geospatial service gets records it can put on a map without adding a filter to every query, while the flags and `issue=<code>` still let anyone diagnose why a record fails.

## Considered options

- **Status and severity words** (such as "warning-level"). Replaced by issues that each say which flag they affect.
- **A `geometry_valid` flag.** Added and removed on the same day as confusing next to location-valid.
- **Serving records that are not location-valid only by UID.** The user first decided this, then revised it so that list queries can return them on request.

## Consequences

- Records that are location-valid but have no geometry are hidden by default. On today's data these are 343 records: addresses, text pairs whose axis order is not proven, and `EPSG:3857` over degree values. An unsupported SRS or degrees under a UTM zone also leave a record with no geometry.
- A consumer of `updated_since` must ask with `has_geometry=any` to learn of a record that lost its geometry on a reprocess. The public documentation has to say so.
