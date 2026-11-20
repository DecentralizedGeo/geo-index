import 'dart:convert';

import 'package:geobase/geobase.dart';

/// Reads a location as a GeoJSON geometry (D15), of the GeoJSON type [kind]
/// where the location type names one. A single Feature is unwrapped to its
/// geometry (O4), and `wrapped` says so. Null when the location is not such a
/// geometry.
({Geometry shape, bool wrapped})? parseGeoJson(Object? location, String? kind) {
  if (location is! String) return null;
  final Geometry? shape;
  final bool wrapped;
  try {
    final json = jsonDecode(location);
    wrapped = json is Map && json['type'] == 'Feature';
    shape = _strict(
      GeometryBuilder.parse(
        wrapped ? jsonEncode(json['geometry']) : location,
        format: GeoJSON.geometry,
      ),
    );
  } on FormatException {
    return null;
  }
  if (shape == null) return null;
  if (kind != null && kind != shape.geomType.geoJsonName) return null;
  return (shape: shape, wrapped: wrapped);
}

/// Reads a location as WKT (D18), its positions latitude then longitude where
/// [latitudeFirst] says so. Null when the location is not WKT of a kind the
/// index maps.
Geometry? parseWkt(Object? location, {required bool latitudeFirst}) {
  if (location is! String || !_wkt.hasMatch(location)) return null;
  try {
    return _strict(
      GeometryBuilder.parse(location, format: WKT.geometry),
      latitudeFirst: latitudeFirst,
    );
  } on FormatException {
    return null;
  }
}

/// The WKT the index reads, which is stricter than `geobase`: no EWKT `SRID=`
/// prefix, and no parentheses but the ones the geometry takes.
final _wkt = RegExp(
  '^\\s*(?:POINT$_z\\s*\\(\\s*$_position\\s*\\)|LINESTRING$_z\\s*$_positions|'
  'POLYGON$_z\\s*\\(\\s*$_positions(?:\\s*,\\s*$_positions)*\\s*\\))\\s*\$',
  caseSensitive: false,
);
const _z = '(?:\\s*Z)?';
const _positions = '\\(\\s*$_position(?:\\s*,\\s*$_position)*\\s*\\)';
const _position = '$_number\\s+$_number(?:\\s+$_number)?';
const _number = r'[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?';

/// [shape] in two dimensions, x then y, where it is a point, a line or a
/// polygon and meets the structure rules `geobase` does not apply, and null
/// where it does not: a line has two positions or more, and a polygon has
/// rings, each closed and of four positions or more. A position's altitude is
/// left out: the geometry is on the WGS84 globe.
Geometry? _strict(Geometry shape, {bool latitudeFirst = false}) {
  Position xy(Position position) => latitudeFirst
      ? Position.create(x: position.y, y: position.x)
      : position.copyByType(Coords.xy);
  return switch (shape) {
    Point(isEmptyByGeometry: false, :final position) => Point(xy(position)),
    LineString(:final chain) when chain.positionCount >= 2 => LineString.from(
      chain.positions.map(xy),
    ),
    Polygon(:final rings)
        when rings.isNotEmpty &&
            rings.every((ring) => ring.positionCount >= 4 && ring.isClosed) =>
      Polygon.from([for (final ring in rings) ring.positions.map(xy)]),
    _ => null,
  };
}
