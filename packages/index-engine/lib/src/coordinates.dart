import 'dart:convert';

/// Reads a location as a coordinate pair written as text, in the order
/// written: a JSON array of two numbers, as the spec writes a
/// `coordinate-decimal` value, or a text pair of decimal numbers such as
/// `"-103.77, 44.96"`. Null when it is neither.
(double, double)? parsePair(Object? location) {
  if (location is! String) return null;
  if (_textPair.firstMatch(location) case final match?) {
    return (double.parse(match[1]!), double.parse(match[2]!));
  }
  try {
    if (jsonDecode(location) case [final num a, final num b]) {
      return (a.toDouble(), b.toDouble());
    }
  } on FormatException {
    return null;
  }
  return null;
}

/// Reads a location as a `string[]` of two decimal numbers, in the order
/// written. Null when it is not one.
(double, double)? parsePairArray(Object? location) {
  if (location case [
    final String a,
    final String b,
  ] when _decimalOnly.hasMatch(a) && _decimalOnly.hasMatch(b)) {
    return (double.parse(a), double.parse(b));
  }
  return null;
}

/// Reads a location as `scaledCoordinates` in the published schema's form
/// (D21): JSON text of one object whose members `x`, `y` and `scale` are
/// integers, `scale` above zero (D20). Its pair is `x / scale` then
/// `y / scale`. Null when it is not one.
(double, double)? parseScaledCoordinates(Object? location) {
  if (location is! String) return null;
  try {
    if (jsonDecode(location) case {
      'x': final num x,
      'y': final num y,
      'scale': final num scale,
    }) {
      if ((_whole(x), _whole(y), _whole(scale)) case (
        final int x,
        final int y,
        final int scale,
      ) when scale > 0) {
        return (x / scale, y / scale);
      }
    }
  } on FormatException {
    return null;
  }
  return null;
}

/// A JSON number read by value: the integer it is, whether written `10000`,
/// `10000.0` or `1E4`. Null when it has a fraction or is past the range of an
/// integer, as a decoded integer literal past that range is too.
int? _whole(num n) => switch (n) {
  int() => n,
  double() when n == n.truncateToDouble() && n.abs() < _intRange => n.toInt(),
  _ => null,
};

/// 2^63: the magnitude past which a double is no 64-bit integer.
const _intRange = 9223372036854775808.0;

final _decimalOnly = RegExp('^$_decimal\$');
final _textPair = RegExp('^\\s*($_decimal)\\s*,\\s*($_decimal)\\s*\$');
const _decimal = r'[-+]?(?:\d+(?:\.\d*)?|\.\d+)';
