# H3 build spike

> **Archived.** A point-in-time note from the v1 build, not maintained. Where it disagrees with the code, an ADR or the glossary, they win. See [the archive](../README.md).

**Date:** 2026-11-19
**Question:** can the H3 C library be compiled in the engine's Docker stage and loaded from an engine built with `dart compile exe`? The design (section 14) left this untried, and the fourth adversarial review asked for it to be tried before the engine's plan is written.

**Answer: yes.** It worked at the first correct attempt, with no change to the base images `geo-notary` already uses.

## What was run

A throwaway two-stage image, built and run with Docker 29.9.3 on linux x86_64. Nothing was added to this repository's code.

- **Engine stage (`dart:3.11.5`):** installs `cmake`, `build-essential` and `git`; fetches the H3 C library from `github.com/uber/h3` at commit `1b536c3`, the commit `h3_ffi` 0.8.0 pins as its submodule (its `VERSION` file says 4.5.0); builds `libh3.so` with the flags from upstream's `scripts/build_h3.sh`; compiles a probe with `dart compile exe`.
- **Runtime stage (`node:24-slim`):** copies the compiled probe and `libh3.so` into one folder and runs the probe.

## What was observed

- `libh3.so` is 151 KB and links only to `libm` and `libc`, both present in `node:24-slim`. The compiled probe is 6.7 MB.
- `dart pub get` resolved `h3_dart` 0.8.0 on Dart 3.11.5. It brings in `h3_ffi`, `h3_common`, `h3_web`, `geojson2h3`, `ffi`, `path` and `web`.
- `dart compile exe` succeeded with `h3_dart` imported, although the package also has a web implementation.
- The probe loaded the library with `const H3Factory().byPath(...)`, from the folder of its own executable, and printed:
  - `8928308280fffff`: valid, six boundary points, the first at longitude -122.41719971841658 and latitude 37.775197782893386. This is the example cell in H3's own documentation.
  - `85283473fffffff`: valid, six boundary points.
  - `8928308280ffff0` and `ffffffffffffffff`: `isValidCell` is false for both.

## What this settles for the design

- H3 stays in the engine. No fallback is needed.
- `isValidCell` is available, so the engine can tell a real cell from a value that only passes the D22 pattern. What such a record gets is still open (design section 14).
- `cellToBoundary` returns latitude and longitude as named fields, so the engine writes them longitude first.

## Not checked

- A native arm64 machine, and Android. The arm64 run below was under emulation, and Linux arm64 says nothing about an Android build, which uses the NDK through Flutter.
- `h3_core` beyond one call each of `latLngToCell`, `isValidCell` and `cellToBoundary`.
- Cells that cross the antimeridian or contain a pole, and pentagons.
- Performance, and loading the library once per engine process against once per record.

## Later the same day: arm64 and `h3_core`

**Linux arm64 works.** In a `dart:3.11.5` container on the x86_64 host, the H3 library was cross-compiled with `aarch64-linux-gnu-gcc`, and the probe with `dart compile exe --target-os linux --target-arch arm64`. `file` reports both as ARM aarch64. Run with `qemu-aarch64-static`, the probe returned the same boundary for `8928308280fffff` (one coordinate differs in its last digit) and `valid: false` for `8928308280ffff0`. Docker on this machine cannot run arm64 images, so the run was user-mode emulation inside an x86_64 container, not an arm64 image.

**`h3_core` 1.0.6 is a second workable route, with a different build command.**

- `dart compile exe` refuses it: "'dart compile' does not support build hooks, use 'dart build' instead."
- `dart build cli` works on Dart 3.11.5. It compiles the H3 C source itself, with no cmake step, and writes `bundle/bin/probe` beside `bundle/lib/libh3.so`. The bundle ran in `node:24-slim`.
- `dart build cli` prints that it "is in preview at the moment".
- The engine stage needed `build-essential` and `clang` installed; which of the two the hook uses was not checked.

**`h3_ffi` alone works.** The first probe was rebuilt with `h3_ffi: 0.8.0` as its only dependency and `const H3FfiFactory().byPath(...)` as the loader. `dart pub get` brought in four packages (`h3_ffi`, `h3_common`, `ffi`, `path`) in place of eight, and the output was identical for all four cells. The user chose `h3_ffi` for the engine.

**How the packages relate** (read from the upstream repositories and pub.dev pages on 2026-11-19):

| Package | What it is | The native library |
|---|---|---|
| `h3_ffi` | The bindings to the C library for the Dart VM. | You compile it and load it by path. |
| `h3_dart` | A wrapper that picks `h3_ffi` on the VM and `h3_web` (h3-js) in a browser, behind one API. | As `h3_ffi`. |
| `h3_flutter` | The same API for Flutter apps. | Prebuilt binaries ship with the package for each platform. |
| `h3_core` | A separate package by another publisher, with its own API. | Compiled from source at build time by Dart build hooks. |

`h3_core` was announced in [festelo/h3_dart issue 39](https://github.com/festelo/h3_dart/issues/39) (opened 2026-02-26, pinned by the maintainer on 2026-11-02, no reply). Its author reports that `h3_flutter`'s prebuilt iOS binaries failed to link in some build configurations.

## The files

`Dockerfile`:

```dockerfile
FROM dart:3.11.5 AS engine
RUN apt-get update && apt-get install -y --no-install-recommends cmake build-essential git ca-certificates && rm -rf /var/lib/apt/lists/*
# H3 C library at the commit h3_ffi 0.8.0 pins as its submodule
RUN git init -q /h3 && cd /h3 && git fetch -q --depth 1 https://github.com/uber/h3 1b536c34225191ba24a75a840f634d4a48c3b206 && git checkout -q FETCH_HEAD \
 && cat VERSION && mkdir build && cd build \
 && cmake .. -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DBUILD_TESTING=OFF -DENABLE_DOCS=OFF -DBUILD_FILTERS=OFF -DBUILD_GENERATORS=OFF -DBUILD_BENCHMARKS=OFF -DBUILD_FUZZERS=OFF -DCMAKE_LIBRARY_OUTPUT_DIRECTORY=lib \
 && cmake --build . --config Release --target h3 && ls -la lib
WORKDIR /app
COPY probe/pubspec.yaml ./
RUN dart pub get
COPY probe/bin ./bin
RUN mkdir -p /out && dart compile exe bin/probe.dart -o /out/probe && cp -L /h3/build/lib/libh3.so /out/libh3.so && ls -la /out

FROM node:24-slim AS runtime
COPY --from=engine /out/ /engine/
RUN ldd /engine/libh3.so; ls -la /engine
CMD ["/engine/probe", "8928308280fffff", "85283473fffffff", "8928308280ffff0", "ffffffffffffffff"]
```

`probe/pubspec.yaml`:

```yaml
name: h3_probe
environment:
  sdk: ">=3.11.0 <4.0.0"
dependencies:
  h3_dart: 0.8.0
  h3_ffi: 0.8.0
```

`probe/bin/probe.dart`:

```dart
import 'dart:convert';
import 'dart:io';
import 'package:h3_dart/h3_dart.dart';

void main(List<String> args) {
  final libPath = Platform.environment['H3_LIB'] ??
      '${File(Platform.resolvedExecutable).parent.path}/libh3.so';
  final h3 = const H3Factory().byPath(libPath);
  for (final s in args) {
    final cell = BigInt.parse(s, radix: 16);
    final valid = h3.isValidCell(cell);
    final out = <String, Object?>{'cell': s, 'valid': valid};
    if (valid) {
      out['boundary'] = h3.cellToBoundary(cell).map((c) => [c.lon, c.lat]).toList();
    }
    stdout.writeln(jsonEncode(out));
  }
}
```

`Dockerfile.arm64`:

```dockerfile
FROM dart:3.11.5
RUN apt-get update && apt-get install -y --no-install-recommends cmake build-essential git ca-certificates gcc-aarch64-linux-gnu libc6-dev-arm64-cross qemu-user-static file && rm -rf /var/lib/apt/lists/*
RUN git init -q /h3 && cd /h3 && git fetch -q --depth 1 https://github.com/uber/h3 1b536c34225191ba24a75a840f634d4a48c3b206 && git checkout -q FETCH_HEAD \
 && mkdir build && cd build \
 && cmake .. -DCMAKE_SYSTEM_NAME=Linux -DCMAKE_SYSTEM_PROCESSOR=aarch64 -DCMAKE_C_COMPILER=aarch64-linux-gnu-gcc -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DBUILD_TESTING=OFF -DENABLE_DOCS=OFF -DBUILD_FILTERS=OFF -DBUILD_GENERATORS=OFF -DBUILD_BENCHMARKS=OFF -DBUILD_FUZZERS=OFF -DCMAKE_LIBRARY_OUTPUT_DIRECTORY=lib \
 && cmake --build . --target h3 >/dev/null && file -L lib/libh3.so
WORKDIR /app
COPY probe/pubspec.yaml ./
RUN dart pub get >/dev/null
COPY probe/bin ./bin
RUN mkdir -p /out && dart compile exe --target-os linux --target-arch arm64 bin/probe.dart -o /out/probe && cp -L /h3/build/lib/libh3.so /out/libh3.so && file /out/probe /out/libh3.so
ENV H3_LIB=/out/libh3.so
CMD ["qemu-aarch64-static", "-L", "/usr/aarch64-linux-gnu", "/out/probe", "8928308280fffff", "8928308280ffff0"]
```

`Dockerfile.core` (its probe calls `latLngToCell`, `isValidCell` and `cellToBoundary` from `package:h3_core/h3_core.dart`, with `h3_core: 1.0.6` as the only dependency):

```dockerfile
FROM dart:3.11.5 AS engine
RUN apt-get update && apt-get install -y --no-install-recommends build-essential clang ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY core/pubspec.yaml ./
RUN dart pub get 2>&1 | tail -3
COPY core/bin ./bin
RUN mkdir -p /out; echo "== dart compile exe =="; dart compile exe bin/probe.dart -o /out/probe 2>&1 | tail -8; echo "exit=$?"
RUN echo "== dart build cli =="; dart build cli -o /out/bundle 2>&1 | tail -12; find /out -maxdepth 4 | head -30
FROM node:24-slim
COPY --from=engine /out/ /out/
CMD ["sh","-c","ls -R /out | head -30; /out/bundle/bundle/bin/probe || /out/bundle/bin/probe"]
```
