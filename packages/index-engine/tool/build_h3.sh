#!/bin/sh
# Builds the H3 C library, version 4.5.0, and writes it to DIR/libh3.so, beside
# where lp_engine is compiled. The sources and the cmake build go in DIR/h3.
# The commit is the one h3_ffi 0.8.0 pins as its submodule, and the flags are
# from the H3 build spike (docs/archive/research/2026-11-19-h3-build-spike.md), with
# linting off so an installed clang-tidy is not run over the library.
# Usage: tool/build_h3.sh DIR
set -eu
dir=$1
commit=1b536c34225191ba24a75a840f634d4a48c3b206

rm -rf "$dir/h3"
git init -q "$dir/h3"
git -C "$dir/h3" fetch -q --depth 1 https://github.com/uber/h3 "$commit"
git -C "$dir/h3" checkout -q FETCH_HEAD
cmake -S "$dir/h3" -B "$dir/h3/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON \
  -DBUILD_TESTING=OFF -DENABLE_DOCS=OFF -DBUILD_FILTERS=OFF -DBUILD_GENERATORS=OFF \
  -DBUILD_BENCHMARKS=OFF -DBUILD_FUZZERS=OFF -DENABLE_LINTING=OFF -DCMAKE_LIBRARY_OUTPUT_DIRECTORY=lib
cmake --build "$dir/h3/build" --config Release --target h3
cp -L "$dir/h3/build/lib/libh3.so" "$dir/libh3.so"
