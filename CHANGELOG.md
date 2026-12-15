# Changelog

## 0.2.0 · 2026-12-15

### Safer rollout

- New installations start in observation mode. The gate runs all suites and highlights failures in jobs the proposed policy would have skipped.
- Commit exact job expectations in `cases`. Failed cases stop workflow generation and CI planning.
- The final check rejects plans that omit unconditional jobs. For pull requests, the planner includes changes in the tested merge tree and verifies its parents where available.
- Unexpected checkouts run every suite. Installation and workflow generation refuse symlinked output paths.

### Local tooling

- `doctor` checks tracked coverage, stale rules, the installed CLI, policy cases and generated workflow drift. Use `--strict` to fail on warnings.
- `plan --staged` previews the Git index. `report` creates a self-contained HTML report that summarizes historical job selection.
- Added a JSON Schema, an executable CLI, an offline package installation test and a reproducible report example.

### Upgrade from 0.1

Copy the reviewed `tools/gatetally.mjs` into your project and run `node tools/gatetally.mjs sync`. Review and commit the CLI and workflow together. Existing policies without `mode` continue to enforce selective execution. Set `"mode": "observe"` explicitly to compare decisions with full runs.

## 0.1.0 · 2026-12-15

- Added local Git change detection, transitive test selection, a generated GitHub Actions gate and first-parent replay.
