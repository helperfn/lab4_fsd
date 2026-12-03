# DeptPulse Field Companion

An offline-first web app for a **campus Wi-Fi survey**. A student volunteer or the lab admin walks around campus, stands in a spot, and records the Wi-Fi download speed there. The app tags each reading with its location, stores it, finds weak blocks and dead spots in a background thread, and draws the result on a chart. All of it keeps working with no internet, which matters because the weak spots are exactly where the internet doesn't work.

It belongs to my DeptPulse project (monitoring CS department web services). When students report that a department service is "down", the first question is whether the service is broken or the campus Wi-Fi is. This app answers the Wi-Fi half.

## How to run

The app must run from `http://localhost`. Service Workers, Geolocation and `worker.js` do not work from a double-clicked file (`file://`).

1. Open the project folder in a terminal.
2. Run `python -m http.server 5500`
3. Open **http://localhost:5500** in Chrome or Edge.

Or, in VS Code, right-click `index.html` and choose **Open with Live Server**.

## My parameters (R = 244)

R = the last three digits of my register number = **244**.

| Code | Rule | Calculation | My version |
|---|---|---|---|
| P1 | R mod 3 → 0 clustering, 1 rolling stats, 2 anomaly | 244 ÷ 3 = 81 remainder **1** (3 × 81 = 243) | **Rolling statistics.** W = 3 + (244 mod 5) = 3 + 4 = **7** readings |
| P2 | R mod 4 → 0 bar, 1 line, 2 scatter, 3 donut | 244 ÷ 4 = 61 remainder **0** (4 × 61 = 244) | **Bar chart by category** (campus block) |
| P3 | 5,000 + 100 × (R mod 50) | 244 ÷ 50 = 4 remainder **44** → 5,000 + 4,400 | **9,400** test records |
| P4 | DB `<domain>_<R>`, category index if R even | 244 is even | DB **`deptpulse_244`**, index **`by_category`**; version 2 adds **`by_timestamp`** and a `locationStatus` field |
| P5 | Cache `<domain>-<R>-v1`, then `-v2` | | **`deptpulse-244-v1`**, later **`deptpulse-244-v2`** |
| P6 | Autosave every 2 + (R mod 4) s | 244 mod 4 = **0** → 2 + 0 | Draft saved every **2 seconds** and on every input |

In code (`app.js`, top of the file):
```js
const R = 244;
const DB_NAME = "deptpulse_" + R;          // P4
const TEST_COUNT = 5000 + 100 * (R % 50);  // P3 = 9400
const AUTOSAVE_MS = (2 + (R % 4)) * 1000;  // P6 = 2000 ms
const DEFAULT_WINDOW = 3 + (R % 5);        // P1 = 7
```

## What a reading holds

| Field | Type | Example |
|---|---|---|
| `id` | auto | 9402 |
| `timestamp` | auto (ms) | 1795710000000 |
| `lat`, `lng`, `accuracy` | Geolocation | 12.93450, 77.60600, 20 m |
| `locationStatus` | added in DB v2 | `gps`, `manual` or `pending` |
| `speed` | **numeric** (my field) | 3.2 Mbps |
| `block` | **categorical** (my field) | Hostel |
| `remarks` | **free text** (my field) | "drops near room 214" |
| `surveyor` | from settings | Omraan |

## Files

| File | What it does |
|---|---|
| `index.html` | page structure: form, chart, analysis, list, settings |
| `style.css` | mobile-first layout (one column, then a grid at 800 px and 1200 px) |
| `app.js` | main logic: storage, geolocation, IndexedDB, starting the worker, drawing |
| `analysis.js` | the P1 analysis; used by the worker **and** by the main-thread comparison |
| `worker.js` | background thread; loads `analysis.js` and reports progress |
| `manifest.json` | PWA name, colours, icons, standalone display |
| `service-worker.js` | caches the app shell, serves from cache, deletes old caches |
| `icons/` | app icons (192 and 512 px) |
| `data-flow.png` | data-flow diagram for the design note |

## How each task is done

1. **PWA:** `service-worker.js` caches all 9 files in `install`, serves cache-first in `fetch`, and deletes other caches in `activate`. The Online/Offline badge uses `navigator.onLine` plus the `online` and `offline` events.
2. **Local Storage:** six settings in one JSON key, `dpSettings`. **Threshold** and **window** go into the worker. **Metric**, **palette** and **threshold** go into the canvas. **Default block** and **name** go into the form and the saved reading. There's also a Reset Settings button.
3. **Session Storage:** the draft (`dpDraft`) is saved every 2 s and on every input, restored on refresh, and cleared after saving. The tab-only values (`dpTab`) are the visit count, readings added this session, and the current list filter.
4. **Geolocation:** `getCurrentPosition` is wrapped in a Promise with `enableHighAccuracy: true`, `timeout: 10000` and `maximumAge: 0` (reasons in the design note). Error codes 1, 2 and 3 each have their own message, and manual coordinates or "location pending" are offered as fallbacks. Start/Stop tracking uses `watchPosition` and `clearWatch`.
5. **IndexedDB:** my own Promise wrapper (`requestToPromise`, `transactionDone`). Full CRUD. The block filter uses `IDBKeyRange.only` on `by_category`, and the date filter uses `IDBKeyRange.bound` on `by_timestamp`. Generate Test Data writes 9,400 records in **one** transaction and shows the time taken.
6. **Web Worker:** the page sends the readings and settings with `postMessage`. The worker reports progress every ~10%. Cancel calls `terminate()`. A "Run on main thread" toggle runs the same function, and both runs are timed with `performance.now()`.
7. **Canvas:** a hand-drawn bar chart (average speed or count per block) with axes, labels, a legend and a threshold line. Weak blocks (P1 result) are drawn in red or orange. It's scaled for `devicePixelRatio`. Hover shows a tooltip, click lists that block's readings through the `by_category` index, and there's PNG export with `toBlob`.
8. **Offline:** after one online visit, the app opens offline. A new reading saves to IndexedDB (location falls back to pending), the worker re-runs, and the chart updates.

## Testing the cache bump (Task 8)
1. Open the app online once and check Cache Storage shows `deptpulse-244-v1`.
2. In `service-worker.js` change `deptpulse-244-v1` to `deptpulse-244-v2` and save.
3. Reload **twice**. After the first reload both caches can appear for a moment while the new service worker takes over. After the second, only `deptpulse-244-v2` is left, because `activate` deleted v1.

## Testing the version 2 migration
The app opens the database at version 2. To see the migration happen, open it once with `DB_VERSION = 1` (only `by_category` is created), add a reading, then change it back to `2` and reload. `onupgradeneeded` runs with `oldVersion = 1`: it adds `by_timestamp` and gives every old record a `locationStatus`.
