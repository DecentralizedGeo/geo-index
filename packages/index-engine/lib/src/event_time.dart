import 'process.dart';
import 'rule_set.dart';

/// The event-time reader (ADR 0011; design §7.3, "Event time"): reads a
/// record's event time, in Unix seconds, from the first field on the strict
/// list, then the loose list, that the schema types as an integer or a string
/// and whose value gives one instant. A listed field whose value gives none
/// leaves `event_time_unreadable` and the next is tried; an unset one is
/// passed over. The issues say how the value was read, and affect neither
/// flag. No rule reads the clock or the machine's time zone.
({int? eventTime, List<Issue> issues}) readEventTime(
  List<({String type, String name})> fields,
  Map<String, Object?> values,
) {
  final readable = {
    for (final field in fields)
      if (field.type == 'string' || _integerType.hasMatch(field.type))
        field.name,
  };
  final issues = <Issue>[];
  for (final name in [...strictEventTimeFields, ...looseEventTimeFields]) {
    // A schema can repeat a name with another type; a value that is not text
    // is passed over.
    if (!readable.contains(name) || values[name] is! String) continue;
    final reading = _read(values[name] as String);
    if (reading.seconds case final seconds?) {
      return (
        eventTime: seconds,
        issues: [
          ...issues,
          if (reading.issue case final code?) Issue(code, field: name),
        ],
      );
    }
    if (reading.issue case final code?) {
      issues.add(Issue(code, field: name, detail: reading.detail));
    }
  }
  return (eventTime: null, issues: issues);
}

/// What one value gives: an instant in Unix seconds with the issue that says
/// how it was read, if any; or no instant, with `event_time_unreadable` and
/// its detail, or with no issue when the value is unset.
typedef _Reading = ({int? seconds, String? issue, String? detail});

const _Reading _unset = (seconds: null, issue: null, detail: null);

_Reading _unreadable(String detail) =>
    (seconds: null, issue: 'event_time_unreadable', detail: detail);

/// An instant, or `out_of_range` where a `timestamptz` cannot hold it.
_Reading _instant(BigInt seconds, String? issue) =>
    seconds < BigInt.from(eventTimeRange.min) ||
        seconds > BigInt.from(eventTimeRange.max)
    ? _unreadable('out_of_range')
    : (seconds: seconds.toInt(), issue: issue, detail: null);

/// Reads a value as decoded: an integer field's decimal string, or a string
/// field's text.
_Reading _read(String value) {
  // Lower-case `t` and `z` are read as `T` and `Z`.
  final text = value.trim().toUpperCase();
  if (text.isEmpty) return _unset;
  // A numeric string follows the integer rules; a uint256 can exceed an int.
  if (_integer.hasMatch(text)) {
    final digits = _withoutLeadingZeros(text);
    return digits == null
        ? _unreadable('out_of_range')
        : _readInteger(BigInt.parse(digits));
  }
  if (_decimal.hasMatch(text)) {
    final [whole, fraction] = text.split('.');
    final digits = _withoutLeadingZeros(whole);
    if (digits == null) return _unreadable('out_of_range');
    final up = fraction.contains(RegExp('[1-9]'));
    // A zero, like an integer zero, means unset.
    if (!up && (digits == '0' || digits == '-0')) return _unset;
    // Seconds, rounded down: a negative value with a fraction is a second
    // earlier than its whole part.
    final seconds = BigInt.parse(digits);
    final down = digits.startsWith('-') && up;
    return _instant(down ? seconds - BigInt.one : seconds, null);
  }
  if (_readDate(text) case final reading?) return reading;
  final parts = text.split(_rangeSeparator);
  if (parts.length == 2 && parts.every(_isRangeEnd)) {
    return _unreadable('date_range');
  }
  return _unreadable('unknown_format');
}

/// An integer's digits, with its sign and without leading zeros; null when
/// more than [_maxDigits] remain, which no unit brings back into range.
/// Checked before `BigInt.parse`, whose cost grows faster than the length.
String? _withoutLeadingZeros(String integer) {
  final negative = integer.startsWith('-');
  final digits = integer
      .substring(negative ? 1 : 0)
      .replaceFirst(_leadingZeros, '');
  if (digits.length > _maxDigits) return null;
  return negative ? '-$digits' : digits;
}

/// One end of a date range: a date, a date-time or a 4-digit year that gives
/// an instant.
bool _isRangeEnd(String part) =>
    (_year.hasMatch(part) || _dateShape.hasMatch(part)) &&
    _read(part).seconds != null;

_Reading _readInteger(BigInt value) {
  // Zero means unset.
  if (value == BigInt.zero) return _unset;
  if (value.isNegative) return _instant(value, null);
  final digits = value.toString().length;
  if (digits == 4) {
    return _instant(
      BigInt.from(DateTime.utc(value.toInt()).millisecondsSinceEpoch ~/ 1000),
      'event_time_read_as_year',
    );
  }
  final unit = eventTimeUnits.firstWhere(
    (unit) => unit.maxDigits == null || digits <= unit.maxDigits!,
  );
  return _instant(value ~/ BigInt.from(unit.perSecond), unit.issue);
}

/// Reads an ISO 8601 extended date, or date and time, in front of
/// `DateTime.parse` (#39): the shape is checked first, every written part
/// must come back unchanged from `DateTime.utc` (no Feb 30, hour 25 or second
/// 60), and the offset must be a real one. Null when the text is not of that
/// shape; a year alone is an integer, read before this.
_Reading? _readDate(String text) {
  final match = _dateShape.firstMatch(text);
  if (match == null) return null;
  final [year, month, day, hour, minute, second] = [
    for (final group in [1, 2, 3, 4, 5, 6]) int.parse(match[group] ?? '0'),
  ];
  final written = DateTime.utc(year, month, day, hour, minute, second);
  if ((written.year, written.month, written.day) != (year, month, day) ||
      (written.hour, written.minute, written.second) !=
          (hour, minute, second)) {
    return _unreadable('unknown_format');
  }
  if (match[4] == null) {
    return _instant(_floorSeconds(written), 'event_time_read_as_date');
  }
  final offset = match[7];
  if (offset != null &&
      offset != 'Z' &&
      (int.parse(match[8]!) > 23 || int.parse(match[9]!) > 59)) {
    return _unreadable('unknown_format');
  }
  // `Z` is appended where no offset is written, so that the machine's time
  // zone is never used.
  final instant = DateTime.parse(offset == null ? '${text}Z' : text);
  return _instant(
    _floorSeconds(instant),
    offset == null ? 'event_time_assumed_utc' : null,
  );
}

/// An instant in whole Unix seconds, rounded down.
BigInt _floorSeconds(DateTime instant) {
  final microseconds = instant.microsecondsSinceEpoch;
  return BigInt.from((microseconds - microseconds % 1000000) ~/ 1000000);
}

final _integerType = RegExp(r'^u?int\d*$');
final _integer = RegExp(r'^-?\d+$');
final _decimal = RegExp(r'^-?\d+\.\d+$');
final _year = RegExp(r'^\d{4}$');
final _leadingZeros = RegExp(r'^0+(?=\d)');

/// The most digits an integer can have and still be in range in some unit:
/// the latest instant a `timestamptz` holds, in nanoseconds, has 22.
const _maxDigits = 25;

/// A date, or a date and time with seconds and their fraction optional, and
/// an optional `Z` or `±hh:mm`/`±hhmm` offset, after trimming and upper-casing.
final _dateShape = RegExp(
  r'^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?'
  r'(Z|[+-](\d{2}):?(\d{2}))?)?$',
);

/// What joins the two ends of a date range, after upper-casing. A hyphen
/// joins them only with a space on each side, since a date's own hyphens never
/// have one.
final _rangeSeparator = RegExp(r'\s*[~/]\s*|\s+(?:TO|-)\s+');
