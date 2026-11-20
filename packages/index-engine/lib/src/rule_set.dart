/// The rule set's version. Bump it whenever a rule changes.
const rulesVersion = '2';

/// The spec versions the rule set lists.
const specVersions = ['0.1', '0.2.0'];

/// Each listed spec version in the written forms the compliance pass accepts.
const listedVersionForms = {'0.2', '0.2.0'};

/// The location types the location pass reads as GeoJSON, whatever their
/// letter case (O4).
const geoJsonLocationTypes = {'geojson', 'geojson-point', 'point'};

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
  IssueKind(
    'unrecognised_location_type',
    'The location type is not one the engine reads.',
    Affects.locationValid,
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
    'invalid_location',
    'The location is not valid for its stated location type.',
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
];

/// The flag an issue code turns false, from the issue lookup table.
Affects affects(String code) =>
    issueKinds.firstWhere((kind) => kind.code == code).affects;
