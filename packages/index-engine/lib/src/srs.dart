import 'package:geobase/geobase.dart';

import 'rule_set.dart';

/// A system on the supported SRS list (ADR 0002).
class SrsSystem {
  const SrsSystem(this.srid, {this.latitudeFirst = false, this.projected});

  /// Its EPSG code, which a record's `source_srid` is. CRS84 has none of its
  /// own and takes 4326.
  final int srid;

  /// Whether its first axis is latitude. Only a `wkt` location is read by it:
  /// every other location type fixes its own axis order (design §7.3).
  final bool latitudeFirst;

  /// For a system in metres, the bounds its values lie in and its transform
  /// to CRS84. A system in degrees has neither.
  final ({Bounds bounds, Projection toCrs84})? projected;
}

/// The supported SRS list: each system by every accepted spelling of it.
final supportedSrs = <String, SrsSystem>{
  // `gps` and `WGS84` are not identifiers, but both name WGS84 (O3).
  for (final spelling in [..._epsgSpellings(4326), 'gps', 'WGS84'])
    spelling: const SrsSystem(4326, latitudeFirst: true),
  // CRS84 is the same datum, longitude first.
  for (final spelling in const [
    'http://www.opengis.net/def/crs/OGC/1.3/CRS84',
    'urn:ogc:def:crs:OGC:1.3:CRS84',
    'CRS:84',
  ])
    spelling: const SrsSystem(4326),
  for (final spelling in _epsgSpellings(3857))
    spelling: SrsSystem(
      3857,
      projected: (
        bounds: webMercatorBounds,
        toCrs84: WGS84.webMercator.inverse,
      ),
    ),
  // The WGS84 UTM zones: EPSG 32601 to 32660 north, 32701 to 32760 south.
  for (var zone = 1; zone <= 60; zone++)
    for (final (code, hemisphere, bounds) in [
      (32600 + zone, 'N', utmNorthBounds),
      (32700 + zone, 'S', utmSouthBounds),
    ])
      for (final spelling in _epsgSpellings(code))
        spelling: SrsSystem(
          code,
          projected: (
            bounds: bounds,
            toCrs84: _UtmToCrs84(UtmZone(zone, hemisphere)),
          ),
        ),
};

/// Whether an `srs` gives an EPSG code, on the supported SRS list or not. One
/// that gives none, and is no CRS84 form either, cannot be read: its values
/// are taken to be degrees (design §7.3).
bool givesEpsgCode(Object? srs) {
  if (srs is! String) return false;
  final code = _trailingDigits.stringMatch(srs);
  return code != null && _epsgSpellings(code).contains(srs);
}

final _trailingDigits = RegExp(r'\d+$');

/// The forms an EPSG code is accepted in.
List<String> _epsgSpellings(Object code) => [
  'http://www.opengis.net/def/crs/EPSG/0/$code',
  'https://www.opengis.net/def/crs/EPSG/0/$code',
  'urn:ogc:def:crs:EPSG::$code',
  'EPSG:$code',
];

/// A WGS84 UTM zone's transform to CRS84. A position past the zone's edge can
/// lie across the antimeridian, where `geobase` gives a longitude outside
/// ±180, so each longitude is wrapped into that range, as PROJ does.
class _UtmToCrs84 with Projection {
  _UtmToCrs84(UtmZone zone) : _inverse = WGS84.utmZone(zone).inverse;

  final Projection _inverse;

  @override
  T project<T extends Position>(
    Position source, {
    required CreatePosition<T> to,
  }) => Position.view(
    projectCoords(source.values, type: source.coordType),
    type: source.coordType,
  ).copyTo(to);

  @override
  List<double> projectCoords(
    Iterable<double> source, {
    List<double>? target,
    required Coords type,
  }) {
    final coords = _inverse.projectCoords(source, target: target, type: type);
    for (var i = 0; i < coords.length; i += type.coordinateDimension) {
      coords[i] = coords[i].wrapLongitude();
    }
    return coords;
  }
}
