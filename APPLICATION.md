# Check a level in RouteLab

[Set up RouteLab](README.md) before you start. The verified environment is desktop Chrome 159 on Windows. Physical touchscreen operation remains unverified.

## Start the application

From the directory containing this file, run `node launch.mjs`. Open [RouteLab on this computer](http://127.0.0.1:4173/). Stop the server with Ctrl+C. If the port is occupied, check whether you already have a running copy before starting another.

The launcher compiles strict TypeScript into `dist` and serves the emitted JavaScript, HTML and CSS from memory on IPv4 loopback. Restart after changing source. Opening the HTML directly misses the module server. To check just the build, run `node launch.mjs --build`.

RouteLab starts with an empty level and no analysis results. Choose **Add room** to start building or **Open** to load a saved project. Reloading the page starts another empty level, so export your work first.

## Check the sample

On the empty canvas, choose **Load Foundry Crossing**. RouteLab checks the sample and selects C–D.

1. Foundry Crossing starts with the entry S and objective T. The original path costs 4. The comparison shows that closing C–D increases the cost to 7.
2. Select D–T. The objective becomes unreachable. Select S–X to see why a side passage can close without affecting this journey.
3. Choose **Edit graph**, then **Connect**. Select E and T, enter cost 2 and choose **Apply & Check**. Select D–T again. The replacement costs 6.
4. Use **Level records** to inspect a room, rename it, set endpoints, change a cost or delete a passage. Deleting a room removes its incident passages after confirmation. Committed graph or endpoint changes clear the prior results.
5. Select a table heading twice to reverse its sort. **Impact order** restores the engine ranking. Lists longer than 64 entries have page controls.

## Create and keep a level

Start on the empty canvas or choose **New** to leave the sample. Choose **More → Paste records** and try these records. A single space or tab separates fields.

```text
room A
room B
room C
passage A B 2
passage B C 1
passage A C 5
```

Choose A and C as the endpoints. Click the project title to rename it. **Check passages** should find a cost of 3. The schematic uses layout space for legibility. Read costs from labels or records. At higher densities some labels are suppressed or shortened. Use the record list and comparison for exact IDs, costs and routes.

In **Edit graph**, drag a room or choose **Move**, select a room and use the arrow controls and **Place here**. Drag a + handle to another room or choose **Connect** and select two rooms. Under **More**, enable alignment guides or use **Reset layout** to restore generated positions. **Fit** only changes your view. **Inspect** lets you select without moving rooms. **Help** opens or replays the optional guide.

**Export** downloads a graph directly unless you have custom positions. With a custom layout, choose either copy.

- **Graph only** saves `level.routelab` without positions. Use it with readers that support RouteLab graph format v1.
- **With layout** saves `level-with-layout.routelabx`. Look for **level-with-layout** if Windows hides extensions. It reopens at Fit. Zoom and pan are temporary.

Confirm the browser kept your download before discarding changes. A request alone leaves the unsaved warning active. **Open** validates a candidate before asking to replace dirty work. Invalid positions in a valid workspace produce a warning and a generated layout. A crash or forced close can lose edits. RouteLab does not autosave or upload your level.

A project supports 2–512 rooms and up to 2,048 undirected passages. Use distinct IDs of 1–32 ASCII letters or digits, with hyphens and underscores allowed after the first character. Costs are decimal integers from 1 through 999,999,999 without leading zeros. Use one optional printable ASCII title, up to 80 characters, with no outside spaces. Version 1 files start with `RouteLab 1`, followed by the optional title, room and passage records, and exactly one entry and objective. See the [example file](fixtures/east.routelab).

## Choose when to check

**Manual** is the first-use default. **Apply** commits your edit. **Check passages** checks the current graph, and **Apply & Check** requests an immediate check with the edit. **Automatic** waits 400 ms after the latest valid mathematical change. An unfinished edit or gesture pauses pending work until you finish, then the full delay starts again. Moving rooms, changing the title or opening a file does not request a check. Both file types open unchecked. Neither mode runs a check on startup.

Use **Cancel pending** to stop a scheduled check. Returning to Manual cancels automatic work. An explicit check can finish in either mode. Only the analysis choice is remembered locally for this browser and address. If storage is unavailable, choose again after reloading.

## Navigate and recover

Use Tab, Shift+Tab and Enter or Space. On the graph, arrows pan or nudge a placement preview, + and − zoom and 0 fits the drawing. Use **Pan** to drag on touch screens. Escape leaves pan, expanded view or the current editing context. Apply or cancel a pending edit before a new analysis or export.

You can cancel an analysis or a detail. A failed detail keeps the summary unless a reply contradicts the document or summary. Retry after a timeout. An invalid file leaves the current document intact. Correct a rejected paste in the open form. Pasted rows follow the draft records and temporary validation pair when reporting combined line numbers.
