/// The rule set's version. Bump it whenever a rule changes.
const rulesVersion = '1';

/// The spec versions the rule set lists.
const specVersions = ['0.1', '0.2.0'];

/// Each listed spec version in the written forms the compliance pass accepts.
const listedVersionForms = {'0.2', '0.2.0'};

/// The location types the location pass reads as GeoJSON.
const geoJsonLocationTypes = {'geojson', 'geojson-point', 'point'};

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
];

/// The flag an issue code turns false, from the issue lookup table.
Affects affects(String code) =>
    issueKinds.firstWhere((kind) => kind.code == code).affects;
