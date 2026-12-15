# GateTally operating guide

## Before you require the gate

List the jobs your team requires today. Map each job to the directories, shared inputs and generated files that can affect it. Keep checks with unusual requirements in their existing workflows. A useful first deployment runs the new workflow alongside the current CI rules.

An example with two services and a shared contract lives in [examples/monorepo.json](../examples/monorepo.json). A real production rule should include everything needed to set up and run its tests in a fresh checkout. A command such as `npm ci && npm test` assumes an existing lockfile and an appropriate version of Node on the runner.

## Observation and enforcement

The installer chooses `"mode": "observe"`. It runs every configured job and shows proposed skips in the plan and final summary. Any failure blocks the gate, including one in a job marked for a future skip. The final summary highlights these missed failures. Add dependencies or refine paths, then add a policy case for each correction. New projects with only one unconditional job can replace the starter rule with their own independent suites.

After representative runs, set `"mode": "enforce"`, regenerate the workflow and review both changes. Older policies without `mode` keep their original enforcement behavior. To reverse selective execution, set `mode` back to `observe` and run `sync`. The final job name stays the same.

## Selection rules

Paths are relative to the repository root and case-sensitive. A trailing slash matches a whole directory. Other rules match one file exactly. Use `apps/api/` for a tree and `apps/api/Dockerfile` for a single file. Wildcards, negation and absolute paths are rejected. List every relevant root. A renaming commit counts the old and new paths separately.

| Policy field | Meaning |
| --- | --- |
| `mode` | Either `observe` or `enforce`. Use an explicit mode in new policies. |
| `cases` | Up to 250 named examples. Each compares the exact set of proposed jobs with the expected IDs, independent of ordering and rollout mode. |
| `$schema` | Optional editor hint. The CLI validates locally and never fetches a schema. |
| `jobs` | One to 64 independent test jobs. Every job requires a unique `id` and a nonempty `run` command. |
| `jobs[].id` | A lowercase letter followed by up to 39 lowercase letters, digits or underscores. |
| `jobs[].paths` | A nonempty list of input paths unless `always` is true. |
| `jobs[].always` | Select this job even for an empty diff or ignored files. |
| `jobs[].affects` | Also select these jobs whenever this job is selected. Recursion stops at previously visited jobs. All selected jobs can run in parallel. |
| `jobs[].run` | Bash command on a fresh Ubuntu 24.04 runner with the repository checked out. Supports LF-separated lines. GitHub expressions are rejected. |
| `shared` | Paths that require every suite, such as root build scripts or a toolchain lockfile. |
| `ignore` | Paths that may safely skip testing if no job or shared rule owns them. |
| `push` | Optional single branch name, such as `main`, for additional push runs. |

GateTally checks shared inputs first. Its own CLI and policy, `.github/workflows/`, `.github/actions/` and the root `.gitattributes` always select all jobs. Explicit owners take precedence over ignores. Any remaining unrecognized path selects all jobs.

Suppose `contracts` affects `api`, and `api` affects `integration`. A contract change runs all three. A change owned only by `integration` runs just that job. If one suite needs an artifact from another, keep those steps together or use an existing workflow that implements the dependency.

## Test the policy

Copy [gatetally.schema.json](../gatetally.schema.json) beside your configuration and add `"$schema": "./gatetally.schema.json"` for editor suggestions. The schema covers structure. The CLI checks cross-references, duplicate keys and expectations.

The following entries fit the [example policy](../examples/monorepo.json). Place them in the top-level `cases` array. Each name must be unique and each file must be a concrete path.

```json
[
  { "name": "API contract", "files": ["packages/contracts/client.ts"], "expect": ["contracts", "api", "web", "integration"] },
  { "name": "API only", "files": ["services/api/app.js"], "expect": ["api", "integration"] },
  { "name": "Guide", "files": ["docs/intro.md"], "expect": [] }
]
```

Both missing jobs and unwanted extra jobs break a case. A broken case stops `sync`, `check`, `report` and the CI planner. Local `plan` and `replay` remain available to diagnose an unexpected selection.

## Preview and replay

Run commands from the repository root. Use `--staged` for the current index or provide one or more explicit paths. Other comparisons use committed trees.

```sh
node tools/gatetally.mjs plan --file apps/web/app.js --file docs/index.md
node tools/gatetally.mjs plan --staged --json
node tools/gatetally.mjs plan --base origin/main --head HEAD
node tools/gatetally.mjs plan --base HEAD~1 --head HEAD --direct --json
node tools/gatetally.mjs replay --last 50 --json
node tools/gatetally.mjs report --last 50 --out ci-impact.html
```

A replay compares up to 500 recent commits with their first parents. It uses the current working copy of the policy, skips the root commit and never executes historical test commands. A merge commit is one comparison. This is a way to spot unexpected skips and unmapped paths. Replay counts test jobs only and excludes planner and gate overhead. It cannot infer runner minutes, cost or historical PR boundaries. In a shallow clone, fetch full history before replaying.

Plan JSON uses `selected` for the proposed set and `scheduled` for the actual set. In observation mode, `scheduled` includes all jobs. The replay JSON fields `scheduled`, `skipped` and `potential` always project what enforcement would do.

The self-contained HTML report combines replay results with current tracked-file coverage. Filter by all, some or no suites and expand a row to inspect a commit. It requires a matching workflow and installed CLI. It refuses to overwrite an existing report. The report contains abbreviated commit hashes, a policy digest, job IDs and aggregate counts. Review these before sharing it.

For pull requests the planner compares the head with its merge base against the target. On a merge checkout it also includes paths changed between the target and the actual merged tree. This covers an edit to a file that the base branch moved between services. An unexpected checkout or parent pair selects all suites.

Pushes and merge groups use direct comparisons. Manual dispatch selects everything. Missing revisions, ambiguous merge bases, invalid UTF-8, shallow history and Git errors trigger a full run in CI. Each Git command has a 60-second timeout and a 32 MiB output limit. An oversized comparison selects all jobs. Replay stops with an error if its historical sample is incomplete.

## Diagnose configuration

Run `node tools/gatetally.mjs doctor` after staging the three installed files. The command examines the Git index and the working copy of the policy, CLI and workflow. Coverage assigns each tracked path to one category. More than one job can own a path. Use `--json` for machine-readable findings and `--strict` to turn warnings into failures.

| Code | Meaning and next step |
| --- | --- |
| GT001 | Workflow is missing or stale. Review policy cases, then run `sync`. |
| GT002 | The installed CLI is missing or differs from the one you invoked. Check which version you intend to use. |
| GT003 | A case failed. Review both missed and additional jobs. |
| GT101 | A required installation file is untracked. Stage it before committing. |
| GT102 | Unmapped paths trigger full runs. Assign owners or keep that conservative fallback. |
| GT103 | A rule has no effective tracked matches. Check spelling and whether higher-priority rules own the files. |
| GT104 | A selective policy has no cases. Start with an essential suite and a deliberate skip. |

Doctor returns 0 when healthy, 1 for diagnostic errors or strict warnings, and 2 for invalid input or execution errors. The file counts measure path classification. They do not establish that test coverage is sufficient.

## Interpret a run

The planner checks the generated workflow against the current policy before exporting the selected job IDs. Open the plan summary to see why each job ran. The final job checks every result against the original selection. A selected job must have succeeded and every unselected job must have skipped. A mismatch returns exit code 1. Invalid CLI arguments, policy errors and configuration drift return exit code 2. A successful local plan exits 0 even when it recommends running everything.

| Symptom | Action |
| --- | --- |
| Gate stays pending | Check the event, approval queue, merge conflicts, commit skip instructions, Actions permissions and the exact required check name. Confirm an older workflow is not still required. |
| Selected job skipped | Inspect the job condition and its dependencies. Restore the generated workflow with `sync` after reviewing local edits. |
| Every job runs | Check for observation mode. Run `plan --base origin/main` to find the first unmapped or shared file. Verify full history and the base ref. |
| Stale workflow | Run `node tools/gatetally.mjs sync` and review the diff. Commit the new YAML together with the policy. |
| Empty output from the planner | Inspect the planner job log. A missing selection is a failure. A legitimate empty selection is `[]`. |
| A test fails but its job succeeds | Check the exit code of the configured command. Remove error suppression and ensure the test runner propagates failure. |

## Scope and maintenance

Each test job has a 30-minute timeout. The planner and gate each have five minutes. The workflow uses a pinned checkout action and disables credential persistence. When upgrading the CLI, review the new source and action pin, then run `sync` and `check`. The generated workflow is overwritten during sync. Keep custom logic in reviewed repository scripts.

This version targets independent shell-based tests on GitHub-hosted Linux runners. External workflow aggregation, custom action steps, service containers, reusable workflows, deployment credentials and matrix expansion are outside its scope. Keep those jobs separate where needed. See [security guidance](../SECURITY.md).

## References

- [GitHub required checks, skipped workflows and merge queues](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)
- [GitHub path filter comparisons and limits](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#git-diff-comparisons)
- [GitHub job results and direct dependencies](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#needs-context)
- [Git diff options](https://git-scm.com/docs/git-diff)
