# Design note: DeptPulse Field Companion (R = 244)

## The problem
Students blame department services for being "down" when the real problem is often weak campus Wi-Fi in one block. A surveyor walks the campus, records the speed at each spot, and the app shows which blocks are weak right now, even in places with no signal.

## Where each piece of data lives, and why

| Data | Stored in | Why this API and not another |
|---|---|---|
| Readings (speed, block, remarks, lat/lng, accuracy, time, status) | **IndexedDB** `deptpulse_244`, store `entries` | Thousands of structured records that need indexes and range queries, and the worker reads all of them. Local Storage holds only strings and is too small and slow for 9,400 records |
| Settings (name, weak threshold, window W, bar metric, palette, default block) | **Local Storage** `dpSettings` | Small, must survive closing the browser, read once at start-up. IndexedDB would be overkill for one object |
| Half-typed reading (draft) | **Session Storage** `dpDraft` | Work in progress for this tab only. Should survive a refresh but not leak into another tab or come back next week |
| Visit count, readings added this session, current filter | **Session Storage** `dpTab` | Tab-only values. A second tab has its own filter and counters |
| App shell (HTML, CSS, JS, worker, manifest, icons) | **Cache Storage** `deptpulse-244-v1` (Service Worker) | Lets the app open with no network. The version in the name lets me replace old files cleanly |
| Last analysis result | in memory (`lastResult`) | Rebuilt from IndexedDB each run, so storing it would only risk showing stale numbers |

## Field choices
- **Speed (Mbps), numeric:** the thing being surveyed. It feeds the P1 rolling statistics and the bar heights.
- **Block, categorical:** where problems are reported and fixed (the lab admin fixes a block's access point). It feeds the P2 bar chart and the `by_category` index.
- **Remarks, free text:** context the numbers can't give, like "drops near the stairs" or "only on the 2nd floor".

## Data flow
![Data-flow diagram](data-flow.png)

1. **Geolocation** fills lat, lng and accuracy in the form. If it fails, manual coordinates or "location pending".
2. **Session Storage** saves the draft every 2 s and on every input.
3. Save writes the reading to **IndexedDB**.
4. The page reads all readings and sends them, plus **Local Storage** settings (window, threshold), to the **Web Worker**.
5. The worker returns rolling stats per block and dead spots. **Canvas** draws them, styled by the settings (metric, palette, threshold).
6. The **Service Worker** cache makes every step above work offline.

If any one API is removed, something downstream stops working. That's how I checked it really is one chain.

## Task 6 choice: postMessage, not IndexedDB inside the worker
The page reads the readings with `getAll()` and sends them to the worker with `postMessage`.
- The worker needs the settings anyway, and it **can't read Local Storage**, so the page has to send a message regardless. Sending the readings in the same message keeps one input path.
- The page already reads IndexedDB for the list, so there's no second copy of the database code inside the worker.
- The same `analyseReadings(entries, settings)` function then works unchanged on the main thread, which makes the timing comparison fair.
- **Trade-off:** 9,400 objects are copied into the worker (structured clone). That took a few milliseconds, small next to the ~1 s analysis. With hundreds of thousands of records, opening IndexedDB inside the worker would be better.

## Geolocation options
- `enableHighAccuracy: true`: a block is only about 100 m across, so I need GPS-level accuracy to tell spots apart.
- `timeout: 10000`: a surveyor is standing still; 10 s is enough for a fix without making them wait long.
- `maximumAge: 0`: every reading is taken at a new spot. A cached position from 30 s ago could be in a different corridor.

## Beyond the class examples
- **Weak Wi-Fi alert:** the worker's result raises a red banner naming the blocks whose last 7 readings average below the threshold.
- **Dead-spot finder:** for every reading, the worker averages the speeds within 25 m (haversine). This finds the worst spot even inside a block that looks fine on average.
- **Browser speed estimate:** fills the speed from `navigator.connection.downlink` where Chrome supports it.
- **Storage usage** shown with `navigator.storage.estimate()`.
