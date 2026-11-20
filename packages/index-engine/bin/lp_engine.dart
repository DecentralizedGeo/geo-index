import 'dart:convert';
import 'dart:io';

import 'package:h3_ffi/h3_ffi.dart';
import 'package:index_engine/index_engine.dart';

/// Reads one JSON request per stdin line and writes one JSON response per
/// stdout line. Logs go to stderr. Exits when stdin closes.
///
/// The H3 C library is loaded first, from the engine's own folder, so an
/// engine that answers `info` has loaded it.
Future<void> main() async {
  const H3FfiFactory().byPath(
    '${File(Platform.resolvedExecutable).parent.path}/libh3.so',
  );
  final lines = stdin.transform(utf8.decoder).transform(const LineSplitter());
  await for (final line in lines) {
    final request = (jsonDecode(line) as Map).cast<String, Object?>();
    stdout.writeln(jsonEncode(handle(request)));
  }
}
