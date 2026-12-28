[README.md](https://github.com/user-attachments/files/36913609/README.md)
# RouteLab

If a gate closes behind the player, can they still reach the exit? RouteLab helps level designers answer that question before building a level. Draw rooms and passages, choose an entry and an objective, then test each passage closure in one run. RouteLab shows which closures leave the route intact, force a detour or cut off the objective.

**v0.1.0-preview.1 · Experimental portfolio preview.** For local evaluation only. Do not use in production.

> **Known limitation.** Both 30-cycle tests failed the 128 MiB limit for peak memory growth across the browser. The [exception for this preview](RELEASE-NOTES.md#memory-exception) leaves the stable release requirements unchanged.

**Foundry Crossing demo**

On first launch you’ll see an empty canvas in **Manual** mode, with zero rooms, zero passages and no results. Choose **Load Foundry Crossing** to load and analyze the example below.

![Foundry Crossing in Inspect mode. Closing C–D sends the route from S to T through E, raising its cost from 4 to 7. The table identifies D–T as the only closure that disconnects T.](docs/foundry-crossing.png)

## What you can do

- Draw rooms and connect them with two-way passages. Assign a travel cost to each passage.
- Sort closures by impact and select a row to compare the original route with its bypass.
- Export a graph as `.routelab` or keep your room positions in a `.routelabx` workspace.

## Quick start on Windows

The verified environment is desktop Chrome 159 on Windows with Node.js 24.24.0 and npm 11.19.1. Physical touchscreens, other browsers and other operating systems remain unverified. See the [development notes](DEVELOPMENT.md) for setup and checks.

Download the source ZIP from the [preview release](https://github.com/aadarsha-hiremath/RouteLab/releases/tag/v0.1.0-preview.1) and extract it. In the folder containing `package.json`, open PowerShell and check your versions.

```powershell
node --version
npm.cmd --version
```

Node.js can bundle a different npm version. With the verified versions in place, install the locked development packages and launch RouteLab. The first install may need internet access.

```powershell
npm.cmd ci --include=dev --ignore-scripts --no-audit --no-fund
node launch.mjs
```

Open `http://127.0.0.1:4173/` in Chrome. The launcher compiles the app and serves it only on your computer. Keep PowerShell open while you work. Press Ctrl+C there to stop the server.

## Try Foundry Crossing

Choose **Load Foundry Crossing** on the empty canvas. RouteLab checks all nine passages between the eight rooms. Each row shows what happens when just that passage closes.

1. Start with the highlighted C–D passage. The original journey costs 4. Closing C–D raises the cost to 7.
2. Select D–T. Without that passage, the objective is unreachable.
3. Select S–X. That closure cuts off a side room, but the original journey still works.

Try adding a second exit. Choose **Edit graph → Connect**, select E and T, enter a cost of 2 and choose **Apply & Check**. Select D–T again. The player can now reach T through E at a total cost of 6. The [user guide](APPLICATION.md) covers keyboard controls, editing and saving layouts.

## Architecture

The editor and the calculation engine share strict TypeScript types. The browser draws the map with SVG so rooms and passages can receive focus and respond to pointer input. A Web Worker keeps route searches off the interface thread. The app has no third-party runtime dependencies.

```mermaid
flowchart LR
    Files[Local files] <-->|Open and export| Editor[Editor and workspace]
    Editor -->|Graph snapshot| Worker[Web Worker]
    Worker -->|Search| Engine[Graph engine]
    Engine -->|Routes and costs| Worker
    Worker -->|Results| Editor
    Editor --> View[SVG map and closure table]
```

The [workspace](app/state.ts) cancels superseded jobs and rejects stale replies. Manual checks are the default. Automatic mode waits 400 ms after a committed change that affects the calculation. [Room positions](app/document.ts) affect only the drawing, so dragging a room never triggers a search.

## How closure analysis works

All passage costs are positive, so the [engine](src/resilience.ts) uses [Dijkstra’s algorithm](src/search.ts) with a binary min-heap to find one shortest route. Closing a passage outside that route leaves the route available. Removing an edge cannot lower the minimum cost, so those closures need no further search.

For an indexed graph with `n` rooms, `m` passages and `k` passages on the chosen route, the summary takes `k + 1` searches instead of `m + 1`. Time is `O((k + 1) × (n + m log(m + 2)))` and space is `O(n + m)`. A single corridor offers no savings. If the objective is already unreachable, one search suffices.

In Foundry Crossing, the original route has four passages. The summary therefore takes five searches for the nine closures, compared with ten if every closure required a fresh search.

The summary distinguishes an equally cheap detour from an intact route. RouteLab computes bypass details on demand. Selecting a closure can cost another search, but the summary need only store one row per passage and the original route.

## Tests and measured results

After installation, run the type checks and test suite from the project folder.

```powershell
npm.cmd run check
```

All 36 tests passed. The [independent test oracle](tests/oracle.ts) removes passages by input row and computes exact costs with Floyd–Warshall and `BigInt`. The [comparison tests](tests/oracle.test.ts) check reachability and verify the route against the surviving passages.

| Check | Recorded result |
|---|---|
| Correctness | The engine agreed with the oracle across 108,284 trials on 819 graphs. |
| Summary time | The median was 203.1 ms across 22 browser trials on a synthetic map with 512 rooms and 2,048 passages. |
| Repeated-session memory | Both 30-cycle runs failed. Peak memory rose 158.891 MiB and 132.387 MiB above baseline against a 128 MiB limit. |

The timing and memory measurements used Chrome 159 on Windows before the change to an empty starting canvas. Timing varies by machine. Memory covers the whole test browser process tree, including GPU processes. The [release notes](RELEASE-NOTES.md) explain the failed check.

## Workload and limits

The engine accepts 2–512 rooms and up to 2,048 two-way passages with integer costs from 1 to 999,999,999. Each result covers one entry, one objective and one closure. The model cannot represent locks, one-way movement or simultaneous closures.

## Security and privacy

After setup the app works offline. Project data stays local. The browser can remember your analysis mode. RouteLab has no project autosave. Export your work before closing the tab and reopen the download to verify it.

- [Foundry Crossing](fixtures/level.routelab) and [East wing](fixtures/east.routelab) are synthetic examples.
- [Development](DEVELOPMENT.md) explains the project structure and checks.
- [Security reporting](SECURITY.md) explains how to report a suspected vulnerability privately.

## Maintenance and contributions

This preview is for evaluation. For a non-sensitive bug, open a GitHub issue with your browser version, expected result and steps using a synthetic map. Discuss larger changes in an issue first. Keep pull requests focused and include a regression test for behavior changes.

## License and credits

RouteLab uses the [MIT License](LICENSE). Copyright (c) 2026 Aadarsha Hiremath.
Keep the [legacy MIT notice](LEGACY-LICENSE.txt) with the reused material. See [source and licensing](PROVENANCE.md) for attribution and third-party terms.

## How this preview was reviewed

OpenAI Codex assisted with implementation, testing and documentation. The project owner tested the Windows workflows and approved this preview. Independent human review remains pending and is required for a stable release.
