"use strict";

// Generate robots.txt, sitemap.xml and llms.txt from the same catalog as list.html.
// They tell search engines and AI crawlers where the public pages and tools are.
const SITE = "https://hackinglab.online";
const PAGES = Object.freeze(["/", "/list.html", "/discover.html", "/compare.html", "/updates.html"]);
// IndexNow key. It is public by design: the same value is served as /<key>.txt to prove ownership.
const INDEXNOW_KEY = "c6c47446fdf595007f607dce7b050441";

// Body for https://api.indexnow.org/indexnow, listing the same pages as the sitemap.
function buildIndexNow() {
  return {
    host: new URL(SITE).hostname,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`,
    urlList: PAGES.map(p => SITE + p)
  };
}

function buildRobots() {
  return ["User-agent: *", "Allow: /", "", `Sitemap: ${SITE}/sitemap.xml`, ""].join("\n");
}

function buildSitemap() {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...PAGES.map(p => `  <url><loc>${SITE}${p}</loc></url>`),
    "</urlset>", ""
  ].join("\n");
}

// Catalog text goes into Markdown link text and descriptions, so keep it on one line without link syntax.
function plain(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/[[\]()<>]/g, "").replace(/\s+/g, " ").trim();
}

function buildLlms(toolsData, booksData) {
  const tools = toolsData.tools.filter(t => t && t.hub !== false)
    .sort((a, b) => Number(a.id.slice(3)) - Number(b.id.slice(3)));
  const lines = [
    "# Hacking Lab Online（ハッキング・ラボ・オンライン）", "",
    "> IPUSIRONが「生成AIで作るセキュリティツール100／200」プロジェクトで作った、ブラウザーで試せるセキュリティ学習ツールの索引サイト。暗号・認証・Webセキュリティ・鍵開け・物理的セキュリティなどを、インストールなしで体験しながら学べる。各ツールはIPUSIRONの著書の章と対応づけてある。",
    "> A bilingual (Japanese/English) hub of browser-based security learning tools built by IPUSIRON, a Japanese author of security technology books. Each tool runs in the browser without installation and is mapped to chapters of the author's books.", "",
    "## Pages", "",
    `- [Home](${SITE}/): 検索・絞り込み・進捗の記録ができるツール一覧 / Searchable tool catalog with progress tracking`,
    `- [Tool list without JavaScript](${SITE}/list.html): 全ツールと書籍ごとの対応表 / All tools and their book chapters`,
    `- [Discover](${SITE}/discover.html): はじめての3本 / Three tools to start with`,
    `- [QR codes and barcodes](${SITE}/compare.html) — 一部を隠して読み比べる / Compare partially covered codes`,
    `- [Updates](${SITE}/updates.html): 追加と更新の記録 / Site updates`, "",
    "## Author", "",
    "- IPUSIRON: セキュリティ技術書作家。著書に『ハッキング・ラボのつくりかた』『暗号技術のすべて』『ハッカーの学校 鍵開けの教科書』など / Author of Japanese security books",
    "- [Blog: Security Akademeia](https://akademeia.info/)",
    "- [GitHub](https://github.com/ipusiron)", "",
    "## Books and projects", ""
  ];
  for (const book of booksData.books) {
    lines.push(`- [${plain(book.title_ja)}](${book.url}): ツール一覧 / Tools: ${SITE}/list.html#sl-book-${book.slug}`);
  }
  lines.push("", "## Tools", "");
  for (const tool of tools) {
    const url = tool.demo_url || tool.repo_url;
    const summary = [plain(tool.subtitle_ja), plain(tool.subtitle_en)].filter(Boolean).join(" / ");
    lines.push(`- [Day${tool.id.slice(3)} ${plain(tool.title)}](${url})${summary ? `: ${summary}` : ""}`);
  }
  lines.push("");
  return lines.join("\n");
}

module.exports = { SITE, PAGES, INDEXNOW_KEY, buildIndexNow, buildRobots, buildSitemap, buildLlms, plain };
