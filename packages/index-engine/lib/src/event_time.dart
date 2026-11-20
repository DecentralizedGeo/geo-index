import 'process.dart';
import 'rule_set.dart';

/// The event-time reader (design §7.3, "Event time"): derives a record's
/// event time in Unix seconds from its event timestamp as attested, with the
/// issues that say how the value was read. They affect neither flag. The
/// attestation's own time, in Unix seconds, bounds a plausible event time.
({int? eventTime, List<Issue> issues}) readEventTime(
  String? eventTimestamp, {
  required int attestationTime,
}) {
  if (eventTimestamp == null) return (eventTime: null, issues: const []);
  // A uint256 can exceed an int.
  final value = BigInt.parse(eventTimestamp);
  // Zero means unset.
  if (value == BigInt.zero) return (eventTime: null, issues: const []);
  final unit = eventTimestampUnits.firstWhere(
    (unit) => unit.below == null || value < BigInt.from(unit.below!),
  );
  final eventTime = value ~/ BigInt.from(unit.perSecond);
  final implausible =
      eventTime < BigInt.from(eventTimeFloor) ||
      eventTime > BigInt.from(attestationTime + eventTimeMargin);
  return (
    eventTime: implausible ? null : eventTime.toInt(),
    issues: [
      if (unit.issue case final code?) Issue(code, field: 'event_timestamp'),
      if (implausible)
        const Issue('event_timestamp_implausible', field: 'event_timestamp'),
    ],
  );
}
