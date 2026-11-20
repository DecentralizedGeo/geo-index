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
    'event_timestamp_read_as_milliseconds',
    'The event timestamp was read as milliseconds.',
    Affects.none,
  ),
  IssueKind(
    'event_timestamp_read_as_microseconds',
    'The event timestamp was read as microseconds.',
    Affects.none,
  ),
  IssueKind(
    'event_timestamp_read_as_nanoseconds',
    'The event timestamp was read as nanoseconds.',
    Affects.none,
  ),
  IssueKind(
    'event_timestamp_implausible',
    'The event timestamp gives an implausible time, so the record has no '
        'event time.',
    Affects.none,
  ),
];

/// The flag an issue code turns false, from the issue lookup table.
Affects affects(String code) =>
    issueKinds.firstWhere((kind) => kind.code == code).affects;

/// How the event-time reader reads an event timestamp's unit from its size
/// (design §7.3, "Event time"): a value below a unit's bound, and not below an
/// earlier one, is in that unit; the last has no bound. Each unit says how
/// many of it make a second and the issue that says the value was read in it;
/// seconds, the spec's unit, raise none.
const eventTimestampUnits = [
  (below: 100000000000, perSecond: 1, issue: null),
  (
    below: 100000000000000,
    perSecond: 1000,
    issue: 'event_timestamp_read_as_milliseconds',
  ),
  (
    below: 100000000000000000,
    perSecond: 1000000,
    issue: 'event_timestamp_read_as_microseconds',
  ),
  (
    below: null,
    perSecond: 1000000000,
    issue: 'event_timestamp_read_as_nanoseconds',
  ),
];

/// The earliest plausible event time, 2000-01-01T00:00:00Z in Unix seconds.
/// An event time before it is implausible and left null (design §7.3, §14).
const eventTimeFloor = 946684800;

/// How far after its attestation's own time an event time may fall, in
/// seconds: a day, which covers every UTC offset and a clock some hours fast.
/// A later event time is implausible and left null (design §7.3, §14).
const eventTimeMargin = 86400;
