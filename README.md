# GateTally

[![GitHub Actions](https://github.com/najeebulhussan/gatetally/actions/workflows/gatetally.yml/badge.svg?branch=main)](https://github.com/najeebulhussan/gatetally/actions/workflows/gatetally.yml)
[![MIT](https://img.shields.io/badge/license-MIT-096f61.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-223952.svg)](tools/gatetally.mjs)

**One required GitHub Actions check for a monorepo.** Select affected tests from the full Git diff. Fail the check if a selected job skips, fails, disappears or gets cancelled.

Start in **observation mode**. Every suite runs, and the final summary flags failures the proposed policy would have missed. Switch to selective execution after you trust the rules.

![In a 4,182-file example, skipping a required API job blocks the gate. Passing it lets the web job safely skip.](docs/decision.svg)

## Try it in 30 seconds

You need Git and Node.js 22 or newer. The CLI has no package dependencies and needs no GitHub token.

```sh
git clone https://github.com/najeebulhussan/gatetally.git
cd gatetally
node tools/gatetally.mjs demo
npm run demo:report
```

The first demo simulates a missed API test and a successful retry. Open `gatetally-report.html` from the second demo to filter 12 synthetic commits and inspect each decision. In that example, the rules select 21 of 48 possible test jobs. Your own project’s results will differ.

## Why this exists

GitHub [documents two different outcomes](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#handling-skipped-but-required-checks). Filtering out an entire workflow can leave a required check pending. An individual job skipped by a condition can appear successful. Teams have discussed the problem in [GitHub Community #44490](https://github.com/orgs/community/discussions/44490) and [Newsboat #3399](https://github.com/newsboat/newsboat/issues/3399).

Large diffs add a second problem. [A paths-filter user reported](https://github.com/dorny/paths-filter/issues/227) that only 3,000 of 4,182 changed files were detected. GateTally reads paths directly from local Git history. A [regression test](test/git.test.mjs) commits 4,181 documentation files and one API file sorted last, then verifies both the API and integration suites are selected.

## Install in your repository

From the root of your project, point Node at the copy you cloned. Replace the example command with the test command your project normally runs on Ubuntu.

```sh
node ../gatetally/tools/gatetally.mjs init --run "npm ci && npm test"
```

The installer writes three files, starts in observation mode and refuses to overwrite an existing installation. If you already use GateTally, follow the [upgrade notes](CHANGELOG.md).

| File | Purpose |
| --- | --- |
| `tools/gatetally.mjs` | The standalone CLI, including its MIT license |
| `gatetally.json` | Test commands and selection rules you maintain |
| `.github/workflows/gatetally.yml` | Generated GitHub Actions workflow you review and commit |

Replace the starter policy with your own rules. This example proposes running integration tests whenever the API changes. It proposes all suites for a root Makefile edit or an unfamiliar directory. The two cases keep those expectations testable.

```json
{
  "mode": "observe",
  "shared": ["Makefile", "infra/"],
  "ignore": ["docs/", "README.md"],
  "cases": [
    { "name": "API edit", "files": ["services/api/billing.js"], "expect": ["api", "integration"] },
    { "name": "Guide only", "files": ["docs/intro.md"], "expect": [] }
  ],
  "jobs": [
    {
      "id": "api",
      "paths": ["services/api/"],
      "affects": ["integration"],
      "run": "make test-api"
    },
    {
      "id": "web",
      "paths": ["apps/web/"],
      "run": "make test-web"
    },
    {
      "id": "integration",
      "paths": ["tests/integration/"],
      "run": "make test-integration"
    }
  ]
}
```

Use commands that exist in your repository. See the [larger policy](examples/monorepo.json) for a shared package with multiple consumers.

```sh
node tools/gatetally.mjs sync
node tools/gatetally.mjs check
node tools/gatetally.mjs plan --file services/api/billing.js
node tools/gatetally.mjs plan --staged
node tools/gatetally.mjs doctor
node tools/gatetally.mjs report --last 50 --out ci-impact.html
```

The single-file preview above produces this plan.

```text
Observation mode · all jobs run. Proposed decisions follow.
provided paths · 1 changed · 0 ignored
RUN   api            path match  "services/api/billing.js"
SKIP  web            unaffected
RUN   integration    affected by api
```

The report uses first-parent history from a full clone with at least two commits. It runs offline and excludes changed paths, commit messages and test commands. Keep generated reports out of source control. See the [operating guide](docs/guide.md) for JSON output, diagnostic codes and editor setup.

## Roll out selective CI

1. Commit all three files. Keep existing required checks while testing the new workflow.
2. Check code changes, documentation changes and a known test failure. If the summary reports a missed failure, fix the paths or `affects` and add a policy case.
3. Set `"mode": "enforce"`, run `node tools/gatetally.mjs sync` and commit the reviewed diff. Confirm the expected jobs skip and a selected failure still fails the final check.
4. Add **GateTally required** to your branch rules. Remove superseded path-filtered requirements only after verifying equivalent coverage. Leave unrelated requirements in place.

The CLI never edits branch rules. A repository’s maintainers decide when to require the result.

## How enforcement works

| Change or result | Decision |
| --- | --- |
| Only explicitly ignored files | Skip conditional suites. The final check still runs. |
| A file owned by several jobs | Run every owner and all jobs reached through `affects`. |
| File moved between services | Consider both old and new paths. |
| Shared, unmapped or CI file | Run every suite. |
| Missing history, shallow clone or unreadable diff | Run every suite and explain the fallback. |
| Selected job skipped or missing | Fail the final check. |
| Failed planner, invalid policy or stale workflow | Fail the check. Repair the configuration or regenerate the workflow. |

The generated workflow listens for pull requests and merge groups without path filters. A manual dispatch runs every suite. Each suite runs independently on Ubuntu. The final job compares actual results with the plan using `always()` and direct `needs`. It has no checkout or token permissions.

**Limits.** A workflow that GitHub never starts cannot report a result. Examples include a skip directive in the commit message or a run awaiting approval. Your policy defines ownership and dependencies. Protect changes to the workflow, CLI and policy with review. See the [operating guide](docs/guide.md) for matching rules, deployment limits and troubleshooting.

## Development

```sh
npm test
npm run doctor
npm run test:package
```

These commands run the test suite, check tracked files against the policy, and install the packed CLI in a fresh offline npm cache. No install step is required. See [contributing](CONTRIBUTING.md), [security](SECURITY.md) and the [MIT license](LICENSE).
