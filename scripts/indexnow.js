"use strict";

// Tell IndexNow (Bing and other participating engines) that the public pages changed.
// Runs once after a Pages deployment. A failed notice must not fail the deployment,
// and it is not retried: the sitemap still reaches the engines on their next crawl.
const { buildIndexNow } = require("./discovery_files.js");

async function main() {
  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(buildIndexNow()),
    signal: AbortSignal.timeout(30000)
  });
  console.log(`IndexNow: HTTP ${res.status}`);
  if (res.status !== 200 && res.status !== 202) process.exitCode = 1;
}

main().catch(err => {
  console.log(`IndexNow: ${err.message}`);
  process.exitCode = 1;
});
