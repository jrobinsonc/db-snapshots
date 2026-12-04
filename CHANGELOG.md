# @jrobinsonc/db-snapshots

## 0.1.1

### Patch Changes

- [#176](https://github.com/jrobinsonc/db-snapshots/pull/176) [`2f6d3df`](https://github.com/jrobinsonc/db-snapshots/commit/2f6d3df49544b09e95e547e80b3ccba88767ae8a) Thanks [@jrobinsonc](https://github.com/jrobinsonc)! - Write typed literal passwords directly into `.db-snapshots.json` during `dbs init` with a warning to keep the file out of version control, instead of rewriting them to an unresolvable `${DB_PASSWORD}` placeholder.
