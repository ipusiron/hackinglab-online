"use strict";

// Cloudflare Web Analytics (no cookies or browser storage; query strings are not logged).
// The hand-written pages (index.html, discover.html, compare.html) and the generated pages (list.html, updates.html)
// use the same tag, and test/analytics.test.js keeps them in sync.
const BEACON_ORIGIN = "https://static.cloudflareinsights.com";
const REPORT_ORIGIN = "https://cloudflareinsights.com";
const TOKEN = "bcabd0c28fc54bf09726ad356da60f3e";
const TAG = `<script type="module" src="${BEACON_ORIGIN}/beacon.min.js" data-cf-beacon='{"token": "${TOKEN}"}'></script>`;
const PAGES = Object.freeze(["index.html", "discover.html", "compare.html", "list.html", "updates.html"]);

module.exports = { BEACON_ORIGIN, REPORT_ORIGIN, TOKEN, TAG, PAGES };
