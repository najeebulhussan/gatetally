# Contributing to GateTally

Use Node.js 22 or newer, Git and Bash. Run `npm test` from the project root. No package installation is necessary. Linux runs the complete suite. On Windows, use WSL to include the Bash and Unix filename cases.

## Propose a change

1. Start with a small failing test. Use synthetic paths and temporary repositories. Remove confidential names and data.
2. Keep the CLI in `tools/gatetally.mjs` self-contained. A downstream repository copies just this file.
3. Run `npm run sync` after changing workflow generation or the local CI policy. Review the generated YAML.
4. Run `npm test`, `npm run demo` and `git diff --check`. Describe the previous outcome and the expected decision in your pull request.

The planner tests cover policy semantics. The Git tests exercise real commits and history. The workflow tests execute the embedded gate and check every combination of two selected or unselected jobs across five possible results.

For ordinary bugs, include the Node and Git versions, event type, a minimal example policy, relevant paths and expected jobs. Follow [SECURITY.md](SECURITY.md) for sensitive issues.
