#!/bin/bash -eu

# Transpile the TypeScript fuzz target and its parser dependencies into a
# standalone CommonJS bundle so Jazzer.js can instrument every branch.
mkdir -p .clusterfuzzlite/dist
bun build src/fuzz/fuzz-parsers.ts \
  --target=node \
  --format=cjs \
  --outfile=.clusterfuzzlite/dist/fuzz_parsers.js
printf '\nexports.fuzz = module.exports.fuzz;\n' >> .clusterfuzzlite/dist/fuzz_parsers.js
printf '{"type":"commonjs"}\n' > .clusterfuzzlite/dist/package.json

# Install pinned @jazzer.js/core from the lockfile and place node_modules at the
# project root where compile_javascript_fuzzer expects it.
npm ci --prefix .clusterfuzzlite
rm -rf node_modules
mv .clusterfuzzlite/node_modules ./node_modules

compile_javascript_fuzzer db-snapshots .clusterfuzzlite/dist/fuzz_parsers.js -i fuzz_parsers --sync

# Package the shared seed corpus covering Snapshot Headers and Connection configs.
(
  cd tests/fuzz/corpus
  python3 -m zipfile -c "$OUT/fuzz_parsers_seed_corpus.zip" \
    header-valid.sql \
    header-multiline.sql \
    config-minimal.json \
    config-full.json
)
