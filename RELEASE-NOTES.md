# RouteLab v0.1.0-preview.1 · Experimental portfolio preview

**For local evaluation only. Do not use in production.** Build a weighted level map, choose an entry and objective, then see which passage closures force detours or cut off the objective.

## Memory exception

**Historical verdict — FAIL.** In two 30-cycle runs, whole-browser peak memory rose **158.891 MiB** and **132.387 MiB** above baseline. Both exceeded the **128 MiB** limit. Long editing sessions can therefore require more memory than budgeted.

The measurements covered the entire test browser process tree, including GPU processes. They predate the change to an empty starting canvas. The three first-workflow peaks and the settled-growth check passed. Memory has not been retested since the startup change.

The owner approved a publication exception for this failed peak check **only for v0.1.0-preview.1**. The exception leaves the FAIL verdict, measurement method and all five limits unchanged. Stable releases must meet every acceptance requirement. Later previews do not inherit the exception.

## What to try

- Start with an empty canvas or choose **Load Foundry Crossing** to analyze the sample.
- Compare the original route with a bypass and sort closures by impact.
- Choose **Check passages** in Manual mode, the default. Automatic mode waits 400 ms after you commit a change that affects the calculation.
- Export a graph (`.routelab`) or keep custom room positions in a workspace (`.routelabx`).

## Limits

- Up to 512 rooms and 2,048 two-way passages. Each check considers a single closure for one fixed journey.
- Verified on Windows with desktop Chrome 159, Node.js 24.24.0 and npm 11.19.1. Physical touchscreens and other platforms remain unverified.
- The owner reported successful Windows file-dialog, keyboard and Narrator checks. These checks do not establish full accessibility conformance.
- No project autosave. Reopen your download before discarding edits to confirm the browser saved it.

## Run from source

Follow the setup in `README.md` and keep the server on loopback. See `SECURITY.md` for private reporting instructions.

RouteLab uses the MIT License. The source includes `LICENSE`, `LEGACY-LICENSE.txt` and `PROVENANCE.md`.
