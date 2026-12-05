/// The rule set's version. Bump it whenever a rule changes.
const rulesVersion = '10';

/// The spec versions the rule set lists.
const specVersions = ['0.1', '0.2.0'];

/// The listed spec version a record's version names, or null when the rule
/// set lists none by that name.
SpecVersion? listedVersion(Object? version) =>
    listedVersions.where((spec) => spec.forms.contains(version)).firstOrNull;

/// The location types the location pass reads as GeoJSON, whatever their
/// letter case (O4), each with the GeoJSON type its name says it holds, or
/// null where it names none.
const geoJsonLocationTypes = <String, String?>{
  'geojson': null,
  'geojson-point': 'Point',
  'point': 'Point',
  'geojson-line': 'LineString',
  'geojson-polygon': 'Polygon',
  'polygon': 'Polygon',
  'line': 'LineString',
  'linestring': 'LineString',
  'geojson:point': 'Point',
  'geojson-feature': null,
};

/// The location types the location pass reads as a coordinate pair, whatever
/// their letter case (O4, O5), each with whether its name puts latitude
/// first, or null where only the numbers can prove the order.
const pairLocationTypes = <String, bool?>{
  'coordinate-decimal+lon-lat': false,
  'coordinate-decimal+lat-lon': true,
  'decimaldegrees<string>': null,
  'decimaldegrees': null,
  'coordinate-decimal': null,
};

/// The location type the location pass reads as a `string[]` of two numbers,
/// longitude first, whatever its letter case (O4).
const pairArrayLocationType = 'coordinate-decimal/lon-lat';

/// The location type the location pass reads as the spec's
/// `scaledCoordinates`, whatever its letter case (D21).
const scaledCoordinatesLocationType = 'scaledcoordinates';

/// The location type the location pass reads as a street address, whatever
/// its letter case. The engine gives an address no geometry (design §7.3).
const addressLocationType = 'address';

/// The location type the location pass reads as WKT, whatever its letter case
/// (O4).
const wktLocationType = 'wkt';

/// The location type the location pass reads as a geohash, whatever its
/// letter case (O4).
const geohashLocationType = 'geohash';

/// How many of a geohash's characters its geometry is drawn from (design §14).
/// A geohash of any length is location-valid (D17), but past 12 characters,
/// a cell about 4 cm by 2 cm, the rectangle is too small to tell from a point,
/// and past about 20 it collapses to one. The characters after the 12th are
/// ignored.
const geohashPrecisionCap = 12;

/// The location type the location pass reads as an H3 cell index, whatever
/// its letter case (O4). Its geometry is the cell's boundary, with these
/// choices (design §14):
///
/// - An index that fits the pattern (D22) but is not a real cell is
///   location-valid, with no geometry and no issue.
/// - A boundary that crosses the antimeridian is cut there into a
///   multipolygon of the parts either side of it, as RFC 7946 asks, and one
///   that circles a pole is a polygon closed along the pole. Where an edge
///   meets the antimeridian is found along the edge, in degrees.
const h3LocationType = 'h3';

/// A range of x and y values, ends included.
typedef Bounds = ({double minX, double maxX, double minY, double maxY});

/// Values all within this range under a projected `srs` are taken to be
/// degrees (O3).
const Bounds degreeRange = (minX: -180, maxX: 180, minY: -90, maxY: 90);

/// The bounds of EPSG:3857 in metres: the projection's square, half the
/// equator's length (pi times the WGS84 radius of 6378137 m) each way.
const Bounds webMercatorBounds = (
  minX: -20037508.342789244,
  maxX: 20037508.342789244,
  minY: -20037508.342789244,
  maxY: 20037508.342789244,
);

/// The bounds of a northern WGS84 UTM zone in metres: the range `geobase`
/// accepts for UTM coordinates.
const Bounds utmNorthBounds = (minX: 0, maxX: 1000000, minY: 0, maxY: 9329006);

/// The bounds of a southern WGS84 UTM zone in metres, likewise.
const Bounds utmSouthBounds = (
  minX: 0,
  maxX: 1000000,
  minY: 1116914,
  maxY: 10000000,
);

/// The flag an issue turns false, as the issue lookup table names it.
enum Affects {
  locationValid('location_valid'),
  compliant('compliant'),
  none('none');

  const Affects(this.jsonName);

  /// The name in the engine command interface.
  final String jsonName;
}

/// One row of the issue lookup table.
class IssueKind {
  const IssueKind(this.code, this.message, this.affects);

  final String code;
  final String message;
  final Affects affects;

  Map<String, Object?> toJson() => {
    'code': code,
    'message': message,
    'affects': affects.jsonName,
  };
}

/// The issue lookup table.
const issueKinds = [
  IssueKind(
    'engine_error',
    'The engine faulted on the item.',
    Affects.locationValid,
  ),
  // Raised by Node, which alone knows the endpoint a record came from.
  IssueKind(
    'chain_mismatch',
    "An offchain package's signed domain names a chain other than its "
        "endpoint's.",
    Affects.none,
  ),
  IssueKind(
    'undecodable_data',
    'The data does not decode against the schema.',
    Affects.locationValid,
  ),
  // Raised by Node, which alone knows what EAS Scan could not return.
  IssueKind(
    'unfetchable_data',
    "EAS Scan could not return the item's data.",
    Affects.locationValid,
  ),
  IssueKind(
    'unrecognised_location_type',
    'The location type is not one the engine reads.',
    Affects.locationValid,
  ),
  IssueKind(
    'missing_base_field',
    'A base field is absent under the names of the version the record claims.',
    Affects.compliant,
  ),
  IssueKind(
    'unknown_lp_version',
    'The version is not one the rule set lists.',
    Affects.compliant,
  ),
  IssueKind(
    'invalid_location',
    'The location is not valid for its stated location type.',
    Affects.locationValid,
  ),
  IssueKind(
    'mixed_base_field_names',
    'The schema\'s base-field names come from more than one spec version.',
    Affects.compliant,
  ),
  IssueKind(
    'deprecated_srs',
    'The srs is an authority:code shorthand that does not resolve to a system '
        'on the supported SRS list.',
    Affects.compliant,
  ),
  IssueKind(
    'srs_not_an_identifier',
    'The srs is not in a form the claimed version accepts.',
    Affects.compliant,
  ),
  IssueKind(
    'location_type_not_in_registry',
    'The location type is not in the claimed version\'s location type '
        'registry.',
    Affects.compliant,
  ),
  IssueKind(
    'location_not_json_text',
    'The location is an array or object written in a string field, and is '
        'not JSON text.',
    Affects.compliant,
  ),
  IssueKind(
    'location_wrapped_in_feature',
    'The location is a GeoJSON Feature, which was unwrapped to read its '
        'geometry; the location type calls for a bare geometry.',
    Affects.compliant,
  ),
  IssueKind(
    'unsupported_srs',
    'The srs does not resolve to a system on the supported SRS list.',
    Affects.none,
  ),
  IssueKind(
    'srs_contradicts_values',
    'A projected srs (EPSG:3857 or a UTM zone) over degree values.',
    Affects.none,
  ),
  IssueKind(
    'axis_order_unknown',
    'The location is a text pair whose axis order its numbers do not prove.',
    Affects.none,
  ),
  IssueKind(
    'axis_order_differs_from_srs',
    'The location type fixes an axis order other than the one the srs '
        'defines; the location type\'s order is used.',
    Affects.none,
  ),
  IssueKind(
    'event_time_read_as_milliseconds',
    'The event time was read from a value in milliseconds, by its size.',
    Affects.none,
  ),
  IssueKind(
    'event_time_read_as_microseconds',
    'The event time was read from a value in microseconds, by its size.',
    Affects.none,
  ),
  IssueKind(
    'event_time_read_as_nanoseconds',
    'The event time was read from a value in nanoseconds, by its size.',
    Affects.none,
  ),
  IssueKind(
    'event_time_read_as_year',
    'The event time was read from a year alone, as 00:00 UTC on 1 January of '
        'that year.',
    Affects.none,
  ),
  IssueKind(
    'event_time_read_as_date',
    'The event time was read from a date alone, as 00:00 UTC on that date.',
    Affects.none,
  ),
  IssueKind(
    'event_time_assumed_utc',
    'The event time was read from a date and time with no UTC offset, as UTC.',
    Affects.none,
  ),
  // Its detail is `date_range`, `unknown_format` or `out_of_range`.
  IssueKind(
    'event_time_unreadable',
    'An event-time field holds a value the index does not read, so it was '
        'skipped.',
    Affects.none,
  ),
];

/// The flag an issue code turns false, from the issue lookup table.
Affects affects(String code) =>
    issueKinds.firstWhere((kind) => kind.code == code).affects;

/// The names of the fields the event time is read from, first the strict list
/// (ADR 0011): the spec's names, in spec-version order.
const strictEventTimeFields = ['event_timestamp', 'eventTimestamp'];

/// Then the loose list: other names seen in real data, sorted alphabetically.
const looseEventTimeFields = ['actionDate', 'timestamp'];

/// How the event-time reader reads an integer's unit from its digit count
/// (#39), for an integer that is not negative and not of exactly 4 digits: a
/// value of at most a unit's digits, and more than an earlier one's, is in
/// that unit; the last has no limit. Each unit says how many of it make a
/// second and the issue that says the value was read in it; seconds, the
/// spec's unit, raise none.
const eventTimeUnits = [
  (maxDigits: 11, perSecond: 1, issue: null),
  (maxDigits: 14, perSecond: 1000, issue: 'event_time_read_as_milliseconds'),
  (maxDigits: 17, perSecond: 1000000, issue: 'event_time_read_as_microseconds'),
  (
    maxDigits: null,
    perSecond: 1000000000,
    issue: 'event_time_read_as_nanoseconds',
  ),
];

/// The event times a Postgres `timestamptz` holds, in Unix seconds, ends
/// included: 4714-11-24T00:00:00Z BC to 294276-12-31T23:59:59Z. They are the
/// only limit on an event time (ADR 0011).
const eventTimeRange = (min: -210866803200, max: 9224318015999);

/// A spec version the rule set lists: what the compliance pass checks a record
/// that claims it against (ADR 0009).
class SpecVersion {
  const SpecVersion({
    required this.forms,
    required this.fieldNames,
    required this.locationTypes,
    required this.textLocationTypes,
    required this.shorthandMustResolve,
  });

  /// The ways its version is written: `major.minor` and `major.minor.patch`.
  final Set<String> forms;

  /// The name it gives the schema field of each base field but the version.
  final Map<String, String> fieldNames;

  /// Its location type registry.
  final Set<String> locationTypes;

  /// The location types whose value may be plain text. A value of any other type
  /// is an array or object, which a string field holds as JSON text (D12).
  final Set<String> textLocationTypes;

  /// Whether an `authority:code` shorthand `srs` must resolve on the supported
  /// SRS list (D4). Where it need not, any shorthand is accepted (V3).
  final bool shorthandMustResolve;
}

/// The rules of each listed spec version.
const listedVersions = [
  SpecVersion(
    forms: {'0.1', '0.1.0'},
    fieldNames: {
      'srs': 'srs',
      'location_type': 'locationType',
      'location': 'location',
    },
    // The same fourteen as 0.2.0 (V4).
    locationTypes: _locationTypes,
    // A coordinate-decimal pair may be written as text (V5).
    textLocationTypes: {
      'h3',
      'geohash',
      'wkt',
      'address',
      'coordinate-decimal+lon-lat',
      'coordinate-decimal+lat-lon',
    },
    shorthandMustResolve: false,
  ),
  SpecVersion(
    forms: {'0.2', '0.2.0'},
    fieldNames: {
      'srs': 'srs',
      'location_type': 'location_type',
      'location': 'location',
    },
    locationTypes: _locationTypes,
    textLocationTypes: {'h3', 'geohash', 'wkt', 'address'},
    shorthandMustResolve: true,
  ),
];

/// The location type registry of 0.1 and 0.2.0: the 0.2 spec's nine, and the
/// five the user added (V4).
const _locationTypes = {
  'coordinate-decimal+lon-lat',
  'geojson-point',
  'geojson-line',
  'geojson-polygon',
  'h3',
  'geohash',
  'wkt',
  'address',
  'scaledCoordinates',
  'geojson',
  'point',
  'line',
  'polygon',
  'coordinate-decimal+lat-lon',
};

/// Whether an `srs` value is written as an identifier: an HTTP or HTTPS URI, a
/// URN, or an `authority:code` shorthand such as `EPSG:4326` (D4, D5, V3).
bool isSrsIdentifier(Object? srs) =>
    isSrsShorthand(srs) ||
    srs is String &&
        const {'http', 'https', 'urn'}.contains(Uri.tryParse(srs)?.scheme);

/// Whether an `srs` value is an `authority:code` shorthand: one authority, one
/// colon, one code.
bool isSrsShorthand(Object? srs) =>
    srs is String && _srsShorthand.hasMatch(srs);

final _srsShorthand = RegExp(r'^[A-Za-z][A-Za-z0-9.-]*:[A-Za-z0-9.-]+$');
