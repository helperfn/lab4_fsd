// =============================================
// service-worker.js - makes the app open with no internet
// P5: cache name deptpulse-244-v1 (bump to -v2 when files change)
// =============================================

const CACHE_NAME = "deptpulse-244-v2";

// every file the page needs, including worker.js, analysis.js and the icons
const APP_FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./analysis.js",
    "./worker.js",
    "./manifest.json",
    "./icons/icon-192.png",
    "./icons/icon-512.png"
];

// install: save the app shell in the cache
self.addEventListener("install", function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(APP_FILES);
        })
    );
    self.skipWaiting();   // use the new service worker straight away
});

// activate: delete any cache that is not the current one (e.g. the old -v1)
self.addEventListener("activate", function (event) {
    event.waitUntil(
        caches.keys().then(function (names) {
            return Promise.all(
                names.filter(function (name) { return name !== CACHE_NAME; })
                     .map(function (name) { return caches.delete(name); })
            );
        }).then(function () {
            return self.clients.claim();   // control open pages without a reload
        })
    );
});

// fetch: answer from the cache first, otherwise go to the network
self.addEventListener("fetch", function (event) {
    if (event.request.method !== "GET") return;

    event.respondWith(
        caches.match(event.request, { ignoreSearch: true }).then(function (cached) {
            return cached || fetch(event.request);
        })
    );
});
