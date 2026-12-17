// test/lang.test.js
// 依存なし（node:test / node:assert/strict / node:fs / node:vm のみ）。
// js/lang.js（描く前に表示の言語と「はじめ方」の開閉を決める）の検査。LG1・LG2 は純関数、LG3 はブラウザーで読んだときと
// 同じように作ったページの入れ物の中で動かし、<html lang> を書くこと（保存できない環境でも止まらないこと）を確かめる。
// LG4 は「はじめ方」の開閉の決め方と、<html data-start> を書くこと。LG9 は英語版の案内（<html data-lang-suggest>）。

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const L = require("../js/lang.js");
const SRC = fs.readFileSync(path.join(__dirname, "..", "js", "lang.js"), "utf8");

test("LG8: pre-paint details are reserved only for requested detail filters", () => {
  for (const search of ["", "?lang=en", "?utm_source=example", "?book=ALL", "?q=test", "?tab=dashboard",
    "?book=genai-crypto&q=test", "?cat=%20", "?tools=", "?book=genai-crypto&tools=day023", "?tools=3&cat=test"]) {
    assert.equal(L.collapseFilters(search), true, search);
  }
  for (const search of ["?cat=classic-crypto", "?field=web", "?maxDifficulty=2", "?book=genai-crypto&cat=web"]) {
    assert.equal(L.collapseFilters(search), false, search);
  }
  const marker = search => runInPage(search, () => null).document.documentElement.getAttribute("data-filter-start");
  assert.equal(marker("?lang=en"), "closed");
  assert.equal(marker("?q=test"), "closed");
  assert.equal(marker("?field=web"), null);
});

test("LG1: 決める順は ?lang=（ja か en）→ 保存した言語 → 日本語。表示の言語にブラウザーの言語は使わない", () => {
  assert.equal(L.resolveLang("?lang=en", null), "en");
  assert.equal(L.resolveLang("?lang=ja", "en"), "ja");
  assert.equal(L.resolveLang("?lang=en", "ja"), "en");
  assert.equal(L.resolveLang("", "en"), "en");
  assert.equal(L.resolveLang("", "ja"), "ja");
  assert.equal(L.resolveLang("", null), "ja");
  assert.equal(L.resolveLang(undefined, undefined), "ja");
  // ほかのパラメーターと一緒でも読む
  assert.equal(L.resolveLang("?book=genai-crypto&lang=en", null), "en");
  // 引数はこの2つだけ（navigator.language などを受け取らない）
  assert.equal(L.resolveLang.length, 2);
  assert.doesNotMatch(L.resolveLang.toString(), /navigator|browser/);
  // ブラウザーの言語を読むのは英語版の案内（LG9）だけ。<html lang> を書く行には navigator を使わない
  assert.doesNotMatch(SRC.split("\n").filter(l => /documentElement\.lang\s*=/.test(l)).join("\n"), /navigator/);
  for (const lang of ["en-US", "fr", "ja"]) assert.equal(runInPage("", () => null, { language: lang, languages: [lang] }).document.documentElement.lang, "ja");
});

test("LG1: 大文字・前後の空白は直し、ja と en 以外の値は無視する", () => {
  assert.equal(L.resolveLang("?lang=EN", null), "en");
  assert.equal(L.resolveLang("?lang=%20Ja%20", "en"), "ja");
  assert.equal(L.resolveLang("?lang=fr", "en"), "en");
  assert.equal(L.resolveLang("?lang=", "en"), "en");
  assert.equal(L.resolveLang("?lang=en-US", null), "ja");
  assert.equal(L.resolveLang("", "fr"), "ja");
  assert.equal(L.resolveLang("", " EN "), "en");
  assert.equal(L.normalizeLang(null), "");
  assert.equal(L.langFromSearch("?lang=ja"), "ja");
});

test("LG2: 保存した言語を読む。localStorage が使えない・例外を投げるときは null", () => {
  const store = (v) => ({ getItem: (k) => (k === L.KEY ? v : null) });
  assert.equal(L.readSaved(() => store("en")), "en");
  assert.equal(L.readSaved(() => store(null)), null);
  assert.equal(L.readSaved(() => null), null);
  assert.equal(L.readSaved(() => undefined), null);
  assert.equal(
    L.readSaved(() => {
      throw new Error("SecurityError");
    }),
    null
  );
  assert.equal(
    L.readSaved(() => ({
      getItem() {
        throw new Error("blocked");
      }
    })),
    null
  );
  assert.equal(L.KEY, "hlo_lang");
});

// ブラウザーで読んだときと同じように、ページの入れ物（location・localStorage・document）の中で lang.js を動かす
function runInPage(search, storageGetter, navigator) {
  // URLSearchParams はブラウザーにはあるが、vm の入れ物には入っていないので渡す
  const attrs = {};
  const documentElement = {
    lang: "ja",
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    getAttribute: (k) => (k in attrs ? attrs[k] : null)
  };
  const ctx = { location: { search }, document: { documentElement }, URLSearchParams, navigator };
  Object.defineProperty(ctx, "localStorage", { get: storageGetter, configurable: true });
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}

test("LG3: 読んだその場で <html lang> を書き、保存した言語が英語なら英語にする", () => {
  const saved = (v) => () => ({ getItem: (k) => (k === "hlo_lang" ? v : null) });
  assert.equal(runInPage("", saved("en")).document.documentElement.lang, "en");
  assert.equal(runInPage("", saved(null)).document.documentElement.lang, "ja");
  assert.equal(runInPage("?lang=ja", saved("en")).document.documentElement.lang, "ja");
  assert.equal(runInPage("?lang=en", saved("ja")).document.documentElement.lang, "en");
  const ctx = runInPage("", saved(null));
  assert.equal(typeof ctx.HLOLang.resolveLang, "function");
});

test("LG3: localStorage を取り出すだけで例外を投げる環境（保存の禁止など）でも止まらず、?lang= か日本語で決める", () => {
  const blocked = () => {
    throw new Error("SecurityError");
  };
  assert.equal(runInPage("", blocked).document.documentElement.lang, "ja");
  assert.equal(runInPage("?lang=en", blocked).document.documentElement.lang, "en");
});

test("LG4: 「はじめ方」は ?book= で来たら閉じ、なければ覚えた開閉（open か closed）。既定は閉じる", () => {
  assert.equal(L.resolveStart("?book=genai-crypto", null), "closed");
  assert.equal(L.resolveStart("?book=genai-crypto", "open"), "closed", "覚えた開閉より ?book= を先にする（本のツールを先に見せる）");
  assert.equal(L.resolveStart("?lang=en&book=%20Security-Tools-100%20", "open"), "closed");
  assert.equal(L.resolveStart("", "closed"), "closed");
  assert.equal(L.resolveStart("", "open"), "open");
  assert.equal(L.resolveStart("?cat=classic-crypto", " OPEN "), "open");
  assert.equal(L.resolveStart("", null), "", "保存済みの開閉なし。CSS と main.js は閉じた状態にする");
  assert.equal(L.resolveStart("", "yes"), "");
  // 本の指定が空と all のときは、指定なしと同じ
  assert.equal(L.resolveStart("?book=", "open"), "open");
  assert.equal(L.resolveStart("?book=all", null), "");
  assert.equal(L.resolveStart("?book=ALL", "closed"), "closed");
  assert.equal(L.hasBookParam("?book=x"), true);
  assert.equal(L.hasBookParam("?q=book"), false);
  assert.equal(L.normalizeStart(null), "");
  // 開閉を覚えるキーは言語と別。読むときはキーを渡す（渡さなければ言語）
  assert.equal(L.START_KEY, "hlo_start_here");
  assert.notEqual(L.START_KEY, L.KEY);
  const store = { getItem: (k) => ({ hlo_lang: "en", hlo_start_here: "closed" })[k] ?? null };
  assert.equal(L.readSaved(() => store, L.START_KEY), "closed");
  assert.equal(L.readSaved(() => store), "en");
  // 引数は search と覚えた値だけ（画面の幅は見ない）
  assert.equal(L.resolveStart.length, 2);
  assert.doesNotMatch(SRC, /matchMedia|innerWidth/);
});

test("LG4: 読んだその場で <html data-start> を書く。決まらないとき・保存できない環境では書かず、言語は決める", () => {
  const saved = (map) => () => ({ getItem: (k) => (k in map ? map[k] : null) });
  const attr = (ctx) => ctx.document.documentElement.getAttribute("data-start");
  assert.equal(attr(runInPage("?book=genai-crypto", saved({}))), "closed");
  assert.equal(attr(runInPage("", saved({ hlo_start_here: "closed" }))), "closed");
  assert.equal(attr(runInPage("", saved({ hlo_start_here: "open" }))), "open");
  assert.equal(attr(runInPage("", saved({}))), null);
  assert.equal(attr(runInPage("", saved({ hlo_start_here: "maybe" }))), null);
  const both = runInPage("", saved({ hlo_lang: "en", hlo_start_here: "open" }));
  assert.equal(both.document.documentElement.lang, "en");
  assert.equal(attr(both), "open");
  const blocked = () => {
    throw new Error("SecurityError");
  };
  const b1 = runInPage("", blocked);
  assert.equal(attr(b1), null);
  assert.equal(b1.document.documentElement.lang, "ja");
  const b2 = runInPage("?book=genai-crypto&lang=en", blocked);
  assert.equal(attr(b2), "closed", "保存できない環境でも ?book= で来たら閉じる");
  assert.equal(b2.document.documentElement.lang, "en");
});


test("LG5: セットURLは保存した開閉にかかわらず最初から閉じ、英語と保存拒否も扱う", () => {
  const blocked = () => { throw new Error("SecurityError"); };
  for (const search of ["?tools=day003,day001", "?tools=", "?tools=missing&tools=day002"]) {
    assert.equal(L.resolveStart(search, "open"), "closed");
    const ctx = runInPage(search + "&lang=en", blocked);
    assert.equal(ctx.document.documentElement.getAttribute("data-start"), "closed");
    assert.equal(ctx.document.documentElement.lang, "en");
  }
  assert.equal(L.resolveStart("?q=tools", "open"), "open");
});

test("LG6: meaningful book arrivals receive a prepaint marker independently of stored Start here", () => {
  for (const query of ["?book=genai-crypto", "?book=%20UNKNOWN%20"]) {
    const ctx = runInPage(query, () => ({ getItem: () => "open" }));
    assert.equal(ctx.document.documentElement.getAttribute("data-book-arrival"), "true");
  }
  for (const query of ["", "?book=", "?book=%20", "?book=ALL", "?book=&book=genai-crypto", "?book=x&tools="]) {
    const ctx = runInPage(query, () => ({ getItem: () => "closed" }));
    assert.equal(ctx.document.documentElement.getAttribute("data-book-arrival"), null);
  }
});

test("LG7: set and all day-like hashes suppress book arrival before paint, including encoded/malformed hashes", () => {
  for (const hash of ["#day003", "#DAY999", "#dayoops", "#%64ay003", "#day%GG"]) assert.equal(L.isBookArrival("?book=genai-crypto", hash), false, hash);
  for (const hash of ["", "#book-group-ch01", "#elsewhere"]) assert.equal(L.isBookArrival("?book=genai-crypto", hash), true, hash);
  for (const search of ["?book=x&tools=", "?book=x&tools=unknown", "?book=x&tools=day003"]) assert.equal(L.isBookArrival(search, ""), false);
});

test("LG9: 英語版の案内は ?lang= も保存した言語もなく、ブラウザーの第一言語が日本語でないときだけ。表示は日本語のまま", () => {
  assert.equal(L.suggestEnglish("", null, "en-US"), true);
  assert.equal(L.suggestEnglish("", null, "fr"), true);
  assert.equal(L.suggestEnglish("", null, "ja"), false);
  assert.equal(L.suggestEnglish("", null, " JA-jp "), false);
  assert.equal(L.suggestEnglish("", null, ""), false);
  assert.equal(L.suggestEnglish("", null, undefined), false);
  assert.equal(L.suggestEnglish("?lang=ja", null, "en-US"), false);
  assert.equal(L.suggestEnglish("?lang=en", null, "en-US"), false);
  assert.equal(L.suggestEnglish("", "ja", "en-US"), false);
  assert.equal(L.suggestEnglish("", "en", "en-US"), false);
  assert.equal(L.suggestEnglish("?lang=xx", "xx", "de"), true);
  assert.equal(L.browserLanguage({ languages: ["ja", "en"], language: "en-US" }), "ja");
  assert.equal(L.browserLanguage({ languages: [], language: "en-US" }), "en-US");
  assert.equal(L.browserLanguage(undefined), "");

  const none = () => ({ getItem: () => null });
  const blocked = () => { throw new Error("SecurityError"); };
  const page = (search, storage, nav) => runInPage(search, storage, nav).document.documentElement;
  let el = page("", none, { languages: ["en-US"] });
  assert.equal(el.getAttribute("data-lang-suggest"), "en");
  assert.equal(el.lang, "ja");
  assert.equal(page("", none, { languages: ["ja-JP", "en"] }).getAttribute("data-lang-suggest"), null);
  assert.equal(page("?lang=ja", none, { language: "en" }).getAttribute("data-lang-suggest"), null);
  assert.equal(page("", () => ({ getItem: k => (k === "hlo_lang" ? "ja" : null) }), { language: "en" }).getAttribute("data-lang-suggest"), null);
  assert.equal(page("", none, undefined).getAttribute("data-lang-suggest"), null);
  // 保存できない環境では保存した言語が読めないので案内する（言語は日本語）
  el = page("", blocked, { language: "en-GB" });
  assert.equal(el.getAttribute("data-lang-suggest"), "en");
  assert.equal(el.lang, "ja");
});
