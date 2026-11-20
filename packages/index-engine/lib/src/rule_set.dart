/// The rule set's version. Bump it whenever a rule changes.
const rulesVersion = '1';

/// The spec versions the rule set lists.
const specVersions = ['0.1', '0.2.0'];

/// One row of the issue lookup table.
class IssueKind {
  const IssueKind(this.code, this.message, this.affects);

  final String code;
  final String message;

  /// The flag the issue turns false: `location_valid`, `compliant` or `none`.
  final String affects;

  Map<String, Object?> toJson() => {
    'code': code,
    'message': message,
    'affects': affects,
  };
}

/// The issue lookup table.
const issueKinds = [
  IssueKind(
    'engine_error',
    'The engine faulted on the item.',
    'location_valid',
  ),
];
