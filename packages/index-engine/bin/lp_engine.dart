import 'dart:convert';
import 'dart:io';

import 'package:index_engine/index_engine.dart';

/// Reads one JSON request per stdin line and writes one JSON response per
/// stdout line. Logs go to stderr. Exits when stdin closes.
Future<void> main() async {
  final lines = stdin.transform(utf8.decoder).transform(const LineSplitter());
  await for (final line in lines) {
    final request = (jsonDecode(line) as Map).cast<String, Object?>();
    stdout.writeln(jsonEncode(handle(request)));
  }
}
