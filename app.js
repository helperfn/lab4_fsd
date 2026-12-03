// =============================================
// DeptPulse Field Companion - Lab 4 (HTML5 APIs)
// R = 244
//
// The chain:
// Geolocation -> form -> Session Storage (draft) -> IndexedDB (save)
//   -> Web Worker (P1 rolling stats) -> Canvas (P2 bar chart)
// Local Storage settings go into the worker AND the canvas.
// Service Worker makes all of it load offline.
// =============================================


// ---------- my register-number parameters ----------
const R = 244;
const DB_NAME = "deptpulse_" + R;          // P4: deptpulse_244
const DB_VERSION = 2;                      // P4: must reach version 2
const STORE = "entries";
const TEST_COUNT = 5000 + 100 * (R % 50);  // P3: 5000 + 100 x 44 = 9400
const AUTOSAVE_MS = (2 + (R % 4)) * 1000;  // P6: 2 + 0 = every 2 seconds
const DEFAULT_WINDOW = 3 + (R % 5);        // P1: 3 + 4 = 7

// ---------- storage keys ----------
const SETTINGS_KEY = "dpSettings";   // Local Storage
const DRAFT_KEY = "dpDraft";         // Session Storage
const TAB_KEY = "dpTab";             // Session Storage

const BLOCKS = ["Main Block", "Block 2", "Block 3", "Library", "Canteen", "Hostel"];

const DEFAULT_SETTINGS = {
    name: "",
    threshold: 5,              // Mbps, below this = weak signal
    window: DEFAULT_WINDOW,    // rolling window W
    metric: "avg",             // bar height: "avg" speed or "count"
    palette: "campus",
    defaultBlock: ""
};

// used if the real location can't be found when generating test data
const FALLBACK_CENTRE = { lat: 12.9345, lng: 77.6060 };


// ---------- elements ----------
function $(id) { return document.getElementById(id); }

const netBadge = $("netBadge");
const tabInfo = $("tabInfo");
const alertBox = $("alertBox");

const entryForm = $("entryForm");
const formTitle = $("formTitle");
const speedInput = $("speedInput");
const blockInput = $("blockInput");
const remarksInput = $("remarksInput");
const locateBtn = $("locateBtn");
const trackBtn = $("trackBtn");
const locationText = $("locationText");
const manualBox = $("manualBox");
const manualLat = $("manualLat");
const manualLng = $("manualLng");
const formError = $("formError");
const saveBtn = $("saveBtn");
const cancelEditBtn = $("cancelEditBtn");
const draftNote = $("draftNote");

const canvas = $("chart");
const ctx = canvas.getContext("2d");
const tooltip = $("tooltip");
const barDetails = $("barDetails");

const analyseBtn = $("analyseBtn");
const mainThreadToggle = $("mainThreadToggle");
const cancelBtn = $("cancelBtn");
const progressBar = $("progressBar");
const progressText = $("progressText");
const analysisSummary = $("analysisSummary");

const filterBlock = $("filterBlock");
const filterFrom = $("filterFrom");
const filterTo = $("filterTo");
const entryList = $("entryList");
const listSummary = $("listSummary");
const generateText = $("generateText");


// ---------- app state ----------
let settings = Object.assign({}, DEFAULT_SETTINGS);
let tab = { visits: 0, added: 0, filter: { block: "all", from: "", to: "" } };
let db = null;
let currentLocation = null;   // { lat, lng, accuracy } from Geolocation
let watchId = null;           // for Start/Stop tracking
let editingId = null;
let lastResult = null;        // the worker's latest result (drawn on the canvas)
let currentWorker = null;
let barRects = [];            // bar positions, for hover and click (hit-testing)


// ---------- helpers ----------
function escapeHtml(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatTime(ms) {
    return new Date(ms).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}


// =============================================
// TASK 1: online/offline badge + Service Worker registration
// =============================================

function updateBadge() {
    if (navigator.onLine) {
        netBadge.textContent = "Online";
        netBadge.classList.remove("offline");
    } else {
        netBadge.textContent = "Offline";
        netBadge.classList.add("offline");
    }
}

window.addEventListener("online", updateBadge);
window.addEventListener("offline", updateBadge);

async function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
        console.log("Service workers are not supported in this browser.");
        return;
    }
    try {
        await navigator.serviceWorker.register("service-worker.js");
    } catch (error) {
        console.log("Service worker registration failed:", error);
    }
}


// =============================================
// TASK 2: Local Storage settings (they change the worker AND the chart)
// =============================================

function loadSettings() {
    try {
        const saved = localStorage.getItem(SETTINGS_KEY);
        if (saved) settings = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(saved));
    } catch (error) {
        settings = Object.assign({}, DEFAULT_SETTINGS);
    }
    fillSettingsForm();
}

function fillSettingsForm() {
    $("setName").value = settings.name;
    $("setThreshold").value = settings.threshold;
    $("setWindow").value = settings.window;
    $("setMetric").value = settings.metric;
    $("setPalette").value = settings.palette;
    $("setBlock").value = settings.defaultBlock;
    $("windowLabel").textContent = settings.window;
}

function saveSettings() {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        return true;
    } catch (error) {
        $("settingsMsg").className = "error";
        $("settingsMsg").textContent = "Settings could not be saved: " + error.message;
        return false;
    }
}

$("settingsForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const msg = $("settingsMsg");

    const threshold = Number($("setThreshold").value);
    const windowSize = Number($("setWindow").value);
    if (!(threshold >= 1 && threshold <= 200)) {
        msg.className = "error";
        msg.textContent = "Weak signal threshold must be between 1 and 200 Mbps.";
        return;
    }
    if (!(Number.isInteger(windowSize) && windowSize >= 2 && windowSize <= 50)) {
        msg.className = "error";
        msg.textContent = "Rolling window must be a whole number from 2 to 50.";
        return;
    }

    settings.name = $("setName").value.trim();
    settings.threshold = threshold;
    settings.window = windowSize;
    settings.metric = $("setMetric").value;
    settings.palette = $("setPalette").value;
    settings.defaultBlock = $("setBlock").value;

    if (saveSettings()) {
        $("windowLabel").textContent = settings.window;
        msg.className = "success";
        msg.textContent = "Saved. Re-running the analysis with the new settings...";
        await runAnalysis(false);   // settings -> worker -> canvas
        msg.textContent = "Saved. The analysis and chart now use these settings.";
    }
});

$("resetSettingsBtn").addEventListener("click", async function () {
    localStorage.removeItem(SETTINGS_KEY);
    settings = Object.assign({}, DEFAULT_SETTINGS);
    fillSettingsForm();
    $("settingsMsg").className = "success";
    $("settingsMsg").textContent = "Settings reset to defaults.";
    await runAnalysis(false);
});


// =============================================
// TASK 3: Session Storage (draft + tab-only values)
// =============================================

function loadTab() {
    try {
        const saved = sessionStorage.getItem(TAB_KEY);
        if (saved) tab = Object.assign(tab, JSON.parse(saved));
    } catch (error) {
        console.log("Tab data could not be read:", error);
    }
    tab.visits++;            // counts reloads in THIS tab only
    saveTab();
    filterBlock.value = tab.filter.block;
    filterFrom.value = tab.filter.from;
    filterTo.value = tab.filter.to;
}

function saveTab() {
    try {
        sessionStorage.setItem(TAB_KEY, JSON.stringify(tab));
    } catch (error) {
        console.log("Tab data could not be saved:", error);
    }
    tabInfo.textContent = "This tab: " + tab.visits + " visit(s), " + tab.added + " reading(s) added";
}

function saveDraft() {
    if (editingId !== null) return;   // don't overwrite the draft while editing an old reading

    // nothing typed yet: don't keep an empty draft
    if (speedInput.value === "" && remarksInput.value === "" && manualLat.value === "" &&
        manualLng.value === "" && currentLocation === null && (blockInput.value === "" || blockInput.value === settings.defaultBlock)) {
        sessionStorage.removeItem(DRAFT_KEY);
        return;
    }

    const draft = {
        speed: speedInput.value,
        block: blockInput.value,
        remarks: remarksInput.value,
        manualLat: manualLat.value,
        manualLng: manualLng.value,
        location: currentLocation
    };
    try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        draftNote.textContent = "Draft autosaved at " + new Date().toLocaleTimeString() + " (this tab only).";
    } catch (error) {
        draftNote.textContent = "Draft could not be saved in this tab.";
    }
}

// Order on start-up: restore the draft FIRST (including any location it held),
// because Geolocation only runs later when the user presses the button.
// So a fresh location is never overwritten by an old draft.
function restoreDraft() {
    try {
        const saved = sessionStorage.getItem(DRAFT_KEY);
        if (!saved) {
            blockInput.value = settings.defaultBlock;   // Local Storage default
            return;
        }
        const draft = JSON.parse(saved);
        speedInput.value = draft.speed || "";
        blockInput.value = draft.block || settings.defaultBlock;
        remarksInput.value = draft.remarks || "";
        manualLat.value = draft.manualLat || "";
        manualLng.value = draft.manualLng || "";
        if (draft.location) {
            currentLocation = draft.location;
            showLocation();
        }
        draftNote.textContent = "Draft restored from this tab's session.";
    } catch (error) {
        console.log("Draft could not be restored:", error);
    }
}

function clearDraft() {
    sessionStorage.removeItem(DRAFT_KEY);
}

// autosave every 2 seconds (P6) and on every change
setInterval(saveDraft, AUTOSAVE_MS);
[speedInput, blockInput, remarksInput, manualLat, manualLng].forEach(function (el) {
    el.addEventListener("input", saveDraft);
});


// =============================================
// TASK 4: Geolocation (wrapped in a Promise)
// =============================================

// enableHighAccuracy: true  -> I need to know which part of a block I'm standing in
// timeout: 10000            -> walking survey, 10 s is long enough without making me wait
// maximumAge: 0             -> each reading is at a new spot, so never reuse an old position
const GEO_OPTIONS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 };

function geoErrorMessage(error) {
    if (error.code === 1) return "Location permission denied. Enter coordinates by hand or save as \"location pending\".";
    if (error.code === 2) return "Position unavailable (no GPS or network signal). Enter coordinates by hand or save as pending.";
    if (error.code === 3) return "Finding your location timed out after 10 s. Try again, or save as pending.";
    return "Could not get your location.";
}

function getPosition() {
    return new Promise(function (resolve, reject) {
        if (!("geolocation" in navigator)) {
            reject({ code: 0, message: "This browser does not support Geolocation." });
            return;
        }
        navigator.geolocation.getCurrentPosition(
            function (pos) {
                resolve({
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    accuracy: Math.round(pos.coords.accuracy)
                });
            },
            function (error) { reject(error); },
            GEO_OPTIONS
        );
    });
}

function showLocation() {
    locationText.textContent = "Lat " + currentLocation.lat.toFixed(6) + ", Lng " + currentLocation.lng.toFixed(6) +
        " (accurate to ±" + currentLocation.accuracy + " m)";
    manualBox.classList.add("hidden");
}

locateBtn.addEventListener("click", async function () {
    locationText.textContent = "Finding your location...";
    locateBtn.disabled = true;
    try {
        currentLocation = await getPosition();
        showLocation();
        saveDraft();
    } catch (error) {
        currentLocation = null;
        locationText.textContent = error.code ? geoErrorMessage(error) : error.message;
        manualBox.classList.remove("hidden");
    } finally {
        locateBtn.disabled = false;
    }
});

// optional: live tracking with watchPosition / clearWatch
trackBtn.addEventListener("click", function () {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
        trackBtn.textContent = "Start tracking";
        return;
    }
    if (!("geolocation" in navigator)) return;
    watchId = navigator.geolocation.watchPosition(
        function (pos) {
            currentLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) };
            showLocation();
            locationText.textContent += " - tracking";
        },
        function (error) {
            locationText.textContent = geoErrorMessage(error);
            manualBox.classList.remove("hidden");
        },
        GEO_OPTIONS
    );
    trackBtn.textContent = "Stop tracking";
});

// extra: fill the speed from the browser's own network estimate (Chrome only)
$("estimateBtn").addEventListener("click", function () {
    if (navigator.connection && navigator.connection.downlink) {
        speedInput.value = navigator.connection.downlink;
        formError.textContent = "";
        saveDraft();
    } else {
        formError.textContent = "This browser doesn't give a speed estimate. Type the speed from a speed-test app.";
    }
});


// =============================================
// TASK 5: IndexedDB (my own Promise wrapper)
// =============================================

// turns any IndexedDB request into a Promise
function requestToPromise(request) {
    return new Promise(function (resolve, reject) {
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
    });
}

// resolves when a transaction has fully finished
function transactionDone(tx) {
    return new Promise(function (resolve, reject) {
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error("Transaction aborted")); };
    });
}

function openDatabase() {
    return new Promise(function (resolve, reject) {
        if (!("indexedDB" in window)) {
            reject(new Error("IndexedDB is not supported in this browser."));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = function (event) {
            const database = request.result;
            const tx = request.transaction;
            const oldVersion = event.oldVersion;

            // version 1: the store + the category index (P4: R is even -> category)
            if (oldVersion < 1) {
                const store = database.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
                store.createIndex("by_category", "block", { unique: false });
            }

            // version 2 migration: add a timestamp index and a locationStatus field to old records
            if (oldVersion < 2) {
                const store = tx.objectStore(STORE);
                store.createIndex("by_timestamp", "timestamp", { unique: false });

                store.openCursor().onsuccess = function (e) {
                    const cursor = e.target.result;
                    if (!cursor) return;
                    const record = cursor.value;
                    if (!record.locationStatus) {
                        record.locationStatus = record.lat === null ? "pending" : "gps";
                        cursor.update(record);
                    }
                    cursor.continue();
                };
            }
        };

        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
        request.onblocked = function () { reject(new Error("Database upgrade is blocked by another open tab. Close it and reload.")); };
    });
}

function store(mode) {
    return db.transaction(STORE, mode).objectStore(STORE);
}

async function addEntry(entry) {
    const tx = db.transaction(STORE, "readwrite");
    const id = await requestToPromise(tx.objectStore(STORE).add(entry));
    await transactionDone(tx);
    return id;
}

async function updateEntry(entry) {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(entry);
    await transactionDone(tx);
}

async function deleteEntry(id) {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    await transactionDone(tx);
}

function getEntry(id) { return requestToPromise(store("readonly").get(id)); }
function getAllEntries() { return requestToPromise(store("readonly").getAll()); }
function countEntries() { return requestToPromise(store("readonly").count()); }

// index query 1: one block, using the category index and IDBKeyRange.only
function getByBlock(block) {
    const range = IDBKeyRange.only(block);
    return requestToPromise(store("readonly").index("by_category").getAll(range));
}

// index query 2: a date range, using the timestamp index and IDBKeyRange.bound
function getByDate(fromMs, toMs) {
    const range = IDBKeyRange.bound(fromMs, toMs);
    return requestToPromise(store("readonly").index("by_timestamp").getAll(range));
}

async function clearAll() {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    await transactionDone(tx);
}


// ---------- save button: add or update ----------
entryForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const speed = Number(speedInput.value);
    const block = blockInput.value;
    const remarks = remarksInput.value.trim();

    if (speedInput.value === "") { formError.textContent = "Enter the download speed."; return; }
    if (!(speed >= 0 && speed <= 1000)) { formError.textContent = "Speed must be between 0 and 1000 Mbps."; return; }
    if (block === "") { formError.textContent = "Choose a campus block."; return; }
    if (remarks.length > 200) { formError.textContent = "Remarks are too long (200 characters max)."; return; }

    // location: GPS, else manual, else pending (the user is never blocked)
    let lat = null, lng = null, accuracy = null, status = "pending";
    if (currentLocation) {
        lat = currentLocation.lat; lng = currentLocation.lng; accuracy = currentLocation.accuracy; status = "gps";
    } else if (manualLat.value !== "" || manualLng.value !== "") {
        const la = Number(manualLat.value), lo = Number(manualLng.value);
        if (manualLat.value === "" || manualLng.value === "" || la < -90 || la > 90 || lo < -180 || lo > 180) {
            formError.textContent = "Manual coordinates need both latitude (-90 to 90) and longitude (-180 to 180).";
            return;
        }
        lat = la; lng = lo; status = "manual";
    }
    formError.textContent = "";

    try {
        if (editingId === null) {
            await addEntry({
                timestamp: Date.now(),
                lat: lat, lng: lng, accuracy: accuracy, locationStatus: status,
                speed: speed, block: block, remarks: remarks,
                surveyor: settings.name || "Anonymous"
            });
            tab.added++;
            saveTab();
            clearDraft();
        } else {
            const old = await getEntry(editingId);
            if (!old) throw new Error("That reading no longer exists.");
            old.speed = speed; old.block = block; old.remarks = remarks;
            if (status !== "pending") {
                old.lat = lat; old.lng = lng; old.accuracy = accuracy; old.locationStatus = status;
            }
            await updateEntry(old);
            stopEditing();
        }

        entryForm.reset();
        blockInput.value = settings.defaultBlock;
        currentLocation = null;
        locationText.textContent = "Location not captured yet.";
        manualBox.classList.add("hidden");
        draftNote.textContent = "Saved. Draft cleared.";

        await refreshAll();   // IndexedDB -> worker -> canvas
    } catch (error) {
        formError.textContent = "Could not save: " + error.message;
    }
});

function startEditing(entry) {
    editingId = entry.id;
    formTitle.textContent = "Edit reading #" + entry.id;
    saveBtn.textContent = "Update reading";
    cancelEditBtn.classList.remove("hidden");
    speedInput.value = entry.speed;
    blockInput.value = entry.block;
    remarksInput.value = entry.remarks;
    currentLocation = null;
    locationText.textContent = entry.locationStatus === "pending"
        ? "This reading's location is pending. Get your location now to add it."
        : "Keeps its saved location unless you get a new one.";
    $("entryCard").scrollIntoView({ behavior: "smooth" });
}

function stopEditing() {
    editingId = null;
    formTitle.textContent = "New reading";
    saveBtn.textContent = "Save reading";
    cancelEditBtn.classList.add("hidden");
}

cancelEditBtn.addEventListener("click", function () {
    stopEditing();
    entryForm.reset();
    restoreDraft();
});

// one listener for all Edit / Delete buttons
entryList.addEventListener("click", async function (event) {
    const id = Number(event.target.dataset.id);
    if (!id) return;
    try {
        if (event.target.classList.contains("edit-btn")) {
            const entry = await getEntry(id);
            if (entry) startEditing(entry);
        }
        if (event.target.classList.contains("delete-btn")) {
            if (!confirm("Delete reading #" + id + "?")) return;
            await deleteEntry(id);
            if (editingId === id) stopEditing();
            await refreshAll();
        }
    } catch (error) {
        listSummary.textContent = "Could not change the reading: " + error.message;
    }
});


// ---------- list with filters (block index / date index) ----------
$("filterBtn").addEventListener("click", async function () {
    tab.filter = { block: filterBlock.value, from: filterFrom.value, to: filterTo.value };
    saveTab();   // the current filter is a tab-only value
    await renderList();
});

async function renderList() {
    if (!db) {
        entryList.innerHTML = "<p>Readings can't be shown: the database is not available.</p>";
        return;
    }

    const f = tab.filter;
    let rows;
    let how;

    try {
        if (f.from || f.to) {
            const fromMs = f.from ? new Date(f.from + "T00:00:00").getTime() : 0;
            const toMs = f.to ? new Date(f.to + "T23:59:59").getTime() : Date.now() + 86400000;
            if (fromMs > toMs) {
                listSummary.textContent = "The 'From' date is after the 'To' date.";
                entryList.innerHTML = "";
                return;
            }
            rows = await getByDate(fromMs, toMs);               // by_timestamp + IDBKeyRange.bound
            how = "date range (by_timestamp index)";
            if (f.block !== "all") {
                rows = rows.filter(function (r) { return r.block === f.block; });
                how += " + block";
            }
        } else if (f.block !== "all") {
            rows = await getByBlock(f.block);                   // by_category + IDBKeyRange.only
            how = "block (by_category index)";
        } else {
            rows = await getAllEntries();
            how = "all readings";
        }
    } catch (error) {
        entryList.innerHTML = "<p>Could not read readings: " + escapeHtml(error.message) + "</p>";
        return;
    }

    rows.sort(function (a, b) { return b.timestamp - a.timestamp; });
    const total = await countEntries();
    listSummary.textContent = rows.length + " matching reading(s) of " + total + " total, filtered by " + how + ". Newest 30 shown.";

    if (rows.length === 0) {
        entryList.innerHTML = "<p>No readings yet. Save one with the form, or generate test data.</p>";
        return;
    }

    let html = "";
    for (const r of rows.slice(0, 30)) {
        const weak = r.speed < settings.threshold;
        let where;
        if (r.locationStatus === "pending") where = '<span class="pending">Location pending</span>';
        else if (r.locationStatus === "manual") where = r.lat.toFixed(5) + ", " + r.lng.toFixed(5) + " (manual)";
        else where = r.lat.toFixed(5) + ", " + r.lng.toFixed(5) + " (±" + r.accuracy + " m)";

        html += '<div class="entry' + (weak ? " weak" : "") + '">' +
            "<p><b>#" + r.id + " " + escapeHtml(r.block) + ": " + r.speed + " Mbps</b>" + (weak ? " (weak)" : "") + "</p>" +
            (r.remarks ? "<p>" + escapeHtml(r.remarks) + "</p>" : "") +
            "<p>" + formatTime(r.timestamp) + " · " + escapeHtml(r.surveyor) + " · " + where + "</p>" +
            '<div class="row">' +
                '<button class="small secondary edit-btn" data-id="' + r.id + '">Edit</button>' +
                '<button class="small danger delete-btn" data-id="' + r.id + '">Delete</button>' +
            "</div></div>";
    }
    entryList.innerHTML = html;
}


// ---------- Generate Test Data (P3 = 9400 records, one transaction) ----------
$("generateBtn").addEventListener("click", async function () {
    const btn = $("generateBtn");
    btn.disabled = true;
    generateText.textContent = "Finding your location to place the test readings around it...";

    // test data goes around the user's REAL location; fall back if location fails
    let centre;
    try {
        const pos = await getPosition();
        centre = { lat: pos.lat, lng: pos.lng };
    } catch (error) {
        centre = currentLocation ? { lat: currentLocation.lat, lng: currentLocation.lng } : FALLBACK_CENTRE;
        generateText.textContent = "Location not available, using a default campus point.";
    }

    // each block has its own spot near the centre and its own typical speed
    const layout = {
        "Main Block": { dLat: 0.0004, dLng: 0.0002, speed: 22 },
        "Block 2":    { dLat: -0.0003, dLng: 0.0005, speed: 15 },
        "Block 3":    { dLat: 0.0001, dLng: -0.0006, speed: 12 },
        "Library":    { dLat: -0.0006, dLng: -0.0002, speed: 30 },
        "Canteen":    { dLat: 0.0007, dLng: -0.0004, speed: 6 },
        "Hostel":     { dLat: -0.0010, dLng: 0.0009, speed: 3.5 }
    };

    const start = performance.now();
    try {
        const tx = db.transaction(STORE, "readwrite");     // ONE transaction for all records
        const os = tx.objectStore(STORE);
        const now = Date.now();
        const thirtyDays = 30 * 24 * 60 * 60 * 1000;

        for (let i = 0; i < TEST_COUNT; i++) {
            const block = BLOCKS[i % BLOCKS.length];
            const L = layout[block];
            // spread readings within ~60 m of the block's spot
            const lat = centre.lat + L.dLat + (Math.random() - 0.5) * 0.0011;
            const lng = centre.lng + L.dLng + (Math.random() - 0.5) * 0.0011;
            let speed = L.speed * (0.4 + Math.random() * 1.2);
            if (Math.random() < 0.05) speed = speed * 0.15;      // occasional drop-out
            os.add({
                timestamp: now - thirtyDays + Math.floor((i / TEST_COUNT) * thirtyDays),
                lat: lat, lng: lng, accuracy: 15 + Math.floor(Math.random() * 30), locationStatus: "gps",
                speed: Math.round(speed * 10) / 10,
                block: block,
                remarks: "test data",
                surveyor: "Generator"
            });
        }
        await transactionDone(tx);
        const ms = performance.now() - start;
        generateText.textContent = "Added " + TEST_COUNT.toLocaleString() + " test readings in one transaction in " + Math.round(ms) + " ms.";
        await refreshAll();
    } catch (error) {
        generateText.textContent = "Could not add test data: " + error.message;
    } finally {
        btn.disabled = false;
    }
});

$("clearAllBtn").addEventListener("click", async function () {
    if (!confirm("Delete ALL readings?")) return;
    await clearAll();
    await refreshAll();
});


// =============================================
// TASK 6: Web Worker (and the main-thread comparison)
// =============================================

// settings the worker needs (it can't read Local Storage itself)
function workerSettings() {
    return { window: settings.window, threshold: settings.threshold, nearRadius: 25 };
}

// the worker reply wrapped in a Promise
function runInWorker(entries) {
    return new Promise(function (resolve, reject) {
        let worker;
        try {
            worker = new Worker("worker.js");
        } catch (error) {
            reject(new Error("Worker could not start. Run the app from http://localhost."));
            return;
        }
        currentWorker = worker;

        worker.onmessage = function (event) {
            const msg = event.data;
            if (msg.type === "progress") {
                progressBar.value = msg.percent;
                progressText.textContent = "Worker: " + msg.percent + "% of " + entries.length.toLocaleString() + " readings. The page still works.";
            } else if (msg.type === "done") {
                worker.terminate();
                currentWorker = null;
                resolve(msg.result);
            } else if (msg.type === "error") {
                worker.terminate();
                currentWorker = null;
                reject(new Error(msg.message));
            }
        };

        worker.onerror = function (event) {
            event.preventDefault();
            worker.terminate();
            currentWorker = null;
            reject(new Error("Worker crashed: " + (event.message || "worker.js could not load")));
        };

        // store the reject so Cancel can use it
        worker.cancel = function () {
            worker.terminate();
            currentWorker = null;
            reject(new Error("cancelled"));
        };

        worker.postMessage({ entries: entries, settings: workerSettings() });
    });
}

cancelBtn.addEventListener("click", function () {
    if (currentWorker) currentWorker.cancel();
});

// forceMainThread comes from the toggle when the button is pressed;
// automatic runs (after saving, settings changes...) always use the worker
async function runAnalysis(useToggle) {
    if (!db) return;

    let entries;
    try {
        entries = await getAllEntries();
    } catch (error) {
        progressText.textContent = "Could not read readings: " + error.message;
        return;
    }

    if (entries.length === 0) {
        lastResult = null;
        progressBar.value = 0;
        progressText.textContent = "No readings to analyse yet.";
        analysisSummary.innerHTML = "";
        alertBox.classList.add("hidden");
        drawChart();
        return;
    }

    const onMain = useToggle && mainThreadToggle.checked;
    analyseBtn.disabled = true;
    cancelBtn.disabled = onMain;
    progressBar.value = 0;

    try {
        let result;
        const start = performance.now();

        if (onMain) {
            progressText.textContent = "Running on the main thread... the page is frozen until it finishes.";
            await new Promise(function (r) { setTimeout(r, 50); });   // let that text appear first
            result = analyseReadings(entries, workerSettings(), function (p) { progressBar.value = p; });
            const ms = performance.now() - start;
            $("mainCount").textContent = entries.length.toLocaleString();
            $("mainTime").textContent = Math.round(ms) + " ms (page frozen)";
            progressText.textContent = "Main thread finished in " + Math.round(ms) + " ms. Buttons and scrolling did not respond during that time.";
        } else {
            result = await runInWorker(entries);
            const ms = performance.now() - start;
            $("workerCount").textContent = entries.length.toLocaleString();
            $("workerTime").textContent = Math.round(ms) + " ms (page usable)";
            progressText.textContent = "Worker finished in " + Math.round(ms) + " ms. The page stayed usable.";
        }

        lastResult = result;
        showSummary(result);
        drawChart();   // worker result -> canvas
    } catch (error) {
        if (error.message === "cancelled") {
            progressText.textContent = "Analysis cancelled. The worker was terminated.";
        } else {
            progressText.textContent = "Analysis failed: " + error.message;
        }
    } finally {
        analyseBtn.disabled = false;
        cancelBtn.disabled = true;
    }
}

analyseBtn.addEventListener("click", function () { runAnalysis(true); });

let clicks = 0;
$("clickTestBtn").addEventListener("click", function () {
    clicks++;
    $("clickCount").textContent = clicks;
});

function showSummary(result) {
    const r = result.lastRolling;
    let html = "<p>Latest " + result.window + " readings (all blocks): average <b>" + r.avg.toFixed(1) +
        " Mbps</b>, min " + r.min.toFixed(1) + ", max " + r.max.toFixed(1) + ".</p>";
    html += "<p>Dead spots (25 m neighbourhood below " + result.threshold + " Mbps): <b>" + result.deadSpots.toLocaleString() + "</b>";
    if (result.worstSpot) {
        html += ". Worst near " + escapeHtml(result.worstSpot.block) + " at " + result.worstSpot.lat.toFixed(5) + ", " +
            result.worstSpot.lng.toFixed(5) + " (" + result.worstSpot.avg.toFixed(1) + " Mbps across " + result.worstSpot.neighbours + " readings)";
    }
    html += ".</p>";
    analysisSummary.innerHTML = html;

    // domain alert from the worker result
    if (result.weakBlocks.length > 0) {
        alertBox.textContent = "Weak Wi-Fi alert: the last " + result.window + " readings in " + result.weakBlocks.join(", ") +
            " average below " + result.threshold + " Mbps. Report these blocks to the lab admin.";
        alertBox.classList.remove("hidden");
    } else {
        alertBox.classList.add("hidden");
    }
}


// =============================================
// TASK 7: Canvas bar chart (P2: R mod 4 = 0 -> bar chart by category)
// =============================================

function paletteColours() {
    if (settings.palette === "contrast") {
        return { normal: "#111827", weak: "#f97316", axis: "#000000", text: "#000000", line: "#dc2626" };
    }
    return { normal: "#0f766e", weak: "#dc2626", axis: "#475569", text: "#1e293b", line: "#b45309" };
}

function drawChart() {
    // sharp on phones: draw at devicePixelRatio size, display at CSS size
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // white background (so the exported PNG isn't transparent)
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cssW, cssH);

    barRects = [];
    const c = paletteColours();

    if (!lastResult || lastResult.blocks.length === 0) {
        ctx.fillStyle = "#64748b";
        ctx.font = "14px Arial";
        ctx.textAlign = "center";
        ctx.fillText("No analysis yet. Save readings or generate test data.", cssW / 2, cssH / 2);
        return;
    }

    const blocks = lastResult.blocks;
    const useAvg = settings.metric === "avg";
    const values = blocks.map(function (b) { return useAvg ? b.avg : b.count; });

    const left = 44, right = 12, top = 34, bottom = 46;
    const plotW = cssW - left - right;
    const plotH = cssH - top - bottom;

    let maxVal = Math.max.apply(null, values);
    if (useAvg) maxVal = Math.max(maxVal, settings.threshold);
    maxVal = Math.ceil(maxVal / 5) * 5 || 5;

    // axes and grid lines
    ctx.strokeStyle = "#e2e8f0";
    ctx.fillStyle = c.text;
    ctx.font = "11px Arial";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 5; i++) {
        const v = (maxVal / 5) * i;
        const y = top + plotH - (v / maxVal) * plotH;
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(left + plotW, y);
        ctx.stroke();
        ctx.fillText(useAvg ? v.toFixed(0) : Math.round(v), left - 6, y);
    }
    ctx.strokeStyle = c.axis;
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left, top + plotH);
    ctx.lineTo(left + plotW, top + plotH);
    ctx.stroke();

    // y-axis title
    ctx.save();
    ctx.translate(12, top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = "center";
    ctx.fillText(useAvg ? "Avg speed (Mbps)" : "Readings", 0, 0);
    ctx.restore();

    // bars
    const slot = plotW / blocks.length;
    const barW = Math.min(60, slot * 0.6);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    blocks.forEach(function (b, i) {
        const v = values[i];
        const h = (v / maxVal) * plotH;
        const x = left + slot * i + (slot - barW) / 2;
        const y = top + plotH - h;

        ctx.fillStyle = b.isWeak ? c.weak : c.normal;   // P1 result highlighted
        ctx.fillRect(x, y, barW, h);

        ctx.fillStyle = c.text;
        ctx.font = "11px Arial";
        ctx.fillText(useAvg ? v.toFixed(1) : v, x + barW / 2, y - 4);
        ctx.fillText(b.name, x + barW / 2, top + plotH + 16);

        barRects.push({ x: x, y: y, w: barW, h: h, block: b });
    });

    // threshold line (only makes sense for speed)
    if (useAvg) {
        const ty = top + plotH - (settings.threshold / maxVal) * plotH;
        ctx.strokeStyle = c.line;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(left, ty);
        ctx.lineTo(left + plotW, ty);
        ctx.stroke();
        ctx.setLineDash([]);
        // label with a white box behind it so it stays readable over the bars
        const label = "weak below " + settings.threshold + " Mbps";
        const labelW = ctx.measureText(label).width + 8;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(left + plotW - labelW, ty - 16, labelW, 14);
        ctx.fillStyle = c.line;
        ctx.textAlign = "right";
        ctx.fillText(label, left + plotW - 4, ty - 5);
    }

    // legend
    ctx.textAlign = "left";
    ctx.font = "12px Arial";
    ctx.fillStyle = c.normal;
    ctx.fillRect(left, 10, 12, 12);
    ctx.fillStyle = c.text;
    ctx.fillText("OK", left + 16, 20);
    ctx.fillStyle = c.weak;
    ctx.fillRect(left + 50, 10, 12, 12);
    ctx.fillStyle = c.text;
    ctx.fillText("Weak: last " + lastResult.window + " readings avg < " + settings.threshold + " Mbps", left + 66, 20);
}

// hit-testing: which bar is under this point?
function barAt(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    for (const bar of barRects) {
        if (x >= bar.x && x <= bar.x + bar.w && y >= bar.y && y <= bar.y + bar.h) {
            return { bar: bar, x: x, y: y };
        }
    }
    return null;
}

canvas.addEventListener("mousemove", function (event) {
    const hit = barAt(event);
    if (!hit) {
        tooltip.classList.add("hidden");
        canvas.style.cursor = "default";
        return;
    }
    const b = hit.bar.block;
    tooltip.textContent = b.name + ": " + b.count + " readings, avg " + b.avg.toFixed(1) +
        " Mbps, last " + lastResult.window + " avg " + b.rollingAvg.toFixed(1) + " (min " + b.rollingMin + ", max " + b.rollingMax + ")";
    tooltip.style.left = Math.min(hit.x + 10, canvas.clientWidth - 220) + "px";
    tooltip.style.top = (hit.y - 30) + "px";
    tooltip.classList.remove("hidden");
    canvas.style.cursor = "pointer";
});

canvas.addEventListener("mouseleave", function () {
    tooltip.classList.add("hidden");
});

// click a bar: list that block's readings using the by_category index
canvas.addEventListener("click", async function (event) {
    const hit = barAt(event);
    if (!hit) return;
    const name = hit.bar.block.name;
    const rows = await getByBlock(name);
    rows.sort(function (a, b) { return b.timestamp - a.timestamp; });
    let html = "<p><b>" + escapeHtml(name) + "</b>: " + rows.length + " readings (by_category index). Latest 5:</p><ul>";
    for (const r of rows.slice(0, 5)) {
        html += "<li>" + formatTime(r.timestamp) + ": " + r.speed + " Mbps" + (r.speed < settings.threshold ? " (weak)" : "") + "</li>";
    }
    barDetails.innerHTML = html + "</ul>";
});

// export the chart as a PNG file
$("exportBtn").addEventListener("click", function () {
    canvas.toBlob(function (blob) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "deptpulse-chart.png";
        link.click();
        URL.revokeObjectURL(link.href);
    }, "image/png");
});

// redraw when the screen size changes
window.addEventListener("resize", drawChart);


// =============================================
// refresh everything after data changes: list + worker + chart
// =============================================

async function refreshAll() {
    await renderList();
    await runAnalysis(false);
    showStorageUsage();
}

async function showStorageUsage() {
    if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        $("storageText").textContent = "Browser storage used: " + (est.usage / 1024 / 1024).toFixed(1) + " MB of about " +
            Math.round(est.quota / 1024 / 1024) + " MB available.";
    }
}


// =============================================
// START: load everything that was saved before
// =============================================

async function start() {
    updateBadge();
    registerServiceWorker();
    loadSettings();     // Local Storage
    loadTab();          // Session Storage (visits, filter)
    restoreDraft();     // Session Storage (draft)
    drawChart();

    try {
        db = await openDatabase();   // IndexedDB
    } catch (error) {
        entryList.innerHTML = "<p>" + escapeHtml(error.message) + "</p>";
        return;
    }
    await refreshAll();
}

start();
