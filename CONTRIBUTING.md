# Contributing

## Requirements

- [Bun v1.5.0+](https://bun.com/docs/installation)
- [MySQL client CLI (`mysql` and `mysqldump`)](https://dev.mysql.com/doc/)

## Install, check, test and build

Install dependencies, run static checks, run the test suite and compile the standalone binary with Bun:

```sh
bun install
bun check         # type check
bun fmt --check   # check formatting (run `bun fmt` to fix)
bun lint          # lint (CI fails on errors, not warnings)
bun run test      # run the test suite (or `bun test`)
bun run build     # compile the standalone binary to dist/dbs
```

The project has no `lint`, `check` or `fmt` scripts in `package.json` on purpose (run `bun lint` directly rather than `bun run lint`): a script with one of those names would shadow Bun's built-in command.

## Branching and releasing

- `main` is the only release line; there are no maintenance branches.
- A release is a signed `v*` tag on a commit on `main`. The tag must match `version` in `package.json`.
- A released tag is never moved or reused. Fix a bad release by releasing a new version.
- Only repository admins can create, change or delete `v*` tags.

### Pull requests and changesets

- **User-facing PRs** (CLI commands, flags, behavior or configuration changes) update `README.md` and include a `.changeset/*.md` file (`bun x changeset`) summarizing the change for `CHANGELOG.md` and GitHub Release notes:
  - `minor`: new features and `0.x` breaking changes
  - `patch`: bug fixes and user-facing improvements
  - `major`: breaking changes once at `1.0.0+`
- **Internal PRs** (refactors, tests, CI/release tooling, ADRs and Dependabot updates) omit changesets.

### Cutting a release

Releases use a guided two-phase local workflow:

1. **Prepare the Release PR** — from a clean, up-to-date `main` branch with `gh` authenticated (`gh auth status` or `GITHUB_TOKEN` set), run:

   ```sh
   bun run release:prepare
   ```

   This consumes pending `.changeset/*.md` files via `changeset version` (updating `package.json` and `CHANGELOG.md`), syncs the pinned `$schema` URL and latest-release README link in `README.md`, runs `bun fmt`, `bun check`, `bun fmt --check`, `bun lint` and `bun test`, pushes `release/vX.Y.Z`, and opens the Release PR against `main`.

2. **Tag and publish** — once CI passes and the Release PR is merged into `main`, update `main` and cut the signed tag:

   ```sh
   git checkout main && git pull --ff-only
   bun run release:tag
   ```

   After explicit `y/N` confirmation, this creates and pushes the signed `vX.Y.Z` tag (`git tag -s vX.Y.Z -m "vX.Y.Z"`), triggering `.github/workflows/release.yml` to verify the tag, run CI, compile `dbs-<os>-<arch>` binaries for `linux-x64`, `linux-arm64`, `darwin-x64` and `darwin-arm64` plus `checksums.txt`, and publish them in the GitHub Release using the `## X.Y.Z` section from `CHANGELOG.md`.

## Project docs

- [`GLOSSARY.md`](GLOSSARY.md): the domain language used in code, issues and docs.
- [`docs/adr/`](docs/adr/): architecture decision records.
