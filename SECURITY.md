# Security and trust boundaries

GateTally is a CI scheduling and verification tool. It trusts reviewed workflow definitions, the vendored CLI, test commands and the repository policy. A contributor who can rewrite these files may alter the outcome. A successful shell command can also hide a failing test if its exit code is swallowed.

- Require trusted review of `gatetally.json`, `tools/gatetally.mjs`, `.github/workflows/`, local actions and test scripts. Use CODEOWNERS with enforced review where appropriate.
- Run untrusted pull requests on isolated GitHub-hosted runners with read-only permissions. Keep credentials and production deployment access out of test commands. Do not switch to `pull_request_target` to run contributed code.
- The generated final job has no checkout and no token permissions. It verifies reported job results, which cannot establish that the underlying tests were sufficient.
- Local `doctor`, `plan` and `replay` output can contain repository paths. Review output before sharing it. The hosted planner summarizes reasons without printing changed file names.
- Report HTML contains job IDs, short commit hashes, a policy digest and counts. Treat it as internal until reviewed.
- Keep unrelated required checks in place. For centrally enforced policy across repositories, use organizational controls outside the pull request’s editable files.

## Reporting

For sensitive findings, use GitHub’s private vulnerability reporting option under the repository’s Security tab if available. If it is unavailable, open a public issue asking for a private contact channel without including sensitive details, reproduction steps or credentials.
