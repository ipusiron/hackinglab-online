"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const AN = require("../scripts/analytics.js");

const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const cspOf = html => (html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/) || [])[1];

test("AN1: the shared beacon tag appears once in the head of each measured page", () => {
  assert.match(AN.TOKEN, /^[0-9a-f]{32}$/);
  for (const name of AN.PAGES) {
    const html = read(name);
    assert.equal(html.split(AN.TAG).length - 1, 1, name);
    assert.ok(html.indexOf(AN.TAG) < html.indexOf("</head>"), `${name}: beacon outside head`);
    assert.equal((html.match(/cloudflareinsights/g) || []).length, 3, `${name}: beacon and CSP only`);
  }
  for (const name of ["print.html", "404.html"]) assert.doesNotMatch(read(name), /cloudflareinsights/, name);
});

test("AN2: CSP allows only the beacon and its report endpoint as external origins", () => {
  for (const name of AN.PAGES) {
    const csp = cspOf(read(name));
    assert.ok(csp, name);
    const directives = Object.fromEntries(csp.split(";").map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    assert.deepEqual(directives["default-src"], ["'none'"], name);
    assert.ok(directives["script-src"].includes(AN.BEACON_ORIGIN), `${name}: script-src`);
    assert.ok(directives["connect-src"].includes(AN.REPORT_ORIGIN), `${name}: connect-src`);
    const external = csp.match(/https:\/\/[^\s;]+/g) || [];
    assert.deepEqual([...new Set(external)].sort(), [AN.REPORT_ORIGIN, AN.BEACON_ORIGIN].sort(), name);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/, name);
  }
});

test("AN3: no other external script is loaded on the measured pages", () => {
  for (const name of AN.PAGES) {
    for (const [, src] of read(name).matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)) {
      assert.ok(src.startsWith("./") || src === AN.BEACON_ORIGIN + "/beacon.min.js", `${name}: ${src}`);
    }
  }
});

test("AN4: the help explains the analytics in both languages", () => {
  const p = read("index.html").match(/<p id="help-analytics">([\s\S]*?)<\/p>/);
  assert.ok(p);
  assert.match(p[1], /Cloudflare Web Analytics/);
  assert.match(p[1], /Cookie/); assert.match(p[1], /cookies/);
  assert.match(p[1], /class="label-ja"/); assert.match(p[1], /class="label-en"/);
});
