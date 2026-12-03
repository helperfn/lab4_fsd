// =============================================
// worker.js - runs the P1 analysis on a background thread.
// It cannot use the DOM, window or Local Storage,
// so the page sends the readings AND the settings in the message.
// =============================================

importScripts("analysis.js");

self.onmessage = function (event) {
    const entries = event.data.entries;
    const settings = event.data.settings;

    try {
        const result = analyseReadings(entries, settings, function (percent) {
            self.postMessage({ type: "progress", percent: percent });
        });
        self.postMessage({ type: "done", result: result });
    } catch (error) {
        self.postMessage({ type: "error", message: error.message });
    }
};
