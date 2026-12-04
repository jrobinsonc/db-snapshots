# Allow literal passwords in `.db-snapshots.json`

`dbs init` prefers existing environment variables and offers `${VAR}` references for them, but when the user types a literal password (or a literal URL containing credentials) `init` writes it directly into `.db-snapshots.json` and prints a warning to keep the file out of version control. `dbs` never creates or modifies `.env*` files.

## Considered Options

- **Replace a typed literal password with `${DB_PASSWORD}` and tell the user to edit `.env` (original v0.1.0 design)**: Keeps `.db-snapshots.json` safe to commit by default, but breaks onboarding whenever the project does not already define `DB_PASSWORD` — running `dbs create` or `dbs load` immediately after `dbs init` fails until the user manually edits `.env`.
- **Write the typed password into `.env` automatically**: Keeps `.db-snapshots.json` secret-free and works out of the box, but mutating application `.env*` files is surprising, risks clobbering formatting or comments, and crosses into managing files the tool does not own.

## Consequences

- `dbs init` always produces a working `.db-snapshots.json` without touching `.env*` files.
- Projects that already define `DB_*`, `MYSQL_*`, `POSTGRES_*`, or `DATABASE_URL` in the shell environment or `.env*` still get secret-free `${VAR}` configs via env-var detection.
- Any config containing a literal password must not be committed to version control; `init` warns prominently whenever a literal password is written, and the `.gitignore` prompt (`#94`) offers to ignore `.db-snapshots.json` alongside Snapshot Storage in that case.
