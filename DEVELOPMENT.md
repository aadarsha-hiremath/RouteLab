# Build RouteLab from source

Follow the [setup instructions](README.md) in a fresh directory. The launcher compiles strict TypeScript. To generate the local browser assets without starting a server, run the following command.

```powershell
node launch.mjs --build
```

The launcher writes JavaScript, HTML and CSS to `dist/`. Start the app through the launcher so module and worker requests use loopback. Restart after source changes.

## Toolchain

For v0.1.0-preview.1, use Node.js 24.24.0 as pinned in [`.nvmrc`](.nvmrc) and npm 11.19.1 as pinned in [package.json](package.json). Check both versions before installing dependencies. The Node.js download can bundle a different npm version. The [December 2026 security release](https://nodejs.org/en/blog/release/v24.24.0) reproduced all 23 original browser assets before the startup change. Keep the preview on loopback.

The lockfile includes TypeScript, Node type definitions and their transitive type dependency. The app uses no third-party runtime packages.

## Check the engine and application logic

After installing the locked dependencies, run the following command from the repository root.

```sh
npm run check
```

If PowerShell blocks the npm script, use `npm.cmd run check`. The [check script](package.json) runs strict TypeScript checks, verifies that the engine compiles without browser types, then runs the Node.js tests. The browser build above checks the application TypeScript separately.

### How the independent oracle works

The [test oracle](tests/oracle.ts) imports no production code. It removes a passage by its original input row, builds a distance matrix and uses Floyd–Warshall with exact `BigInt` arithmetic to compute all-pairs costs. A separate traversal finds the rooms still reachable from the entry.

The [comparison tests](tests/oracle.test.ts) check every ordered pair of distinct rooms on each small graph, first with all passages present and then with each passage removed in turn. They compare costs and reachability and sum the reported route against the surviving passages. Two shortest routes can differ, so a matching cost alone cannot prove that a reported path is valid.

The reference calculation takes `O(n³)` time per matrix for `n` rooms. Keeping it in the small-graph tests makes it practical to check the faster single-pair engine against a different algorithm.

## Check first launch

1. Open the local app in a fresh Chrome profile. Before interacting, verify **0 rooms / 0 passages**, **Manual** mode, an empty canvas and no results.
2. Choose **Load Foundry Crossing**. Verify 8 rooms, 9 passages and a cost increase from 4 to 7 for C–D.
3. Choose **Automatic** and reload. Verify that the preference persists and the workspace stays empty with no checks running.

## Project map

- `src/` contains graph validation, the file codec, path search and closure analysis.
- `app/` contains the browser interface, workspace handling, worker and request lifecycle.
- `tests/` contains the Node test suite and an independent graph oracle.
- `benchmarks/` contains synthetic workloads and an exhaustive comparison implementation.
- `fixtures/` holds example graphs.

The core benchmark script does not certify whole-browser memory usage. The private browser measurement harness and raw recordings are outside this distribution.

Keep generated assets, dependencies, local configuration, logs and personal workspaces out of version control.
