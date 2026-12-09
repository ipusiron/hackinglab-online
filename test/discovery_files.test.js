"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SITE, PAGES, INDEXNOW_KEY, buildIndexNow, buildRobots, buildSitemap, buildLlms, plain } = require("../scripts/discovery_files.js");

const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const toolsData = JSON.parse(read("data/tools.json"));
const booksData = JSON.parse(read("data/books.json"));

test("DF1: generated discovery files match the committed copies", () => {
  assert.equal(read("robots.txt"), buildRobots());
  assert.equal(read("sitemap.xml"), buildSitemap());
  assert.equal(read("llms.txt"), buildLlms(toolsData, booksData));
});

test("DF2: robots.txt allows crawling and points to the sitemap", () => {
  const lines = buildRobots().split("\n");
  assert.ok(lines.includes("User-agent: *"));
  assert.ok(lines.includes("Allow: /"));
  assert.ok(!lines.some(line => line.startsWith("Disallow:")));
  assert.ok(lines.includes(`Sitemap: ${SITE}/sitemap.xml`));
});

test("DF3: sitemap lists only existing public pages", () => {
  const locs = [...buildSitemap().matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.deepEqual(locs, PAGES.map(p => SITE + p));
  for (const p of PAGES) assert.ok(fs.existsSync(path.join(root, p === "/" ? "index.html" : p.slice(1))), p);
});

test("DF4: llms.txt lists every public tool once in Day order and every book", () => {
  const llms = buildLlms(toolsData, booksData);
  const days = [...llms.matchAll(/^- \[Day(\d{3}) /gm)].map(m => m[1]);
  const expected = toolsData.tools.filter(t => t.hub !== false).map(t => t.id.slice(3)).sort();
  assert.deepEqual(days, expected);
  for (const book of booksData.books) assert.ok(llms.includes(`(${book.url})`) && llms.includes(`#sl-book-${book.slug}`), book.slug);
  const allowed = new Set(["hackinglab.online", "ipusiron.github.io", "github.com", "akademeia.info", "colab.research.google.com"]);
  for (const [, url] of llms.matchAll(/\]\((https:[^)]+)\)/g)) assert.ok(allowed.has(new URL(url).hostname), url);
});

test("DF5: catalog text cannot break Markdown lines or links", () => {
  assert.equal(plain("a\n[b](c)<d>\u0007e"), "a bcd e");
  const llms = buildLlms({ tools: [{ id: "day999", title: "X](https://evil.example)", subtitle_ja: "1行目\n2行目", demo_url: "https://ipusiron.github.io/x/", hub: true }] }, { books: [] });
  assert.ok(llms.split("\n").includes("- [Day999 Xhttps://evil.example](https://ipusiron.github.io/x/): 1行目 2行目"));
});

test("DF6: deployment and catalog refresh include the discovery files", () => {
  const deploy = read(".github/workflows/deploy-pages.yml").split(/\r?\n/);
  const copy = deploy.find(line => line.trim().startsWith("cp ") && line.includes("_site/") && line.includes("index.html"));
  for (const name of ["robots.txt", "sitemap.xml", "llms.txt"]) assert.ok(copy && copy.trim().split(/\s+/).includes(name), name);
  const update = read(".github/workflows/update-tools.yml");
  for (const line of update.split(/\r?\n/).filter(line => /git (diff|add)/.test(line))) assert.ok(line.includes("llms.txt"), line);
});

test("DF7: IndexNow key file proves ownership and the notice lists the sitemap pages", () => {
  assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
  assert.equal(read(`${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);
  const body = buildIndexNow();
  assert.equal(body.host, "hackinglab.online");
  assert.equal(body.keyLocation, `${SITE}/${INDEXNOW_KEY}.txt`);
  assert.deepEqual(body.urlList, PAGES.map(p => SITE + p));
  const deploy = read(".github/workflows/deploy-pages.yml");
  const copy = deploy.split(/\r?\n/).find(line => line.trim().startsWith("cp ") && line.includes("_site/") && line.includes("index.html"));
  assert.ok(copy.trim().split(/\s+/).includes(`${INDEXNOW_KEY}.txt`));
  assert.match(deploy, /\n  indexnow:\n    needs: deploy\n/);
  assert.match(deploy, /\n    continue-on-error: true\n/);
});
