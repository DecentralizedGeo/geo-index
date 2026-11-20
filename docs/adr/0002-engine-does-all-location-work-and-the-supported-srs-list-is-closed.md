---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# The engine does all location work, and the supported SRS list is closed

The engine turns a record's location into its geometry, start to finish. It resolves the SRS against the supported SRS list, parses the location with one strict parser per location type, applies the axis-order rule, checks the coordinates against the system's bounds, and transforms the result to EPSG:4326 with `geobase`. PostGIS only stores geometry and answers spatial queries. Node raises no issue about a location. The supported SRS list is closed: EPSG:4326, CRS84, EPSG:3857 and the 120 WGS84 UTM zones. We chose this because a closed list lets one Dart library do every transform the index needs. That puts the whole path from attested values to geometry in one place, which can later move into `location_protocol`. It also removes the per-record transform, the savepoint around it, and the location issues Node would otherwise have raised.

## Considered options

- **PostGIS transforms each record, called from Node.** This was decided on 2026-11-18 and superseded on 2026-11-19. Issues about a location would come from two places, and every record would need its own savepoint.
- **An open-ended list through PROJ or `proj4dart`.** This would handle any EPSG code. It is not needed once the list is closed, and no real record uses a projected SRS correctly today.

## Consequences

- An SRS that does not resolve is an unsupported SRS. `gps` and `WGS84` are not on the list but resolve to EPSG:4326. A record with an unsupported SRS gets no geometry from a location that holds coordinates, but it can still be location-valid and compliant. An `h3` or `geohash` location is a cell on the WGS84 globe, so it gets its geometry whatever the SRS says. A regional system is added to the list when real data calls for one.
- Parsing is the validation. A location that does not come through its location type's parser is not location-valid.
- H3 cell boundaries need the compiled H3 C library, which the `h3_ffi` package binds and which ships beside the engine binary. That part can never move into a pure-Dart `location_protocol`.
- Geocoding an address is not engine work. It is a later step after ingestion, not yet designed.
