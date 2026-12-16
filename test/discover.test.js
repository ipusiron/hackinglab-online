"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const AN = require("../scripts/analytics.js");
const ROOT = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
const decode = value => value.replaceAll("&amp;", "&");

test("DC1: discovery assets, downloads and local links exist in the public deployment", () => {
  const origin = "https://hackinglab.online/";
  const deploy = read(".github/workflows/deploy-pages.yml");
  const publicFiles = new Set(["index.html", "list.html", "discover.html", "compare.html", "updates.html", "print.html", "404.html", "robots.txt", "sitemap.xml", "llms.txt", "CNAME"]);
  const publicDirs = new Set(["css", "js", "data", "favicon", "assets"]);
  const publicIds = new Set(JSON.parse(read("data/tools.json")).tools.filter(tool => tool.hub !== false).map(tool => tool.id));
  for (const page of ["discover.html", "compare.html"]) {
    const html = read(page);
    for (const [, value] of html.matchAll(/\b(?:href|src|poster)="([^"]+)"/g)) {
      const url = new URL(decode(value), origin + page);
      if (url.origin !== new URL(origin).origin) continue;
      const file = decodeURIComponent(url.pathname).replace(/^\//, "") || "index.html";
      assert.ok(publicFiles.has(file) || publicDirs.has(file.split("/")[0]), `Not in deployment: ${file}`);
      assert.ok(fs.existsSync(path.join(ROOT, file)), `Missing local resource: ${file}`);
      if (file === page && url.hash) assert.ok(html.includes(`id="${url.hash.slice(1)}"`), `Missing section: ${url.hash}`);
      if (file === "index.html" && url.searchParams.has("tools")) {
        const ids = url.searchParams.get("tools").split(",");
        for (const id of ids) assert.ok(publicIds.has(id), `Unknown collection tool: ${id}`);
        if (url.hash) assert.ok(ids.includes(url.hash.slice(1)), `Focused tool is outside its collection: ${url.hash}`);
      }
    }
  }
  assert.match(deploy, /cp index\.html list\.html discover\.html compare\.html updates\.html print\.html 404\.html robots\.txt sitemap\.xml llms\.txt [0-9a-f]{32}\.txt CNAME _site\//);
  assert.match(deploy, /cp -R css js data favicon assets _site\//);
  assert.match(deploy, /find index\.html list\.html discover\.html compare\.html updates\.html print\.html 404\.html robots\.txt sitemap\.xml llms\.txt [0-9a-f]{32}\.txt CNAME css js data favicon assets -type l/);
});

test("DC2: public social previews are real 1200 by 630 PNG files", () => {
  for (const file of ["index.html", "discover.html", "compare.html"]) {
    const html = read(file);
    const raw = html.match(/<meta property="og:image" content="([^"]+)"/);
    assert.ok(raw, file);
    const url = new URL(raw[1]);
    assert.equal(url.origin, "https://hackinglab.online");
    assert.ok(url.pathname.startsWith("/assets/social/"));
    const png = fs.readFileSync(path.join(ROOT, url.pathname));
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    assert.ok(png.length < 1500000, "Keep social images reasonably small");
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
  }
});

test("DC3: discovery remains a local, readable page with opt-in media", () => {
  const html = read("discover.html").replace(AN.TAG, "");
  assert.match(html, /default-src 'none'/);
  assert.match(html, /media-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline|\son\w+\s*=|\sstyle\s*=/i);
  assert.doesNotMatch(html, /<iframe\b|<video[^>]*\bautoplay\b/i);
  for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(attrs, /src="\.\/js\//);
    assert.equal(body.trim(), "");
  }
  const video = html.match(/<video\b[^>]*>/);
  assert.ok(video);
  assert.match(video[0], /\bcontrols\b/);
  assert.match(video[0], /preload="none"/);
  const tools = JSON.parse(read("data/tools.json")).tools;
  for (const id of ["day023", "day075", "day128"]) {
    const tool = tools.find(item => item.id === id);
    assert.ok(tool && tool.hub !== false);
    assert.ok(html.includes(tool.demo_url), `No direct demo for ${id}`);
    assert.ok(html.includes(tool.title), `No readable title for ${id}`);
  }
});

test("DC4: self-checks are optional bilingual disclosures with onward progress links available without scripts", () => {
  const html = read("discover.html");
  const experiments = [...html.matchAll(/<article\b[^>]*aria-labelledby="(day\d{3})"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.deepEqual(experiments.map(([, id]) => id), ["day023", "day075", "day128"]);
  for (const [, id, article] of experiments) {
    const checks = [...article.matchAll(/<details\b([^>]*class="experiment-check"[^>]*)>([\s\S]*?)<\/details>/g)];
    assert.equal(checks.length, 1, `Keep one optional self-check for ${id}`);
    const [, attrs, content] = checks[0];
    assert.match(attrs, new RegExp(`id="check-${id}"`));
    assert.doesNotMatch(attrs, /\bopen(?:\s|=|$)/);
    const summary = content.match(/^\s*<summary>([\s\S]*?)<\/summary>/);
    assert.ok(summary, `Native summary missing for ${id}`);
    const explanation = content.slice(summary[0].length);
    for (const lang of ["ja", "en"]) {
      const text = new RegExp(`<span class="label-${lang}" lang="${lang}">([\\s\\S]*?)<\\/span>`);
      for (const part of [summary[1], explanation]) {
        const match = part.match(text);
        assert.ok(match && match[1].replace(/<[^>]*>/g, "").trim(), `Static ${lang} content missing for ${id}`);
      }
    }
    assert.doesNotMatch(content, /<(?:input|textarea|button)\b/i, "Reading a self-check requires no answer submission");
    const followup = article.slice(article.indexOf(checks[0][0]) + checks[0][0].length);
    assert.match(followup, new RegExp(`id="record-${id}"[^>]*href="\\./index\\.html\\?tools=${id}#${id}"`));
  }
});

test("DC5: comparison uses two public demos, local sample images and native controls", () => {
  const html = read("compare.html").replace(AN.TAG, "");
  const origin = "https://hackinglab.online/compare.html";
  assert.ok(read("discover.html").includes('data-hub-link href="./compare.html"'));
  assert.ok(AN.PAGES.includes("compare.html"));
  assert.ok(read("sitemap.xml").includes("<loc>" + origin + "</loc>"));
  assert.ok(read("llms.txt").includes("(" + origin + ")"));
  assert.ok(html.includes('rel="canonical" href="' + origin + '"'));
  assert.doesNotMatch(html, /unsafe-inline|\son\w+\s*=|\sstyle\s*=|<form\b|<iframe\b/i);
  const catalog = JSON.parse(read("data/tools.json")).tools;
  const articles = [...html.matchAll(/<article class="sample" aria-labelledby="(day\d+)">([\s\S]*?)<\/article>/g)];
  assert.deepEqual(articles.map(m => m[1]), ["day102", "day116"]);
  for (const [, id, article] of articles) {
    const tool = catalog.find(tool => tool.id === id && tool.hub !== false);
    assert.ok(tool && article.includes(tool.title));
    assert.ok(article.includes('data-demo-link href="' + tool.demo_url + '" target="_blank" rel="noopener"'));
    assert.ok(article.includes('<details class="experiment-check" id="check-' + id + '">'));
    const options = [...article.matchAll(/<input type="radio" name="(\w+)" id="([\w-]+)"( checked)?>/g)];
    const ids = id === "day102" ? ["qr-original", "qr-line", "qr-wide"] : ["nw7-original", "nw7-top", "nw7-gap"];
    assert.deepEqual(options.map(option => option[2]), ids);
    assert.equal(options.find(option => option[3])?.[2], ids[1]);
    assert.equal(options.filter(option => option[3]).length, 1);
    assert.equal(new Set(options.map(option => option[1])).size, 1);
    for (const [, , name] of options) {
      assert.ok(article.includes('<label for="' + name + '">'));
      const src = "./assets/discover/" + name + ".png";
      const png = fs.readFileSync(path.join(ROOT, src));
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.ok(article.includes(`src="${src}" width="${png.readUInt32BE(16)}" height="${png.readUInt32BE(20)}"`));
      assert.ok(read("css/compare.css").includes("#" + name + ":checked ~ .sample-screen"));
    }
    for (const lang of ["ja", "en"]) assert.ok(article.includes('data-alt-' + lang + '="'));
  }
  assert.ok(html.includes('href="./index.html?tools=day102,day116"'));
});

test("DC6: QR samples pair the short and thick strokes with a bilingual result disclosure", () => {
  const html = read("compare.html");
  const card = html.match(/<article class="sample" aria-labelledby="day102">([\s\S]*?)<\/article>/)[1];
  const [exercise, results] = card.split('<details class="experiment-check" id="check-day102">');
  assert.ok(results);
  assert.doesNotMatch(exercise, /FAIL|読み取り不可|cannot decode/);
  for (const text of ["20px", "20 px", "60px", "60 px", "ダメージをリセット", "Reset Damage"]) {
    assert.ok(exercise.includes(text), text);
  }
  for (const text of ["元のURL", "original URL", "FAIL（読み取り不可）", "FAIL (cannot decode)", "誤り訂正", "error correction"]) {
    assert.ok(results.includes(text), text);
  }
  const samples = [...exercise.matchAll(/<img [^>]*src="\.\/assets\/discover\/(qr-[a-z]+\.png)"[^>]*>/g)];
  assert.equal(samples.length, 3);
  for (const [img] of samples) {
    assert.match(img, /data-alt-ja="[^"]+"/);
    assert.match(img, /data-alt-en="[^"]+"/);
  }
  const images = samples.map(([, file]) => fs.readFileSync(path.join(ROOT, "assets/discover", file)).toString("base64"));
  assert.equal(new Set(images).size, 3);
});
