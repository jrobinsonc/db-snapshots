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

# Build a seed corpus covering valid Snapshot Headers and Connection configs.
corpus_dir="$WORK/fuzz_parsers_seed_corpus"
mkdir -p "$corpus_dir"
printf '%s' '-- db-snapshots: driver=mysql connection=local created=2026-10-31T21:30:45Z' > "$corpus_dir/header_valid.sql"
printf '%s\r\nSELECT 1;\r\n' '-- db-snapshots: driver=pgsql connection=staging created=2026-10-31T21:30:45Z' > "$corpus_dir/header_crlf.sql"
printf '%s' '{"connections":{"local":{"driver":"mysql"}}}' > "$corpus_dir/config_minimal.json"
printf '%s' '{"$schema":"./db-snapshots.schema.json","default_connection":"local","storage":"snapshots","connections":{"local":{"driver":"mysql","host":"127.0.0.1","port":3306,"user":"root","password":"${DB_PASSWORD}","database":"app"}}}' > "$corpus_dir/config_full.json"
(
  cd "$corpus_dir"
  python3 -m zipfile -c "$OUT/fuzz_parsers_seed_corpus.zip" \
    header_valid.sql \
    header_crlf.sql \
    config_minimal.json \
    config_full.json
)
