# GateTally

**One required GitHub Actions check for monorepos.** GateTally reads the full Git diff, selects affected test suites and blocks a green result when a selected job was skipped.

Try the 4,182-file example with Node.js 22 or newer. No packages or GitHub token are needed.

```sh
git clone https://github.com/najeebulhussan/gatetally.git
cd gatetally
node tools/gatetally.mjs demo
npm test
```

See the [example policy](examples/monorepo.json), the [generated workflow](.github/workflows/gatetally.yml) and the [single-file tool](tools/gatetally.mjs).

[MIT license](LICENSE)
