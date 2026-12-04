## Agent skills

### Issue tracker

Issues and specs live as GitHub issues; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical triage roles use the default labels; add one `size:xs`–`size:xl` label to record complexity. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: root `GLOSSARY.md` + `docs/adr/`. See `docs/agents/domain.md`.

### Changesets and releases

User-facing PRs update `README.md` and add a `.changeset/*.md` file (`bun x changeset`); internal, CI, ADR, and Dependabot PRs omit changesets. See `CONTRIBUTING.md` (`## Branching and releasing`) for SemVer rules and the `release:prepare` / `release:tag` runbook.
