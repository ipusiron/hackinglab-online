// test/site.test.js
// 依存なし（node:test / node:assert/strict / node:fs / node:zlib のみ）。
// U1〜U2 は js/storage.js・js/tabs.js の純関数、H1〜H15 は index.html / js/main.js / css/style.css の静的な検査、
// H16〜H20 はデータの読み込みの決まり（ハブの CLAUDE.md の Loading data）の検査、H21〜H32 は検索と絞り込み・一覧の表示・
// 戻る・進むの静的な検査、H33〜H38 はヘッダーと押せる部品の大きさ・サイト名などの折れ方・「はじめ方」の開閉・ダッシュボードの
// ボタンの静的な検査（ハブの CLAUDE.md の Header and touch targets・Start here）。

const fs = require("node:fs");
const path = require("node:path");
const AN = require("../scripts/analytics.js");
const zlib = require("node:zlib");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { createSafeStorage } = require("../js/storage.js");
const { nextTabIndex } = require("../js/tabs.js");

const ROOT = path.join(__dirname, "..");
// The analytics beacon is checked by test/analytics.test.js; the app checks below exclude it.
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(AN.TAG, "");
const mainJs = fs.readFileSync(path.join(ROOT, "js/main.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "css/style.css"), "utf8");
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "");

// ---- U: 純関数 ----

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    _m: m
  };
}

test("U1: 使える localStorage には読み書きをそのまま渡す", () => {
  const ls = fakeStorage();
  const s = createSafeStorage(() => ls);
  assert.equal(s.getItem("progress_a"), null);
  assert.equal(s.setItem("progress_a", 2), true);
  assert.equal(ls._m.get("progress_a"), "2");
  assert.equal(s.getItem("progress_a"), "2");
});

test("U1: localStorage へのアクセス自体が例外を投げても、例外を出さずメモリーで保持する", () => {
  const s = createSafeStorage(() => {
    throw new Error("SecurityError");
  });
  assert.equal(s.getItem("progress_a"), null);
  assert.equal(s.setItem("progress_a", 3), false);
  assert.equal(s.getItem("progress_a"), "3");
});

test("U1: getItem / setItem が例外を投げても（保存の禁止・容量超過）、例外を出さない", () => {
  const throwing = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    }
  };
  const s = createSafeStorage(() => throwing);
  assert.equal(s.getItem("progress_b"), null);
  assert.equal(s.setItem("progress_b", 1), false);
  assert.equal(s.getItem("progress_b"), "1");
});

test("U1: localStorage が null / undefined でも動く", () => {
  for (const v of [null, undefined]) {
    const s = createSafeStorage(() => v);
    assert.equal(s.getItem("k"), null);
    s.setItem("k", "1");
    assert.equal(s.getItem("k"), "1");
  }
});

test("U2: タブのキーボード操作（←/→ は循環、Home/End は端、ほかのキーは -1）", () => {
  assert.equal(nextTabIndex("ArrowRight", 0, 2), 1);
  assert.equal(nextTabIndex("ArrowRight", 1, 2), 0);
  assert.equal(nextTabIndex("ArrowLeft", 0, 2), 1);
  assert.equal(nextTabIndex("ArrowLeft", 1, 2), 0);
  assert.equal(nextTabIndex("Home", 1, 3), 0);
  assert.equal(nextTabIndex("End", 0, 3), 2);
  assert.equal(nextTabIndex("Enter", 0, 2), -1);
  assert.equal(nextTabIndex("ArrowRight", 0, 0), -1);
});

// ---- H: index.html / main.js の静的な検査 ----

const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
// JS が描画時に作る要素の id（例: 書籍バナーの見出し book-banner-title）
const jsIds = new Set([...mainJs.matchAll(/\.id = "([^"]+)"/g)].map((m) => m[1]));

function openTag(idValue) {
  const m = html.match(new RegExp(`<[a-z0-9]+[^>]*\\sid="${idValue}"[^>]*>`, "s"));
  assert.ok(m, `id="${idValue}" の要素がない`);
  return m[0];
}

test("H1: aria-controls / aria-labelledby が指す id はすべて存在する", () => {
  const refs = [...html.matchAll(/aria-(?:controls|labelledby)="([^"]+)"/g)].flatMap((m) =>
    m[1].split(/\s+/)
  );
  assert.ok(refs.length > 0);
  for (const r of refs) {
    assert.ok(ids.has(r) || jsIds.has(r), `存在しない id を指している: ${r}`);
  }
});

test("H2: タブは tablist / tab / tabpanel で、tab と tabpanel が相互に指し合う", () => {
  assert.match(openTag("tab-nav"), /role="tablist"/);
  for (const [tab, panel] of [
    ["tab-tools-label", "tab-tools"],
    ["tab-dashboard-label", "tab-dashboard"]
  ]) {
    const t = openTag(tab);
    const p = openTag(panel);
    assert.match(t, /role="tab"/);
    assert.match(t, new RegExp(`aria-controls="${panel}"`));
    assert.match(p, /role="tabpanel"/);
    assert.match(p, new RegExp(`aria-labelledby="${tab}"`));
  }
});

test("H3: ヘルプは role=dialog・aria-modal=true・見出しを指す aria-labelledby を持つ", () => {
  const d = openTag("help-dialog");
  assert.match(d, /role="dialog"/);
  assert.match(d, /aria-modal="true"/);
  const label = d.match(/aria-labelledby="([^"]+)"/);
  assert.ok(label, "aria-labelledby がない");
  assert.match(openTag(label[1]), /^<h2\b/);
  // Esc とフォーカスの出し入れを main.js が扱っている
  assert.match(mainJs, /"Escape"/);
  assert.match(mainJs, /returnFocusTo/);
});

test("H4: h1 がちょうど1つあり、サイト名（日英）を含む", () => {
  const h1s = html.match(/<h1\b[\s\S]*?<\/h1>/g) || [];
  assert.equal(h1s.length, 1);
  // 折ってよい位置の <wbr> は字ではないので、除いてから調べる（H36）
  const h1 = h1s[0].replace(/<wbr\s*\/?>/g, "");
  assert.match(h1, /ハッキング・ラボ・オンライン/);
  assert.match(h1, /Hacking Lab Online/);
});

test("H5: 言語切替で html の lang を切り替える", () => {
  assert.match(html, /<html lang="ja">/);
  assert.match(mainJs, /document\.documentElement\.lang\s*=/);
});

test("H6: フッターの文言に英語版がある", () => {
  const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
  const ja = (footer.match(/class="label-ja"/g) || []).length;
  const en = (footer.match(/class="label-en"/g) || []).length;
  assert.ok(ja > 0 && ja === en, `label-ja ${ja} 個に対し label-en ${en} 個`);
  assert.match(footer, /GitHub repository/);
});

test("H7: 英語のサブタイトルが「100」だけを名乗らない", () => {
  const sub = html.match(/<div class="site-subtitle">[\s\S]*?<\/div>/)[0];
  assert.match(sub, /Security\s+Tools with Generative AI/);
  assert.doesNotMatch(sub, /100/);
});

test("H8: CSP が meta にあり、インラインのスクリプト・style 属性・イベント属性がない", () => {
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  assert.ok(m, "CSP の meta がない");
  const csp = m[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com(;|$)/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
  // 構造化データ（type="application/ld+json"）は実行されないデータなので除く
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)(?![^>]*\stype="application\/ld\+json")[^>]*>/, "インラインの script がある");
  assert.doesNotMatch(html, /\sstyle="/, "style 属性がある");
  assert.doesNotMatch(html, /\son[a-z]+="/, "イベント属性がある");
  // 読み込むスクリプトはすべて同一オリジン
  for (const s of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    assert.match(s[1], /^\.\//, `外部スクリプト: ${s[1]}`);
    assert.ok(fs.existsSync(path.join(ROOT, s[1])), `存在しないスクリプト: ${s[1]}`);
  }
});

test("H9: main.js が localStorage を直接読み書きしない（try/catch のある経路だけ）", () => {
  // progressStore の代替実装（try で囲んだ2か所）以外に localStorage.getItem / setItem がない
  const calls = mainJs.match(/localStorage\.(getItem|setItem)\(/g) || [];
  assert.ok(calls.length <= 2, `localStorage の直接呼び出しが ${calls.length} か所`);
  assert.match(mainJs, /progressStore\.getItem/);
  assert.match(mainJs, /progressStore\.setItem/);
});

// ---- css/style.css の静的な検査 ----

// CSS の規則を { selector, body } の配列にする（コメントを除き、@media の中も平らに拾う簡易版）
function cssRules(text) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(text))) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
}
const rules = cssRules(cssNoComments);
const bodyOf = (sel) =>
  rules
    .filter((r) => r.selector.split(",").map((s) => s.trim()).includes(sel))
    .map((r) => r.body)
    .join("\n");
// @media (...) { ... } の中身（ファイルの先頭の段で閉じる "\n}" まで）
const mediaBlocks = (condRe) =>
  [...cssNoComments.matchAll(new RegExp(String.raw`@media\s*\(${condRe.source}\)\s*\{([\s\S]*?)\n\}`, "g"))].map(
    (m) => ({ index: m.index, body: m[1] })
  );

test("H10: 折りたたみの見出し（summary）は開閉の印を消さない（display を変えない・list-style: none にしない）", () => {
  const sums = rules.filter(
    (r) => /(?:^|[\s>+~,(:])summary(?![\w-]|::)/.test(r.selector) && !/::(?:marker|-webkit-details-marker)/.test(r.selector)
  );
  assert.ok(sums.length > 0);
  for (const r of sums) {
    assert.doesNotMatch(r.body, /(^|[;\s])display\s*:\s*(?!list-item)/, `${r.selector} が display を変えている（印が消える）`);
    assert.doesNotMatch(r.body, /list-style(-type)?\s*:\s*none/, `${r.selector} が印を消している`);
  }
});

test("H11: ヘルプを開いているあいだ後ろのページを動かさず、「×」は本文と一緒に流れない", () => {
  assert.match(bodyOf(".modal-body"), /overscroll-behavior\s*:\s*contain/);
  assert.match(bodyOf(".modal-body"), /overflow-y\s*:\s*auto/);
  assert.match(bodyOf(".modal-body"), /min-height\s*:\s*0/);
  assert.match(bodyOf("html.help-open"), /overflow\s*:\s*hidden/);
  assert.match(bodyOf(".modal-content"), /overflow\s*:\s*hidden/);
  assert.match(bodyOf(".modal-header"), /flex\s*:\s*0 0 auto/);
  assert.match(mainJs, /classList\.add\("help-open"\)/);
  // 外すのは閉じる処理（closeHelp）の1か所だけ。ほかの経路で閉じると、ページがスクロールできないまま残る
  const removes = mainJs.match(/classList\.remove\("help-open"[,)]/g) || [];
  assert.equal(removes.length, 1);
  assert.match(mainJs, /const closeHelp = \(\) => \{[^}]*classList\.remove\("help-open"[,)]/);
});

test("H11b: reopening help with a pointer suppresses the inherited body ring only until keyboard input", () => {
  assert.match(bodyOf(".modal-content :focus"), /outline:\s*3px solid var\(--focus\)/);
  assert.match(bodyOf(".modal-body:focus"), /outline-offset:\s*-3px/);
  const plain = mediaBlocks(/forced-colors:\s*none/).map((b) => b.body).join("\n");
  assert.match(plain, /\.modal-body\.is-pointer-open:focus\s*\{\s*outline-style:\s*none;\s*\}/);
});

test("H12: 強制カラーでも、選ばれたタブと円グラフ・凡例・進捗の棒を見分けられる", () => {
  const forced = mediaBlocks(/forced-colors:\s*active/).map((b) => b.body).join("\n");
  assert.match(forced, /\.tab-button\[aria-selected="true"\]\s*\{[^}]*border-bottom-color:\s*Highlight/);
  assert.match(forced, /\.tab-button\[aria-selected="true"\]\s*\{[^}]*font-weight:\s*700/);
  for (const sel of [".pie-chart", ".pie-legend-color", ".category-progress-bar"]) {
    assert.ok(forced.includes(sel), `${sel} の指定がない`);
  }
  assert.match(forced, /forced-color-adjust:\s*none/);
});

test("H13: 動きを減らす設定では、カードとカードのボタンをホバーで浮かせない（ホバーの規則より後ろで打ち消す）", () => {
  const blocks = mediaBlocks(/prefers-reduced-motion:\s*reduce/);
  assert.ok(blocks.length > 0, "prefers-reduced-motion: reduce の指定がない");
  const last = blocks[blocks.length - 1];
  for (const sel of [".tool-card:hover", ".tool-footer .tool-button:hover"]) {
    assert.ok(last.body.includes(sel), `${sel} を打ち消していない`);
  }
  assert.match(last.body, /transform:\s*none/);
  assert.match(last.body, /transition:\s*none/);
  // 浮かせるホバーの規則（translateY）より後ろにある（前にあると同じ詳細度のホバーの規則が勝つ）
  const lifts = [...cssNoComments.matchAll(/:hover\s*\{[^}]*transform:\s*translateY/g)].map((m) => m.index);
  assert.ok(lifts.length > 0);
  assert.ok(last.index > Math.max(...lifts), "ホバーの規則より前にある");
});

test("H14: ヘルプを閉じたら、開く前にフォーカスがなかったとき（マウスで押した Safari など）も ? へフォーカスを戻す", () => {
  const open = mainJs.match(/const openHelp = \(event\) => \{[\s\S]*?\n {2}\};/);
  assert.ok(open, "openHelp がない");
  assert.match(open[0], /returnFocusTo\s*=\s*[^;]*document\.body[^;]*helpButton/);
});

test("H15: ヘルプを開いたとき、スクロールバーの幅を残すのは開く前にスクロールバーが幅を取っていたときだけ", () => {
  // いつも残すと、スクロールバーのない短いページで開いたときに後ろのページが横にずれる
  assert.doesNotMatch(bodyOf("html.help-open"), /scrollbar-gutter/);
  assert.match(bodyOf("html.help-open.keep-gutter"), /scrollbar-gutter\s*:\s*stable/);
  const open = mainJs.match(/const openHelp = \(event\) => \{[\s\S]*?\n {2}\};/);
  assert.ok(open, "openHelp がない");
  assert.match(open[0], /classList\.toggle\("keep-gutter",\s*window\.innerWidth\s*-\s*[\w.]+\.clientWidth\s*>\s*1\)/);
  // keep-gutter を付けてから help-open を付ける（スクロールバーが消える前に測る）
  assert.ok(open[0].indexOf('"keep-gutter"') < open[0].indexOf('classList.add("help-open")'));
  assert.match(mainJs, /classList\.remove\("help-open",\s*"keep-gutter"\)/);
});

// ---- データの読み込みの決まり（ハブの CLAUDE.md の Loading data） ----

// JS のコメント（// と /* */）を空白に置き換える。文字列の中はそのまま（位置は変えない）
function blankComments(src) {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      for (; j < src.length && src[j] !== c; j++) if (src[j] === "\\") j++;
      out += src.slice(i, j + 1);
      i = j;
    } else if (c === "/" && src[i + 1] === "/") {
      let j = src.indexOf("\n", i);
      if (j < 0) j = src.length;
      out += " ".repeat(j - i);
      i = j - 1;
    } else if (c === "/" && src[i + 1] === "*") {
      let j = src.indexOf("*/", i + 2);
      j = j < 0 ? src.length : j + 2;
      out += src.slice(i, j).replace(/[^\n]/g, " ");
      i = j - 1;
    } else {
      out += c;
    }
  }
  return out;
}

// loadData の本体（宣言から、行頭の "}" まで。コメントは空白にする）
function loadDataBody() {
  const m = mainJs.match(/async function loadData\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(m, "loadData がない");
  return blankComments(m[0]);
}

// main.js の関数の本体（宣言から、行頭の "}" まで。コメントは空白にする）
function fnBody(name) {
  const m = mainJs.match(new RegExp(String.raw`(?:async\s+)?function ${name}\([^)]*\)\s*\{[\s\S]*?\n\}`));
  assert.ok(m, `${name} がない`);
  return blankComments(m[0]);
}

// 文字列の中を飛ばしながら、pos にある "(" に対応する ")" の位置を返す
function matchParen(src, pos) {
  let depth = 0;
  for (let i = pos; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

test("H16: 描く前に言語を決める js/lang.js だけは defer なしで head に置き、ほかの script はすべて defer（async なし）で books → search → storage → records → tabs → url → main の順に、lang.js より前に fetchpriority=\"high\" で置く", () => {
  const headEnd = html.indexOf("</head>");
  const tags = [...html.matchAll(/<script\b[^>]*>/g)].filter((m) => !/\stype="application\/ld\+json"/.test(m[0])).map((m) => ({ tag: m[0], at: m.index, src: (m[0].match(/\ssrc="([^"]+)"/) || [])[1] }));
  for (const t of tags) {
    assert.doesNotMatch(t.tag, /\sasync[\s>=]/, `async は実行の順番を保たない（main.js が books.js より先に動くと書籍の絞り込みが消える）: ${t.tag}`);
    assert.ok(t.at < headEnd, `script が head の外にある: ${t.tag}`);
  }
  // 例外は lang.js の1本だけ：描く前に <html lang> を決めるので defer を付けない。CSP の meta と CSS のあとに置く
  const blocking = tags.filter((t) => !/\sdefer[\s>]/.test(t.tag));
  assert.deepEqual(blocking.map((t) => t.src), ["./js/lang.js"], "defer のない script は js/lang.js だけにする（ほかは、meta の CSP で Chromium の先読みが止まり、1本ずつ取りに行くことがある）");
  const lang = blocking[0];
  assert.ok(lang.at > html.indexOf('http-equiv="Content-Security-Policy"'), "lang.js が CSP の meta より前にある");
  assert.ok(lang.at > html.indexOf('rel="stylesheet"'), "lang.js が CSS より前にある（CSS を取り始めるのが lang.js を待つ分だけ遅れる）");
  // defer の script は lang.js より前に書き、fetchpriority="high" を付ける。後ろに書くと lang.js を待つあいだに見つけられず、
  // 付けないと Chromium は head の中の defer の script を後回しにするので、どちらでも遅い回線でカードが1往復遅れる
  const deferred = tags.filter((t) => t !== lang);
  for (const t of deferred) {
    assert.ok(t.at < lang.at, `defer の script が lang.js より後ろにある: ${t.tag}`);
    assert.match(t.tag, /\sfetchpriority="high"[\s>]/, `fetchpriority="high" がない: ${t.tag}`);
  }
  const srcs = deferred.map((t) => t.src);
  const order = ["./js/books.js", "./js/search.js", "./js/storage.js", "./js/records.js", "./js/tabs.js", "./js/url.js", "./js/main.js"].map((x) => srcs.indexOf(x));
  assert.ok(order.every((i) => i >= 0), `読み込む script が足りない: ${srcs.join(", ")}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "script の順番が books → search → storage → records → tabs → url → main でない");
  assert.equal(srcs[srcs.length - 1], "./js/main.js", "main.js が defer の script の最後でない");
});

test("H17: 最初の表示に使う data/*.json は、loadData の最初の await が終わる前に全部取り始める", () => {
  const body = loadDataBody();
  const urls = [...body.matchAll(/["'`](\.\/data\/[^"'`]+\.json)["'`]/g)].map((m) => ({ url: m[1], at: m.index }));
  assert.ok(urls.length >= 3, "loadData に data/*.json が3本そろっていない");
  const aw = body.search(/\bawait\b/);
  assert.ok(aw > 0, "loadData に await がない");
  // 最初の await が Promise.all(...) なら、その閉じかっこまでを「同時に取り始めた範囲」とみなす
  let limit = aw;
  const pa = body.slice(aw).match(/^await\s+Promise\.all\s*\(/);
  if (pa) limit = matchParen(body, aw + pa[0].length - 1);
  const late = urls.filter((u) => u.at > limit).map((u) => u.url);
  assert.deepEqual(late, [], `ほかの JSON を待ってから取りに行っている（往復1回分カードが遅れる）: ${late.join(", ")}`);
});

test("H18: なくても一覧を出せる books.json は Promise.all に入れず、取り始めるところで失敗を受け止める", () => {
  const body = loadDataBody();
  const i = body.indexOf('"./data/books.json"');
  assert.ok(i >= 0, "loadData で books.json を取っていない");
  const all = body.indexOf("Promise.all(");
  assert.ok(all > 0, "Required catalogs must share a Promise.all");
  const open = body.indexOf("(", all);
  const close = matchParen(body, open);
  assert.ok(i < open || i > close, "Optional books must stay outside required Promise.all");
  assert.match(body.slice(i, body.indexOf(";", i)), /\.catch\(/, "books.json の失敗を、取り始める文の中で受け止めていない");
});

test("H19: tools.json は gzip で 80KB 以下（超えたら読み込み方か上限を見直す知らせ。ツールの数の上限ではない）", () => {
  const raw = fs.readFileSync(path.join(ROOT, "data/tools.json"));
  const gz = zlib.gzipSync(raw, { level: 6 }).length;
  assert.ok(
    gz <= 80 * 1024,
    `tools.json が gzip で ${gz} バイト（上限 ${80 * 1024}）。ハブの CLAUDE.md の Loading data を見て、読み込み方か上限を見直す`
  );
});

test("H20: 最初に一覧を描いた時刻は performance.mark で1回だけ残し、外へは送らない", () => {
  assert.equal((mainJs.match(/performance\.mark\(/g) || []).length, 1, "performance.mark は1か所だけ");
  assert.match(mainJs, /performance\.mark\("hlo:cards-painted"\)/);
  const load = loadDataBody();
  const iMark = load.indexOf("markCardsPainted()");
  assert.ok(iMark > load.indexOf("renderAll()"), "一覧を描いたあとに印を付けていない");
  // 読み込みをやり直しても付け直さない
  assert.match(mainJs, /function markCardsPainted\(\)\s*\{\s*if \(cardsPaintedMarked\) return;/);
  // 測った値を読み出して送る処理がない。CSP の connect-src も 'self' だけ
  assert.doesNotMatch(mainJs, /sendBeacon|XMLHttpRequest|getEntries(?:ByName|ByType)?\(/);
  const csp = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
  assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com(;|$)/);
});

// ---- 検索と絞り込み・一覧の表示 ----

test("H21: 検索欄は日本語の変換中（isComposing の input）に絞らず、変換を確定したとき（compositionend）に欄の値で絞る", () => {
  const s = fnBody("setupStaticUI");
  const handler = (type) => {
    const i = s.indexOf(`searchInput?.addEventListener("${type}"`);
    assert.ok(i >= 0, `検索欄の ${type} の処理がない`);
    return s.slice(i, s.indexOf("\n  });", i));
  };
  // 変換中の input では絞らない（未確定のかなで0件になったり、1文字ごとに一覧を作り直したりしない）
  assert.match(handler("input"), /if \(e\.isComposing\) \{ cancelListStatus\(\); return; \}[\s\S]*applySearch\(/, "変換中の input でも絞っている");
  // Chromium は確定の input も isComposing=true で出すので、compositionend で絞る処理が要る
  assert.match(handler("compositionend"), /applySearch\(searchInput\.value\)/, "確定したときに絞っていない");
  // 「変換中」の印を自分で持たない（compositionend を取りこぼすと、検索が止まったままになる）
  assert.match(s, /addEventListener\("compositionstart", \(\) => \{\s*searchEscapeComposing = true;\s*cancelListStatus\(\);/, "Composition start cancels announcements; the session flag is restricted to Escape");
  // Firefox は compositionend のあとにも input を出すので、同じ語なら描き直さない
  assert.match(fnBody("applySearch"), /if \(filters\.search === before\) return;/, "同じ語でも描き直している");
});

test("H22: 戻るボタンなどでブラウザーが検索欄の文字だけを戻したときも、一覧をその語で絞る（loadData が描く前に欄の値を読む）", () => {
  const load = loadDataBody();
  const iRead = load.indexOf('getElementById("filter-search-input")');
  assert.ok(iRead >= 0, "loadData で検索欄を読んでいない（欄の文字と一覧が食い違う）");
  const iSet = load.indexOf("setSearchQuery(", iRead);
  assert.ok(iSet > iRead, "検索欄の値を検索語にしていない");
  assert.ok(iSet < load.indexOf("renderAll()"), "一覧を描いたあとで検索欄を読んでいる");
});

// WCAG のコントラスト比（色は #rrggbb）
function contrastRatio(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("H23: 明暗とも検索欄の案内文は4.5:1以上、入力欄の枠線は内外の地に3:1以上", () => {
  const rootBlocks = [...cssNoComments.matchAll(/:root\s*\{([^{}]*)\}/g)];
  assert.equal(rootBlocks.length, 2, "明色と暗色の変数定義を検査する");
  const properties = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const light = properties(rootBlocks[0][1]);
  const dark = { ...light, ...properties(rootBlocks[1][1]) };
  const declaration = (body, prop) => [...body.matchAll(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`, "g"))].at(-1)?.[1]?.trim();
  for (const [scheme, palette] of Object.entries({ light, dark })) {
    const color = (value) => {
      assert.ok(value, `${scheme}: 色の指定がない`);
      let resolved = value.replace(/var\((--[\w-]+)\)/g, (_, name) => {
        assert.ok(palette[name], `${scheme}: ${name} が未定義`);
        return palette[name];
      });
      const m = resolved.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i);
      assert.ok(m, `${scheme}: 解決できない色 ${resolved}`);
      return m[0].length === 4 ? "#" + [...m[0].slice(1)].map(c => c + c).join("") : m[0];
    };
    const fieldBg = color(declaration(bodyOf('#search-row input[type="search"]'), "background-color"));
    const boxBg = color(declaration(bodyOf("#tool-filters"), "background-color"));
    const pageBg = color(palette["--page-bg"]);
    const ph = bodyOf('.filter-search input[type="search"]::placeholder');
    const phColor = color(declaration(ph, "color"));
    assert.match(ph, /opacity:\s*1\s*(?:;|$)/);
    const r = contrastRatio(phColor, fieldBg);
    assert.ok(r >= 4.5, `${scheme}: 案内文 ${phColor} / ${fieldBg} = ${r.toFixed(2)}:1`);
    for (const sel of ["#tool-filters select", '#search-row input[type="search"]']) {
      const border = color(declaration(bodyOf(sel), "border"));
      const controlBg = color(declaration(bodyOf(sel), "background-color"));
      for (const bg of [sel.startsWith("#search-row") ? pageBg : boxBg, controlBg]) {
        const rb = contrastRatio(border, bg);
        assert.ok(rb >= 3, `${scheme}: ${sel} の枠線 ${border} / ${bg} = ${rb.toFixed(2)}:1`);
      }
    }
  }
});

test("H24: PC幅の一覧は auto-fill で列を作り（結果が1件でもカードを横幅いっぱいに伸ばさない）、0件の文は横幅いっぱいに出す", () => {
  const cols = rules
    .filter((r) => r.selector === "#tool-list")
    .map((r) => (r.body.match(/grid-template-columns:\s*([^;]+)/) || [])[1])
    .filter(Boolean);
  assert.ok(cols.some((c) => /^repeat\(auto-fill,/.test(c.trim())), `#tool-list の列が auto-fill でない: ${cols.join(" / ")}`);
  assert.ok(!cols.some((c) => /auto-fit/.test(c)), "auto-fit は空いた列を畳み、1件のカードが横幅いっぱいに伸びる");
  // 0件の文（#tool-list の中の p）は、狭い列に入って折れないよう、すべての列にまたがる
  assert.match(bodyOf("#tool-list > p"), /grid-column:\s*1\s*\/\s*-1/);
  assert.match(fnBody("appendEmptyState"), /document\.createElement\("p"\)/, "0件の文が p でない（CSS の #tool-list > p が当たらない）");
});

// ---- 進捗の記録 ----

test("H25: 別のタブで進捗が変わったら（storage イベント）、記録とダッシュボードを同期し、空の進捗・保存リストを再評価する", () => {
  const setup = fnBody("setupProgressSync");
  const i = setup.indexOf('addEventListener("storage"');
  assert.ok(i >= 0, "storage イベントを受けていない（別のタブの変更を知らないまま押すと、1段飛んだり、別のタブの記録を消したりする）");
  const handler = setup.slice(i, setup.indexOf("\n  });", i));
  // 進捗・あとで試す・最近開いたツールと、全消去だけを同期する。
  assert.ok(handler.includes('if (e.key !== null && e.key !== RECENT_TOOLS_KEY && !/^(progress_|later_)/.test(String(e.key))) return;'));
  // 全体のリセットで本数分届く知らせは、止まってから1回だけ描き直す（前の予約を取り消してから予約し直す）
  assert.match(handler, /clearTimeout\(progressSyncTimer\);\s*progressSyncTimer = setTimeout\(refreshProgressViews,/);
  assert.match(fnBody("setupStaticUI") + fnBody("setupHelpModal") + mainJs.match(/document\.addEventListener\("DOMContentLoaded"[\s\S]*?\n\}\);/)[0], /setupProgressSync\(\)/);
  const refresh = fnBody("refreshProgressViews");
  assert.match(refresh, /querySelectorAll\("\.tool-progress-select"\)[\s\S]*updateProgressSelect\(/, "進捗ボタンを描き直していない");
  assert.match(refresh, /renderDashboard\(\)/, "ダッシュボードを描き直していない");
  assert.match(refresh, /if \(\(filters\.later \|\| filters\.progress !== "all"\) && !toolSet\.ids\.length && !shownToolIds\.size\) \{[\s\S]*renderToolList\(/, "空の進捗・保存リストを再評価し、表示済みカードは保持する");
  assert.match(refresh, /querySelectorAll\("\.tool-later-toggle"\)[\s\S]*updateTryLaterButton\(/);
  // ダッシュボードの本の行は作り直すので、作り直す前にフォーカスしている部品の目印を取り、作り直したあとに同じ行へ戻す（H32）
  assert.match(
    refresh,
    /const focused = document\.activeElement;\s*const focusedKey = focusKey\(focused\);\s*renderDashboard\(\);\s*restoreRebuiltFocus\(focused, focusedKey\);/,
    "別のタブの進捗で本の行を作り直すと、その行にあったフォーカスが body に落ちる"
  );
});

// ---- 一覧の条件と URL ----

test("H26: 一覧の条件（本・カテゴリー・検索・タブ）は URL から読んで一覧を出し、変えたら URL に書く。進捗の条件と canonical は URL に入れない・変えない", () => {
  const load = loadDataBody();
  const iRead = load.indexOf("readUrlState()");
  assert.ok(iRead >= 0 && iRead < load.indexOf("renderAll()"), "一覧を描く前に URL の条件を読んでいない");
  assert.match(load, /filters\.book = urlState\.book;/);
  assert.match(load, /filters\.categoryId = urlState\.cat;/);
  // ?q= は開いたときに（データを待たずに）検索欄へ入れる。欄に同じ語があるとき（ブラウザーが戻した文字）と、欄にフォーカスが
  // あって文字が入っているとき（main.js が動く前に打ち始めていたとき）はそのまま。違う語があるときは、URL に ?q= がなくても
  // URL に合わせる（Firefox が同じページの別の履歴から戻した語を消す）。データが届いたときは欄を書き換えず、欄の値で絞る
  // （読み込み中に打った文字の末尾の空白や、変換中の文字を消さない。欄の値で絞るのは H22）
  assert.match(
    fnBody("setupStaticUI"),
    /const q = HU\.readState\(window\.location\.search, \{\}\)\.q;\s*const typing = document\.activeElement === searchInput && searchInput\.value !== "";\s*if \(searchInput\.value\.trim\(\) !== q && !typing\) searchInput\.value = q;/,
    "開いたときに検索欄を URL の ?q= に合わせていない（?q= がないときに、ブラウザーが戻した別の履歴の語が残る）"
  );
  assert.doesNotMatch(load, /searchInput\.value\s*=(?!=)/, "データが届いたときに検索欄を書き換えている（読み込み中に打った文字の末尾の空白や、変換中の文字が消える）");
  assert.match(load, /if \(searchInput\) setSearchQuery\(searchInput\.value\);/);
  // 変えたら URL に書く（js/url.js の buildUrl。変える前に呼ぶ）
  assert.match(fnBody("setBookFilter"), /commitUrl\(\{ book:/, "本を変えても ?book= を書いていない");
  assert.match(fnBody("applySearch"), /commitUrl\(\{ q: raw \}/, "検索しても ?q= を書いていない");
  const setup = fnBody("setupStaticUI");
  const cat = setup.slice(setup.indexOf('categorySelect?.addEventListener("change"'));
  assert.match(cat.slice(0, cat.indexOf("\n  });")), /commitUrl\(\{ cat: nextCategory, field: nextField \}/, "カテゴリーを変えても ?cat= を書いていない");
  const prog = setup.slice(setup.indexOf('progressSelect?.addEventListener("change"'));
  assert.doesNotMatch(prog.slice(0, prog.indexOf("\n  });")), /commitUrl\(/, "進捗の条件を URL に書いている（記録はこの端末だけのもの）");
  assert.equal((setup.match(/commitUrl\(\{ tab: tabName\(targetId\) \}/g) || []).length, 2, "タブを押したとき・キーで切り替えたときに ?tab= を書いていない");
  assert.match(fnBody("switchTab"), /currentTab = tabName\(targetId\);/);
  // URL の書き方は js/url.js にまとめ、main.js は buildUrl を通す
  assert.match(fnBody("commitUrl"), /HU\.buildUrl\(window\.location\.href, state\)/);
  assert.match(fnBody("readUrlState"), /HU\.readState\(window\.location\.search,/);
  // canonical はトップのまま（main.js は書き換えない。index.html に書くなら、トップを指す）
  assert.doesNotMatch(blankComments(mainJs), /canonical/);
  for (const m of html.matchAll(/<link[^>]*rel="canonical"[^>]*>/g)) {
    assert.match(m[0], /href="https:\/\/hackinglab\.online\/"/, `canonical がトップを指していない: ${m[0]}`);
  }
});

test("H27: 本・カテゴリー・タブを選んで切り替えたら履歴を積み、戻る・進むで URL から一覧の条件（本・カテゴリー・タブ・検索欄）を戻す。検索の入力・キーでのタブの切り替え・章へ移動・開いたときは積まない", () => {
  const commit = fnBody("commitUrl");
  // 積むのは how が "push" のときだけ。積む前に、今の履歴へ見ていた位置を書く
  assert.match(commit, /let push = how === "push";/);
  assert.match(commit, /if \(push\) \{\s*saveViewInHistory\(\);\s*window\.history\.pushState\(/);
  assert.match(commit, /window\.history\.replaceState\(window\.history\.state, "", next\)/);
  // 同じ欄の続けた変更（選択欄を矢印キーで動かしたとき）は、1つの履歴にまとめる。まとめた変更で積む前の URL に戻ったら、
  // 積んだ履歴を外す（残すと、戻るを1回押しても URL も一覧も変わらない）
  assert.match(
    commit,
    /lastPush\.source === source && now - lastPush\.time < MERGE_PUSH_MS\) \{\s*if \(next === lastPush\.from\) \{\s*dropPushedEntry\(\);\s*return;\s*\}\s*push = false;\s*\}/
  );
  assert.match(commit, /const from = window\.location\.href;[\s\S]*if \(push\) lastPush = \{ source: source \|\| "", time: now, from \};/, "積む前の URL を覚えていない");
  assert.equal((mainJs.match(/pushState\(/g) || []).length, 1, "pushState は commitUrl の1か所だけ");
  // 外すのは history.back()。届くまでは URL を書かずに覚え（まだ外す履歴にいる）、その popstate では描き直さない。
  // 届いたら（届かなければ1秒で）、画面の条件を書く
  const drop = fnBody("dropPushedEntry");
  assert.match(drop, /droppingPush = \{[^}]*timer: setTimeout\(finishDropPush, MERGE_PUSH_MS\) \};\s*try \{\s*window\.history\.back\(\);/);
  assert.match(commit, /if \(droppingPush\) \{[\s\S]*?return;\s*\}\s*const state =/, "外している途中に URL を書いている（外す履歴を書き換える）");
  assert.match(fnBody("finishDropPush"), /droppingPush = null;\s*clearTimeout\(d\.timer\);\s*syncLangParam\(\);\s*commitUrl\(\{\}, d\.how === "push" \? "push" : undefined, d\.source \|\| undefined\);/);
  const setup = fnBody("setupStaticUI");
  assert.match(setup, /setBookFilter\(e\.target\.value, \{ history: "push", source: "book" \}\)/, "プルダウンで本を選んでも履歴を積んでいない");
  assert.match(setup, /commitUrl\(\{ cat: nextCategory, field: nextField \}, "push", "category"\)/, "カテゴリーを選んでも履歴を積んでいない");
  const click = setup.slice(setup.indexOf('btn.addEventListener("click"'));
  assert.match(click.slice(0, click.indexOf("\n    });")), /commitUrl\(\{ tab: tabName\(targetId\) \}, "push"\)/, "タブを押しても履歴を積んでいない");
  const key = setup.slice(setup.indexOf('btn.addEventListener("keydown"'));
  assert.doesNotMatch(key.slice(0, key.indexOf("\n    });")), /"push"/, "キーでのタブの切り替えで履歴を積んでいる");
  assert.doesNotMatch(fnBody("applySearch"), /"push"/, "検索の入力で履歴を積んでいる");
  assert.match(fnBody("renderBookBanner"), /setBookFilter\("", \{ cleared: true, history: "push" \}\)/, "解除で履歴を積んでいない");
  // 章へ移動は積まずに書き換える（履歴に書いた位置などの state は残す）
  assert.match(fnBody("renderBookBanner"), /window\.history\.replaceState\(window\.history\.state, "", "#book-group-" \+ g\.key\)/);
  // 開いたときは積まない（何も操作しなければ、戻る1回でハブに来る前のページへ帰る）
  assert.doesNotMatch(loadDataBody(), /"push"/);
  // 戻る・進むでは URL から条件を読み直して描き直す。一覧の条件は URL に書かない（?lang= だけは今の言語に合わせる。H30）
  assert.match(fnBody("setupHistory"), /addEventListener\("popstate",[\s\S]*finishDropPush\(\)[\s\S]*applyHistoryState\(e\.state\)/);
  const apply = fnBody("applyHistoryState");
  assert.match(apply, /const next = readUrlState\(\);/);
  assert.match(apply, /filters\.book = next\.book;/);
  assert.match(apply, /restoreView\(view, filtersTop\)/);
  // 通常の popstate/hashchange は既定値 false。進捗リンクを明示して押したときだけ、解除した条件を到達先 URL に反映する。
  assert.match(apply, /^function applyHistoryState\(view, focusProgress = false\)/);
  assert.doesNotMatch(fnBody("setupHistory"), /applyHistoryState\([^)]*,/, "通常の履歴イベントで進捗リンク専用の URL 更新を有効にしている");
  const progressCommit = /if \(focusProgress\) commitUrl\(\{\}\);/;
  assert.match(apply, progressCommit, "進捗リンクの URL 更新は focusProgress のときだけ行う");
  assert.doesNotMatch(apply.replace(progressCommit, ""), /commitUrl\(/, "戻る・進むで一覧の条件を URL に書いている（戻る・進むの行き先がずれる）");
  // 条件の一致だけでは early return しない。#day/hash-only の移動も同じ入口で処理する。
  const iTab = apply.indexOf('if (next.tab !== currentTab) switchTab(');
  const iCat = apply.indexOf("filters.categoryId = next.cat;");
  const iSearch = apply.indexOf("setSearchQuery(next.q);");
  const iControls = apply.indexOf("setupFilterOptions();");
  const iDraw = apply.indexOf("renderToolList();");
  assert.ok(iTab >= 0 && iCat >= 0 && iSearch >= 0 && iControls >= 0);
  assert.ok(Math.max(iTab, iCat, iSearch, iControls) < iDraw, "URL と欄を合わせてから描く");
  assert.match(apply, /searchInput\.value = next\.q/);
  assert.match(apply, /applyToolLinks\(hasSavedView\(view\)\)/);
  assert.match(apply, /hasSavedView\(view\)[\s\S]*restoreView\(view, filtersTop\)/);
  // データが届く前に戻る・進むを押したときも、タブと検索欄は URL に合わせる（本・カテゴリーはデータが届いてから URL で読む）
  assert.match(apply, /if \(st\.tab !== currentTab\) switchTab\(st\.tab === "dashboard" \? "tab-dashboard" : "tab-tools"\);/, "読み込み中に戻る・進むを押したとき、タブを URL に合わせていない");
  assert.match(apply, /if \(searchInput && searchInput\.value\.trim\(\) !== st\.q\) searchInput\.value = st\.q;/, "読み込み中に戻る・進むを押したとき、検索欄を URL に合わせていない");
  // ダッシュボードの本の行は、ふつうの左クリックだけ止めて一覧へ移り、履歴を積む
  const row = fnBody("renderBookProgress");
  assert.match(row, /e\.button !== 0 \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey \|\| e\.altKey\) return;\s*e\.preventDefault\(\);/);
  assert.match(row, /commitUrl\(\{ book: s\.book\.slug, tab: "tools", tools: null, hash: "" \}, "push"\)/);
});

test("H28: Start panels use native controls and book links preserve modified clicks; all clears filters through one history entry", () => {
  const setup = fnBody("setupStartEntries");
  assert.match(setup, /e\.button !== 0 \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey \|\| e\.altKey\) return;/);
  assert.match(setup, /keepInPlace\(link, \(\) => openStartEntry\(link\.dataset\.book\)\)/);
  // Selection, focus and the all-tools history path are exercised by SH8 and the runtime selection test.
  const open = fnBody("openStartEntry");
  assert.match(open, /setBookFilter\(slug, \{ history: "push" \}\)/);
  assert.match(open, /commitUrl\(\{ book: "", cat: "", field: "", maxDifficulty: "", q: "", tools: null, hash: "" \}, "push"\);\s*leaveToolSet\(\);\s*clearOtherFilters\(\);/);
  for (const name of ["first", "books", "all"]) assert.match(html, new RegExp('<button id="start-' + name + '-button"[^>]*type="button"[^>]*disabled'));
  assert.match(fnBody("updateStartEntries"), /HU\.withLang\(url\.toString\(\), currentLang\)/);
});

test("H29: card Usage targets share safe language-aware README construction", () => {
  const card = fnBody("createToolCard");
  assert.match(card, /HU\.demoLink\(tool\.demo_url, currentLang\)/);
  assert.match(card, /HU\.readmeTarget\(tool\.repo_url, currentLang, tool\.readme_usage\)/);
  assert.match(card, /repoBtn\.href = readme\.href \|\| "#"/);
  assert.match(card, /setAttribute\("hreflang", readme\.lang\)/);
  assert.match(fnBody("renderToolList"), /const listKey = \[\s*currentLang,/);
});

test("H30: 選んだ言語を覚える。JA・EN で選んだ言語を保存し（js/storage.js のラッパーを通す）、URL の ?lang= を合わせ、戻る・進むでも変えない", () => {
  // 最初の言語は、描く前に js/lang.js が書いた <html lang> から取る
  assert.match(mainJs, /let currentLang = document\.documentElement\.lang === "en" \? "en" : "ja";/);
  const set = mainJs.match(/const setLanguage = \(lang\) => \{[\s\S]*?\n {2}\};/);
  assert.ok(set, "setLanguage がない");
  const iSave = set[0].indexOf("progressStore.setItem(LANG_KEY, lang)");
  assert.ok(iSave > set[0].indexOf("currentLang = lang;"), "選んだ言語を保存していない（再読み込みや「はじめ方」の入口で日本語に戻る）");
  assert.ok(set[0].indexOf("syncLangParam()") > iSave, "言語を切り替えても URL の ?lang= を合わせていない");
  assert.match(mainJs, /const LANG_KEY = typeof HLOLang !== "undefined" && HLOLang\.KEY \? HLOLang\.KEY : "hlo_lang";/);
  // ?lang= は今の履歴を書き換えて合わせる（言語のほかの条件は書かない）。開いたときと、戻る・進むのときも合わせる
  const sync = fnBody("syncLangParam");
  assert.match(sync, /HU\.buildUrl\(window\.location\.href, \{ lang: currentLang \}\)/);
  assert.match(sync, /window\.history\.replaceState\(/);
  assert.doesNotMatch(sync, /pushState/);
  assert.match(fnBody("setupStaticUI"), /syncLangParam\(\);/);
  assert.match(fnBody("applyHistoryState"), /lastPush = null;[^\n]*\n[^\n]*\n\s*syncLangParam\(\);/);
  // 英語のときは「はじめ方」の入口・ダッシュボードの本の行・Xで共有する URL に ?lang=en を付ける
  assert.match(fnBody("updateLanguageUI"), /updateStartEntries\(\)/);
  assert.match(fnBody("updateStartEntries"), /HU\.withLang\(url\.toString\(\), currentLang\)/);
  assert.match(fnBody("renderBookProgress"), /HU\.withLang\(new URL\(rowHref, window\.location\.href\)\.toString\(\), "en"\)/);
  assert.match(fnBody("handleShareOnX"), /shareData\(\)/);
  assert.match(fnBody("shareData"), /HSH\.buildShare\(\{ lang: currentLang, counts, selection \}\)/);
  // 検索欄の案内文は index.html に書かない（英語で開いたとき、main.js が動く前に日本語の文が出ないように）
  assert.doesNotMatch(openTag("filter-search-input"), /\splaceholder=/);
  assert.match(fnBody("updateLanguageUI"), /searchInput\.placeholder = isJa/);
});

test("H31: 戻る・進むでタブが切り替わり、フォーカスしていた部品が隠れたパネルに残るときは、履歴に書いておいた部品か選ばれたタブのボタンへ、選ばれていないタブのボタンに残るときは選ばれたタブのボタンへフォーカスを移す（スクロールはしない）", () => {
  // 積む前（とスクロールが止まったとき）に、フォーカスしている部品を履歴に書く
  assert.match(fnBody("saveViewInHistory"), /focus: focusKey\(document\.activeElement\)/, "フォーカスしている部品を履歴に書いていない");
  // ダッシュボードの本の行は作り直されるので、同じ行を引けるように本の slug を持たせ、書くときはそれを使う
  assert.match(fnBody("renderBookProgress"), /title\.dataset\.book = s\.book\.slug;/);
  assert.match(fnBody("focusKey"), /"book:" \+ el\.dataset\.book/);
  // タブを切り替える前に、フォーカスしている部品とそのパネル・目印を覚え、描き直したあとに settleFocus で移す
  // （データが届く前の戻る・進むも同じ）
  const apply = fnBody("applyHistoryState");
  const iPanel = apply.search(/const focused = document\.activeElement;\s*const focusPanel = panelOf\(focused\);\s*const focusedKey = focusKey\(focused\);/);
  assert.ok(iPanel >= 0 && iPanel < apply.indexOf("switchTab("), "タブを切り替える前に、フォーカスしている部品のパネルを覚えていない（切り替えたあとでは、隠れた部品から body に移っていることがある）");
  assert.equal((apply.match(/settleFocus\(view, focused, focusPanel, focusedKey\);/g) || []).length, 2, "戻る・進むで描き直したあとに、フォーカスを移していない");
  assert.match(apply, /restoreView\(view, filtersTop\);\s*settleFocus\(view, focused, focusPanel, focusedKey\);/, "スクロールの位置を戻す前にフォーカスを移している");
  // 隠れたパネルに残る → restoreFocus、作り直して外れた → restoreRebuiltFocus（H32）、タブのボタンに残る → focusSelectedTab
  const settle = fnBody("settleFocus");
  assert.match(
    settle,
    /if \(focusPanel && focusPanel\.hidden\) restoreFocus\(view\);\s*else if \(focused && !focused\.isConnected\) restoreRebuiltFocus\(focused, key, view && view\.focus\);\s*else focusSelectedTab\(\);/,
    "戻る・進むのあと、隠れたパネル・作り直して外れた部品・選ばれていないタブのボタンに残ったフォーカスを移していない"
  );
  // 移し先は、書いておいた部品が表に出ていればそれ、無ければ選ばれたタブのボタン。restoreView が戻した位置は動かさない
  const restore = fnBody("restoreFocus");
  assert.match(restore, /elementForFocusKey\(view && view\.focus\)/);
  assert.match(restore, /document\.querySelector\('\.tab-button\[aria-selected="true"\]'\)/);
  assert.match(restore, /\.focus\(\{ preventScroll: true \}\)/, "フォーカスを移すときにスクロールしている");
  // タブのボタンを押して切り替えてから戻ったときなど、フォーカスがタブのボタンにあれば、選ばれたタブのボタンへ移す
  // （選ばれていないタブのボタンに残すと、読み上げではタブが替わったことが伝わらない）
  const tabFocus = fnBody("focusSelectedTab");
  assert.match(tabFocus, /active\.classList\.contains\("tab-button"\)/);
  assert.match(tabFocus, /if \(active\.getAttribute\("aria-selected"\) === "true"\) return;/);
  assert.match(tabFocus, /document\.querySelector\('\.tab-button\[aria-selected="true"\]'\)[\s\S]*\.focus\(\{ preventScroll: true \}\)/, "タブのボタンへ移すときにスクロールしている");
});

test("H32: 一覧・バナー・ダッシュボードの本の行を作り直して、フォーカスしていた部品が外れたときは、戻る・進むなら来た履歴に書いておいた部品へ、無ければ作り直した同じ部品へ（無ければ一覧かバナーの先頭の見出しへ）フォーカスを移す。スクロールはせず、フォーカスがページの中になかったときは何もしない", () => {
  // 作り直す部品に目印を付ける：カードはツールの slug（章ごとに並べたときは章も）と部品の種類、バナーは部品の種類
  const card = fnBody("createToolCard");
  assert.match(card, /card\.dataset\.slug = tool\.slug/);
  for (const part of ["demo", "repo", "progress"]) {
    assert.match(card, new RegExp(String.raw`\.dataset\.part = "${part}";`), `カードの ${part} に目印がない`);
  }
  assert.match(fnBody("renderToolList"), /card\.dataset\.group = g\.key;/, "同じツールが複数の章に出るとき、同じ章のカードを引けない");
  const banner = fnBody("renderBookBanner");
  for (const re of [/link\.dataset\.part = "link";/, /clearBtn\.dataset\.part = "clear";/, /summary\.dataset\.part = "jump";/, /a\.dataset\.part = "jump:" \+ g\.key;/]) {
    assert.match(banner, re, "バナーの部品に目印がない");
  }
  // 目印：カードは "tool:<種類>:<章>:<slug>"、バナーは本の slug を入れた "banner:<本>:<種類>"（本が替わったら同じ部品とみなさない）
  const key = fnBody("focusKey");
  assert.match(key, /`tool:\$\{part\}:\$\{card\.dataset\.group \|\| ""\}:\$\{card\.dataset\.slug\}`/);
  assert.match(key, /`banner:\$\{filters\.book\}:\$\{part\}`/);
  // 引くときは、同じ章のカードを先に、無ければ一覧で最初に出る同じツールの同じ部品。章へ移動のリンクが畳んだ中なら開閉の見出し
  const find = fnBody("elementForFocusKey");
  assert.match(find, /if \(\(card\.dataset\.group \|\| ""\) === group\) return el;\s*if \(!other\) other = el;/);
  assert.match(find, /return details && !details\.open \? details\.querySelector\("summary"\) : el;/);
  // 戻すのは、作り直す前の部品が文書から外れ、フォーカスが body に落ちたときだけ（作り直す前からフォーカスがページの部品に
  // なかったとき、部品が残っているとき、ほかの部品へ移っているときは何もしない）。スクロールはしない
  const restore = fnBody("restoreRebuiltFocus");
  assert.match(restore, /if \(!prev \|\| prev === document\.body \|\| prev\.isConnected\) return;/);
  assert.match(restore, /if \(active && active !== document\.body\) return;/);
  // 来た履歴に書いておいた部品（savedKey）を先に、無ければ作り直した同じ部品、無ければ先頭の見出し。戻った一覧は、その履歴で
  // 見ていた位置で出るので、作り直した同じ部品は画面の外にあることがある（次の Tab で画面が大きく飛ぶ）
  assert.match(
    restore,
    /let target = savedKey \? elementForFocusKey\(savedKey\) : null;\s*target = revealFilterTarget\(target\);\s*if \(!isShown\(target\)\) target = revealFilterTarget\(elementForFocusKey\(key\)\);\s*if \(!isShown\(target\)\) target = fallbackFocusTarget\(key\);\s*if \(target\) target\.focus\(\{ preventScroll: true \}\);/,
    "作り直したときに、来た履歴に書いておいた部品を先に使っていない"
  );
  assert.match(fnBody("isShown"), /el\.isConnected && el\.getClientRects\(\)\.length > 0/);
  // 同じ部品が無いとき：バナーの部品ならバナーの書名、一覧の部品なら一覧の先頭の章の見出し（出ていなければもう一方、どちらも
  // 出ていなければ選ばれたタブのボタン）
  const fallback = fnBody("fallbackFocusTarget");
  assert.match(fallback, /document\.getElementById\("book-banner-title"\)/);
  assert.match(fallback, /document\.querySelector\("#tool-list \.book-group-heading"\)/);
  assert.match(fallback, /const order = inBanner \? \[title, heading\] : \[heading, title\];\s*return order\.find\(isShown\) \|\| document\.querySelector\('\.tab-button\[aria-selected="true"\]'\);/);
  // 見出しはフォーカスできる（tabIndex = -1）
  assert.match(banner, /h2\.id = "book-banner-title";[\s\S]*?h2\.tabIndex = -1;/);
  assert.match(fnBody("renderToolList"), /h\.className = "book-group-heading";[\s\S]*?h\.tabIndex = -1;/);
  // 戻る・進む（settleFocus。H31。来た履歴に書いておいた部品を渡す）と別のタブの進捗（refreshProgressViews。H25。履歴はないので渡さない）の
  // 両方から呼ぶ
  assert.match(fnBody("settleFocus"), /else if \(focused && !focused\.isConnected\) restoreRebuiltFocus\(focused, key, view && view\.focus\);/);
  assert.match(fnBody("refreshProgressViews"), /restoreRebuiltFocus\(focused, focusedKey\);/);
});

// ---- ヘッダーと押せる部品の大きさ ----

test("H33: ヘルプの「?」は px の幅・高さで固定せず、rem の最小の大きさと縦横の比 1 で丸を保つ（文字を大きくしても横長にならない）", () => {
  for (const r of rules.filter((x) => x.selector.split(",").some((s) => /\.help-button(?![\w-])/.test(s)))) {
    assert.doesNotMatch(r.body, /(?:^|[;\s])(?:width|height)\s*:\s*[\d.]+px/, `${r.selector} に px の幅・高さがある（文字を大きくすると横長になる）`);
  }
  // .header-controls button（詳細度 0,1,1）の padding に勝つよう、.header-controls .help-button で書く
  const help = bodyOf(".header-controls .help-button");
  assert.match(help, /min-width:\s*[\d.]+rem/);
  assert.match(help, /min-height:\s*[\d.]+rem/);
  assert.match(help, /aspect-ratio:\s*1\s*(?:;|$)/);
  assert.match(help, /(?:^|[;\s])padding:\s*0\s*(?:;|$)/);
});

test("H34: ヘッダーを固定するのは広くて高い画面だけ。狭い画面（767px まで）と低い画面（高さ 500px まで）では固定せず、止まる位置の余白（--header-h）を 0 にする。480px 未満では JA・EN・? を題字の上の行へ回す", () => {
  // 固定は #site-header の規則に書き、固定しない画面の @media がそれより後ろで static にする
  const base = cssNoComments.search(/(?:^|\n)#site-header\s*\{[^}]*position:\s*sticky/);
  assert.ok(base >= 0, "#site-header の固定（sticky）の規則がない");
  const blocks = mediaBlocks(/max-width:\s*767\.98px\),\s*\(max-height:\s*500px/);
  assert.equal(blocks.length, 1, "狭い画面と低い画面の @media (max-width: 767.98px), (max-height: 500px) が1つでない");
  const b = blocks[0];
  assert.ok(b.index > base, "固定しない画面の規則が、固定の規則より前にある（固定が勝つ）");
  assert.match(b.body, /#site-header\s*\{[^}]*position:\s*static/, "狭い画面・低い画面でヘッダーを固定したまま（一覧の見える所が2〜3割狭くなる）");
  // 止まる位置の余白は 0 にする（残すと、固定しないヘッダーの高さの分だけ、章の見出しが画面の上端から下に止まる）
  assert.match(b.body, /(?:^|\n)\s*html\s*\{[^}]*--header-h:\s*0(?:px)?\s*(?:;|\})/, "固定しない画面で --header-h を 0 にしていない");
  // ほかの所で #site-header の position を変えない
  const positions = rules.filter((r) => r.selector.split(",").map((s) => s.trim()).includes("#site-header") && /position\s*:/.test(r.body));
  assert.equal(positions.length, 2, "#site-header の position を決める規則は、固定と、固定しない画面の2つだけにする");
  // main.js も、固定していないときは 0 を書く（書いた値は CSS の @media より勝つ）。高さだけが変わって固定するかが替わったときも書き直す
  const hh = fnBody("applyHeaderHeightVar");
  assert.match(hh, /const fixed = getComputedStyle\(header\)\.position === "sticky";/);
  assert.match(hh, /setProperty\("--header-h", \(fixed \? header\.offsetHeight : 0\) \+ "px"\)/);
  assert.match(hh, /window\.addEventListener\("resize", set\)/, "画面の高さだけが変わって固定するかが替わったときに、--header-h を書き直していない");
  // 言語を切り替えたときに読んでいた位置の基準は、ヘッダーに覆われていない所の上端（固定しないヘッダーが画面の外へ出たら 0）
  assert.match(fnBody("readingTop"), /return Math\.max\(0, header\.getBoundingClientRect\(\)\.bottom\);/);
  assert.match(fnBody("captureReadingAnchor"), /const hb = readingTop\(header\);/);
  // 復元時は、移動後に画面外へ流れるヘッダーを差し引かない。実際の位置は scroll_focus.test.js の SF9 で検査する。
  // 480px 未満：JA・EN・? を題字の上の行へ回し（order: -1 と横幅いっぱい）、題字を少し小さくする
  const narrow = mediaBlocks(/max-width:\s*479\.98px/);
  assert.equal(narrow.length, 1, "@media (max-width: 479.98px) が1つでない");
  assert.match(narrow[0].body, /\.header-inner\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(narrow[0].body, /\.header-controls\s*\{[^}]*order:\s*-1[^}]*width:\s*100%/);
  const small = (narrow[0].body.match(/\.site-title\s*\{[^}]*font-size:\s*([\d.]+)rem/) || [])[1];
  const normal = (bodyOf(".site-title").match(/font-size:\s*([\d.]+)rem/) || [])[1];
  assert.ok(small && normal && Number(small) < Number(normal), "480px 未満で題字を小さくしていない");
});

test("H35c: フッターは高さの違う項目を行ごとに中央にそろえ、新着リンクは折り返しても左端をそろえる", () => {
  const footer = bodyOf(".footer-inner");
  assert.match(footer, /align-items:\s*center/);
  assert.match(footer, /flex-wrap:\s*wrap/);
  const updates = bodyOf("#updates-link");
  assert.match(updates, /min-height:\s*2\.75rem/);
  assert.doesNotMatch(updates, /margin-(?:inline-start|left):/);
});

test("H35: 狭い画面（767px まで）と指で操作する端末では、ヘッダー・タブ・カード・ダッシュボード・フッターの押せる部品を 44px（2.75rem）以上にし、「?」の丸の指定より後ろに書く。ヘルプの「×」はどの幅でも 44px", () => {
  const blocks = mediaBlocks(/max-width:\s*767\.98px\),\s*\(pointer:\s*coarse/);
  assert.equal(blocks.length, 1, "@media (max-width: 767.98px), (pointer: coarse) が1つでない（マウスで使う 768px 以上の画面は今の大きさのまま）");
  const b = blocks[0];
  const inner = cssRules(b.body);
  // Native progress selects keep readable text and a 44px target at desktop widths too.
  const progress = bodyOf(".tool-progress-select");
  assert.match(progress, /min-height:\s*2\.75rem/);
  assert.match(progress, /min-width:\s*2\.75rem/);
  assert.match(progress, /font-size:\s*1rem/);
  const minHeightOf = (sel) =>
    inner.filter((r) => r.selector.split(",").map((s) => s.trim()).includes(sel)).some((r) => /min-height:\s*2\.75rem/.test(r.body));
  for (const sel of [
    ".header-controls button",
    ".header-controls .help-button",
    ".tab-button",
    "#share-on-x",
    "#reset-all-progress",
    ".tool-footer .tool-button",
    ".footer-inner a",
    ".book-banner-link",
    ".book-progress-title"
  ]) {
    assert.ok(minHeightOf(sel), `${sel} の高さが 2.75rem（44px）以上になっていない`);
  }
  // ヘッダーの3つとカード・リンクは幅も 44px（「?」は .header-controls .help-button で書き、丸の指定に勝たせる。
  // 768px 以上の指で操作する端末では、PC幅でのボタンコンパクト化で「デモ」が 40px 幅になる）
  for (const sel of [".header-controls button", ".header-controls .help-button", ".tool-footer .tool-button"]) {
    assert.ok(
      inner.some((r) => r.selector.split(",").map((s) => s.trim()).includes(sel) && /min-width:\s*2\.75rem/.test(r.body)),
      `${sel} の幅が 2.75rem になっていない`
    );
  }
  // 「?」の丸の指定（1.75rem）より後ろにある。前にあると、同じ詳細度の丸の指定が勝って 1.75rem（28px）のまま
  const round = cssNoComments.search(/(?:^|\n)\.header-controls \.help-button\s*\{[^}]*min-width:\s*1\.75rem/);
  assert.ok(round >= 0, "「?」の丸の指定がない");
  assert.ok(b.index > round, "44px の指定が「?」の丸の指定より前にある（指で押す画面でも「?」が 28px のまま）");
  // <a> は inline-flex にして、高さを取っても文字を上下の中央に置く
  assert.ok(
    inner.some((r) => r.selector.split(",").map((s) => s.trim()).includes(".tool-footer .tool-button") && /display:\s*inline-flex/.test(r.body)),
    "カードのボタン（<a>）が inline-flex でない（文字が上に寄る）"
  );
  // マウスで使う PC 幅のカードのボタンは今の大きさのまま（PC幅でのボタンコンパクト化を残す）
  const wide = mediaBlocks(/min-width:\s*768px/).map((x) => x.body).join("\n");
  assert.match(wide, /\.tool-footer \.tool-button\s*\{[^}]*padding:\s*0\.3rem 0\.6rem/);
  // ヘルプの「×」は画面の幅にかかわらず 44px（2.75rem）
  const close = bodyOf(".modal-close");
  assert.match(close, /(?:^|[;\s])width:\s*2\.75rem/);
  assert.match(close, /(?:^|[;\s])height:\s*2\.75rem/);
});

test("H36: サイト名は「・」の後ろでだけ折り（<wbr>）、語の途中・小さい仮名や「ー」の前では折らない。タブの「学習ダッシュボード」とダッシュボードの数字も語の途中で折らない", () => {
  const ja = html.match(/<span id="site-title-ja"[^>]*>([\s\S]*?)<\/span>/);
  assert.ok(ja, "日本語のサイト名がない");
  // <wbr> は「・」の直後だけに置く（「ハッキング・<wbr>ラボ・<wbr>オンライン」）
  const parts = ja[1].split(/<wbr\s*\/?>/);
  assert.ok(parts.length >= 2, "サイト名に折ってよい位置（<wbr>）がない（狭い画面で「オンライ｜ン」と語の途中で折れる）");
  for (const s of parts.slice(0, -1)) assert.match(s, /・$/, `「・」の後ろでない所に <wbr> がある: ${ja[1]}`);
  assert.equal(parts.join(""), "ハッキング・ラボ・オンライン");
  // 区切りの間では折らない（keep-all）。小さい仮名や「ー」の前でも折らない（strict）
  const title = bodyOf(".site-title");
  assert.match(title, /word-break:\s*keep-all/);
  assert.match(title, /line-break:\s*strict/);
  // ダッシュボードの数字は「定着済み0」「（全44）」の中で折らない
  assert.match(bodyOf(".category-progress-detail"), /word-break:\s*keep-all/);
  // 360px より狭い画面ではタブの左右の余白を詰める（320px で「学習ダッシュボード」を1行に収める）
  const narrow = mediaBlocks(/max-width:\s*359\.98px/).map((b) => b.body).join("\n");
  assert.match(narrow, /\.tab-button\s*\{[^}]*padding-left:\s*0\.25rem[^}]*padding-right:\s*0\.25rem/, "360px より狭い画面で、タブの左右の余白を詰めていない");
});

test("H38: ダッシュボードの「Xで進捗をシェア」「すべて未着手にリセット」は、データが届くまで押せない（index.html で disabled、届いてダッシュボードを描いたあとに外す）", () => {
  // ?tab=dashboard で開いたときや、読み込み中にタブを押したとき、データが届く前にシェアを押すと 0 本の数で投稿の文を作ってしまう
  for (const id of ["share-on-x", "share-copy-link", "reset-all-progress"]) {
    assert.match(openTag(id), /^<button\b[^>]*\sdisabled[\s>]/, `#${id} がデータの届く前から押せる`);
  }
  const enable = fnBody("enableDashboardActions");
  assert.match(enable, /\["share-on-x", "share-copy-link", "reset-all-progress"\]/);
  assert.match(enable, /btn\.disabled = id !== "reset-all-progress" && !HSH;/);
  // 外すのは、データが届いて描いたあと（読み込みに失敗したときは外さない）
  const load = loadDataBody();
  const iEnable = load.indexOf("enableDashboardActions()");
  assert.ok(iEnable > load.indexOf("renderAll()"), "データを描く前に押せるようにしている");
  assert.ok(iEnable < load.indexOf("catch (err)"), "読み込みに失敗したときにも押せるようにしている");
  assert.equal((blankComments(mainJs).match(/enableDashboardActions\(\)/g) || []).length, 2, "押せるようにするのは loadData の1か所だけ（と宣言）");
  // 押せないあいだの見た目
  assert.match(bodyOf("#share-on-x:disabled"), /cursor:\s*not-allowed/);
  assert.match(bodyOf("#reset-all-progress:disabled"), /cursor:\s*not-allowed/);
});

// ---- 「はじめ方」の初めの開閉 ----

test("H37: 「はじめ方」の開閉は、利用者が開閉したらその形を、はじめて来た人が一覧を使い始めたら（入口・本を選ぶ・進捗を付ける）閉じた形を覚える（js/storage.js のラッパーを通す）。toggle イベントは使わない", () => {
  // 覚えるキーは js/lang.js と同じ（lang.js が描く前に読む）
  assert.match(mainJs, /const START_KEY = typeof HLOLang !== "undefined" && HLOLang\.START_KEY \? HLOLang\.START_KEY : "hlo_start_here";/);
  const setup = fnBody("setupStaticUI");
  // Only the recommendation button restores an open panel on a later visit.
  assert.match(fnBody("setupStartEntries"), /progressStore\.setItem\(START_KEY, next === "first" \? "open" : "closed"\)/);
  // toggle は JS で開閉を合わせたときにも出るので、覚えるのに使わない
  assert.doesNotMatch(blankComments(setup), /addEventListener\("toggle"/);
  // はじめて来た人が一覧を使い始めたら閉じた形を残す。利用者が開閉を選んだあと（覚えた形があるとき）は変えない
  assert.match(
    fnBody("markStartSeen"),
    /if \(progressStore\.getItem\(START_KEY\) === null\) progressStore\.setItem\(START_KEY, "closed"\);/
  );
  assert.match(fnBody("setupStartEntries"), /markStartSeen\(\)/, "Start actions remember first use");
  const book = setup.slice(setup.indexOf('bookSelect?.addEventListener("change"'));
  assert.match(book.slice(0, book.indexOf("\n  });")), /if \(e\.target\.value\) markStartSeen\(\);/, "本を選んでも残していない");
  assert.match(fnBody("renderBookProgress"), /title\.addEventListener\("click", \(e\) => \{\s*markStartSeen\(\);/, "ダッシュボードの本の行で本を選んでも残していない");
  const card = fnBody("createToolCard");
  const click = card.slice(card.indexOf('progressSelect.addEventListener("change"'));
  assert.match(click.slice(0, click.indexOf("\n  });")), /setProgress\(tool\.slug, level\);\s*markStartSeen\(\);/, "進捗を付けても残していない");
  // 開いただけ・見ただけでは残さない（開いて見せた「はじめ方」が、読む前に次から閉じてしまわない）
  assert.equal((blankComments(mainJs).match(/markStartSeen\(\)/g) || []).length, 7 + 1, "Genre, demo, starter progress and book entries plus existing book/dashboard/progress actions and declaration");
  assert.equal((blankComments(mainJs).match(/setItem\(START_KEY/g) || []).length, 3, "開閉操作、全条件の解除、初回の一覧利用時にだけ開閉を記録する");
});

test("H35b: Try later shares the action typography and keeps a square in both states", () => {
  const shared = bodyOf(".tool-footer .tool-button");
  assert.match(shared, /font-family:\s*inherit/);
  assert.match(shared, /line-height:\s*inherit/);
  const toggle = bodyOf(".tool-footer button.tool-button.tool-later-toggle");
  assert.doesNotMatch(toggle, /(?:font-size|line-height|min-height):/);
  assert.match(toggle, /flex:\s*0 1 auto/);
  assert.match(bodyOf(".tool-footer a.tool-button"), /flex:\s*1 1 auto/);

  const square = bodyOf(".tool-later-toggle::before");
  assert.match(square, /content:\s*""/);
  assert.match(square, /width:\s*1em/);
  assert.match(square, /height:\s*1em/);
  assert.match(square, /border:\s*1px solid/);
  assert.doesNotMatch(square, /visibility:\s*hidden/);
  const marked = bodyOf('.tool-later-toggle[aria-pressed="true"]::before');
  assert.match(marked, /content:\s*"✓"/);
  assert.doesNotMatch(marked, /(?:width|height|margin|padding):/);
  const forced = mediaBlocks(/forced-colors:\s*active/).map((b) => b.body).join("\n");
  assert.match(forced, /\.tool-later-toggle\[aria-pressed="true"\]::before\s*\{[^}]*color:\s*HighlightText/);
});

test("H35: 構造化データ（JSON-LD）は head に1つだけ置き、人物（IPUSIRON）とサイトを結ぶ。人物の @id はブログと同じ値にする", () => {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  assert.ok(blocks[0].index < html.indexOf("</head>"));
  const graph = JSON.parse(blocks[0][1])["@graph"];
  const person = graph.find((n) => n["@type"] === "Person");
  const site = graph.find((n) => n["@type"] === "WebSite");
  assert.equal(person["@id"], "https://akademeia.info/#person");
  assert.equal(person.name, "IPUSIRON");
  for (const url of person.sameAs) assert.equal(new URL(url).protocol, "https:", url);
  assert.ok(person.sameAs.includes("https://github.com/ipusiron"));
  assert.equal(site.url, "https://hackinglab.online/");
  assert.equal(site.author["@id"], person["@id"]);
  // 実行される内容や HTML を閉じる文字列を入れない
  assert.doesNotMatch(blocks[0][1], /<\/|<!--/);
});
