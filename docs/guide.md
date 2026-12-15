# GateTally operating guide

## Before you require the gate

List the jobs your team requires today. Map each job to the directories, shared inputs and generated files that can affect it. Keep checks with unusual requirements in their existing workflows. A useful first deployment runs the new workflow alongside the current CI rules.

An example with two services and a shared contract lives in [examples/monorepo.json](../examples/monorepo.json). A real production rule should include everything needed to set up and run its tests in a fresh checkout. A command such as `npm ci && npm test` assumes an existing lockfile and an appropriate version of Node on the runner.

## Selection rules

Paths are relative to the repository root and case-sensitive. A trailing slash matches a whole directory. Other rules match one file exactly. Use `apps/api/` for a tree and `apps/api/Dockerfile` for a single file. Wildcards, negation and absolute paths are rejected. List every relevant root. A renaming commit counts the old and new paths separately.

| Policy field | Meaning |
| --- | --- |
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

## Preview and replay

Run commands from the repository root. Plan reads committed trees unless you supply paths.

```sh
node tools/gatetally.mjs plan --file apps/web/app.js --file docs/index.md
node tools/gatetally.mjs plan --base origin/main --head HEAD
node tools/gatetally.mjs plan --base HEAD~1 --head HEAD --direct --json
node tools/gatetally.mjs replay --last 50 --json
```

A replay compares up to 500 recent commits with their first parents. It uses the current working copy of the policy, skips the root commit and never executes historical test commands. A merge commit is one comparison. This is a way to spot unexpected skips and unmapped paths. Replay counts test jobs only and excludes planner and gate overhead. It cannot infer runner minutes, cost or historical PR boundaries. In a shallow clone, fetch full history before replaying.

For pull requests the planner compares the head with its merge base against the target. The actual tests use GitHub’s default PR checkout. Pushes and merge groups use direct comparisons. Manual dispatch selects everything. Missing or invalid revisions, ambiguous merge bases, invalid UTF-8, shallow history and Git errors trigger a full run. Each Git command has a 60-second timeout and a 32 MiB output limit. An oversized comparison selects all jobs. Replay stops with an error if its historical sample is incomplete.

## Interpret a run

The planner checks the generated workflow against the current policy before exporting the selected job IDs. Open the plan summary to see why each job ran. The final job checks every result against the original selection. A selected job must have succeeded and every unselected job must have skipped. A mismatch returns exit code 1. Invalid CLI arguments, policy errors and configuration drift return exit code 2. A successful local plan exits 0 even when it recommends running everything.

| Symptom | Action |
| --- | --- |
| Gate stays pending | Check the event, approval queue, merge conflicts, commit skip instructions, Actions permissions and the exact required check name. Confirm an older workflow is not still required. |
| Selected job skipped | Inspect the job condition and its dependencies. Restore the generated workflow with `sync` after reviewing local edits. |
| Every job runs | Run `plan --base origin/main` locally to find the first unmapped or shared file. Verify that the clone has full history and that the base ref exists. |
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
