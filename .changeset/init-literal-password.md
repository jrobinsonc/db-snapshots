---
'@jrobinsonc/db-snapshots': patch
---

Write typed literal passwords directly into `.db-snapshots.json` during `dbs init` with a warning to keep the file out of version control, instead of rewriting them to an unresolvable `${DB_PASSWORD}` placeholder.
