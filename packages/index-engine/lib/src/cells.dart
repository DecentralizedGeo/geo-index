import 'dart:math';

import 'package:fast_geohash/fast_geohash_str.dart';
import 'package:geobase/geobase.dart';
import 'package:h3_ffi/h3_ffi.dart';

import 'rule_set.dart';

/// A cell location as read: its cell in CRS84, or null where it has none.
typedef ReadCell = ({Geometry? cell});

/// Reads a `geohash` location as its cell rectangle, from at most its first
/// [geohashPrecisionCap] characters. Null when the location is not a geohash
/// (D17).
ReadCell? readGeohash(Object? location) {
  if (location is! String || !_geohash.hasMatch(location)) return null;
  final cell = geohash.bounds(
    location.substring(0, min(location.length, geohashPrecisionCap)),
  );
  final rectangle = Polygon.build([
    [
      cell.minLon, cell.minLat, //
      cell.maxLon, cell.minLat,
      cell.maxLon, cell.maxLat,
      cell.minLon, cell.maxLat,
      cell.minLon, cell.minLat,
    ],
  ]);
  return (cell: rectangle);
}

/// The spec's pattern for a geohash: the geohash alphabet, in lower case.
final _geohash = RegExp(r'^[0123456789bcdefghjkmnpqrstuvwxyz]+$');

/// Reads an `h3` location as its cell boundary. Null when the location is not
/// an H3 cell index (D22). An index that is not a real cell has no geometry
/// (design §14).
ReadCell? readH3(Object? location) {
  if (location is! String || !_h3Index.hasMatch(location)) return null;
  final index = BigInt.parse(location, radix: 16);
  if (!_h3.isValidCell(index)) return (cell: null);
  return (cell: _onTheGlobe(_h3.cellToBoundary(index)));
}

/// A cell's [boundary] as a CRS84 geometry: a polygon, or where the boundary
/// crosses the antimeridian, a multipolygon of the parts either side of it, as
/// RFC 7946 asks, and a polygon closed along the pole where the cell holds one
/// (design §14).
Geometry _onTheGlobe(List<GeoCoord> boundary) {
  final n = boundary.length;
  bool crosses(int i) =>
      (boundary[(i + 1) % n].lon - boundary[i % n].lon).abs() > 180;
  final first = Iterable<int>.generate(n).where(crosses).firstOrNull;
  if (first == null) {
    return Polygon.build([
      [
        for (final vertex in [...boundary, boundary.first]) ...[
          vertex.lon,
          vertex.lat,
        ],
      ],
    ]);
  }
  // Walk the boundary from the first crossing, starting a part at each.
  var cut = _cut(boundary[first], boundary[(first + 1) % n]);
  var part = [-cut.side, cut.lat];
  final parts = [part];
  for (var k = 1; k <= n; k++) {
    final vertex = boundary[(first + k) % n];
    part.addAll([vertex.lon, vertex.lat]);
    if (crosses(first + k)) {
      cut = _cut(vertex, boundary[(first + k + 1) % n]);
      part.addAll([cut.side, cut.lat]);
      if (k < n) parts.add(part = [-cut.side, cut.lat]);
    }
  }
  // A boundary that crosses once circles a pole: its one part is closed along
  // the pole, from one side of the antimeridian to the other.
  if (parts.length == 1) {
    final pole = boundary.first.lat > 0 ? 90.0 : -90.0;
    part.addAll([cut.side, pole, -cut.side, pole, part[0], part[1]]);
    return Polygon.build([part]);
  }
  return MultiPolygon.build([
    for (final part in parts)
      [
        [...part, part[0], part[1]],
      ],
  ]);
}

/// Where the edge from [a] to [b] meets the antimeridian: on [a]'s side of it
/// (180 or -180), at the latitude found along the edge.
({double side, double lat}) _cut(GeoCoord a, GeoCoord b) {
  final side = a.lon > 0 ? 180.0 : -180.0;
  final bLon = b.lon + 2 * side;
  return (
    side: side,
    lat: a.lat + (side - a.lon) / (bLon - a.lon) * (b.lat - a.lat),
  );
}

/// The spec's pattern for an H3 cell index.
final _h3Index = RegExp(r'^[89ab][0-9a-f]{14}$');

/// The H3 C library.
late final H3 _h3;

/// Loads the H3 C library from [libraryPath]. The engine loads it once, before
/// it answers any command.
void loadH3(String libraryPath) {
  _h3 = const H3FfiFactory().byPath(libraryPath);
}
