// =============================================
// analysis.js - the P1 analysis
// Loaded by worker.js (background thread) AND by index.html
// (for the "Run on main thread" comparison). Same code, two places.
//
// P1: R = 244, 244 mod 3 = 1  ->  rolling statistics
//     W = 3 + (244 mod 5) = 3 + 4 = 7 readings
// =============================================

// distance between two points in metres (haversine formula)
function haversine(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = function (d) { return d * Math.PI / 180; };
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// entries   = all readings from IndexedDB
// settings  = { window, threshold, nearRadius } from Local Storage (sent in the message)
// onProgress(percent) is called about every 10%
function analyseReadings(entries, settings, onProgress) {
    const W = settings.window;
    const threshold = settings.threshold;
    const nearRadius = settings.nearRadius || 25;

    // ---------- step 1: sort by time (rolling stats need time order) ----------
    const sorted = entries.slice().sort(function (a, b) { return a.timestamp - b.timestamp; });

    // ---------- step 2: rolling statistics over the last W readings ----------
    // overall (all blocks together) and per block
    let lastRolling = null;
    const perBlock = {};   // block name -> list of speeds in time order

    for (let i = 0; i < sorted.length; i++) {
        const start = Math.max(0, i - W + 1);
        let sum = 0;
        let min = Infinity;
        let max = -Infinity;
        for (let j = start; j <= i; j++) {
            const s = sorted[j].speed;
            sum += s;
            if (s < min) min = s;
            if (s > max) max = s;
        }
        lastRolling = { avg: sum / (i - start + 1), min: min, max: max };

        const b = sorted[i].block;
        if (!perBlock[b]) perBlock[b] = [];
        perBlock[b].push(sorted[i].speed);
    }
    if (onProgress) onProgress(10);

    // per-block summary, including the rolling stats of its latest W readings
    const blocks = [];
    for (const name in perBlock) {
        const speeds = perBlock[name];
        let total = 0;
        let weak = 0;
        for (const s of speeds) {
            total += s;
            if (s < threshold) weak++;
        }
        const lastW = speeds.slice(-W);
        let lastSum = 0;
        for (const s of lastW) lastSum += s;
        const rollingAvg = lastSum / lastW.length;

        blocks.push({
            name: name,
            count: speeds.length,
            avg: total / speeds.length,
            weakCount: weak,
            rollingAvg: rollingAvg,
            rollingMin: Math.min.apply(null, lastW),
            rollingMax: Math.max.apply(null, lastW),
            isWeak: rollingAvg < threshold      // P1 result that the chart highlights
        });
    }
    blocks.sort(function (a, b) { return a.name.localeCompare(b.name); });

    // ---------- step 3 (extra): dead spots ----------
    // for every reading with a location, average the speeds of readings within nearRadius metres.
    // If that neighbourhood average is below the threshold, the spot is a dead spot.
    // This compares every reading with every other one, so it is the heavy part.
    const located = sorted.filter(function (e) { return e.lat !== null && e.lng !== null; });
    let deadSpots = 0;
    let worstSpot = null;
    const step = Math.max(1, Math.floor(located.length / 9));

    // a quick "box" check in degrees before the exact haversine, to skip far-away points
    const latBox = nearRadius / 111000;

    for (let i = 0; i < located.length; i++) {
        const a = located[i];
        const lngBox = latBox / Math.cos(a.lat * Math.PI / 180);
        let sum = 0;
        let n = 0;
        for (let j = 0; j < located.length; j++) {
            const b = located[j];
            if (Math.abs(b.lat - a.lat) > latBox || Math.abs(b.lng - a.lng) > lngBox) continue;
            if (haversine(a.lat, a.lng, b.lat, b.lng) <= nearRadius) {
                sum += b.speed;
                n++;
            }
        }
        if (n >= 3) {
            const avg = sum / n;
            if (avg < threshold) deadSpots++;
            if (worstSpot === null || avg < worstSpot.avg) {
                worstSpot = { lat: a.lat, lng: a.lng, block: a.block, avg: avg, neighbours: n };
            }
        }
        if (onProgress && i % step === 0) {
            onProgress(10 + Math.round((i / located.length) * 90));
        }
    }
    if (onProgress) onProgress(100);

    return {
        count: entries.length,
        window: W,
        threshold: threshold,
        lastRolling: lastRolling,
        blocks: blocks,
        weakBlocks: blocks.filter(function (b) { return b.isWeak; }).map(function (b) { return b.name; }),
        deadSpots: deadSpots,
        worstSpot: worstSpot
    };
}
