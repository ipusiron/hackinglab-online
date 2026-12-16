// js/search.js
//
// キーワード検索の純関数（DOM 非依存）。
// ブラウザーでは IIFE で globalThis.HLOSearch に公開し、Node のテストでは module.exports から読む。
// ここにはロジックだけを置き、検索欄の処理と一覧の描画は js/main.js が行う。
//
// - 全角と半角（英数字・空白・カタカナ）と、大文字と小文字をそろえて比べる（NFKC と小文字化）
// - 前後の空白を除き、空白（全角の空白を含む）で区切った語を、すべて含むツールを出す
// - Day 番号の語（「Day12」「day 12」「Day012」）は3桁にそろえ、その番号のツールだけに当てる
// - 探す対象は、id・題名・副題・説明・タグと、カードに出すカテゴリー名（categories.json の日英の名前と、表記ゆれ用の別名）

(function (root) {
  "use strict";

  // Tool-specific vocabulary, kept separate from category aliases. IDs are
  // stable catalog references; aliases never expand to every tool in a category.
  var TOOL_ALIASES = Object.freeze({
    // Route safety-evaluation wording to strength scoring, not a safety guarantee.
    day001: ["パスワードの強さ", "パスワードの安全性を評価"],
    day007: ["写真", "撮影場所", "GPS情報", "位置情報を消す", "photo", "geotag", "metadata removal"],
    day023: ["不可視文字", "ゼロ幅文字", "ホモグリフ", "同形異字", "文字が一致しない", "文字列が一致しない"],
    day033: ["コピー", "貼り付け", "書き換え", "コピペ", "copy", "clipboard rewriting", "clipboard hijacking"],
    day039: ["追跡情報", "追跡パラメーター", "削除", "tracking removal", "clean link"],
    day040: ["ファイルの中身", "拡張子の確認", "ファイル形式", "不一致", "食い違い", "食い違う", "file type", "file contents", "extension check"],
    day075: ["画像認証", "文字認証", "キャプチャ認証", "カプチャ"],
    day077: ["フィンガープリント", "フィンガープリンティング", "ブラウザ指紋", "ブラウザフィンガープリント"],
    day087: ["鍵の貸し借り", "鍵の貸出", "鍵の返却", "貸出台帳", "key lending", "key borrowing", "key checkout"]
  });

  // New purpose phrases require every phrase term in the query. This keeps
  // "comparison" from combining on its own with the Forensics category's
  // "Image Analysis" alias. Existing catalog and alias words remain searchable.
  // The inspector's A/B comparison checks whether text strings match.
  var TOOL_PHRASES = Object.freeze({
    day023: ["文字列比較", "文字列 比較", "文字列を比較", "文字の比較", "Unicode 比較",
      "text comparison", "string comparison", "compare two strings", "compare strings", "WeirdString comparison"]
  });

  // These exact catalog sentences name unsupported uses. Exclude them only
  // from the named tool's search description, never from displayed metadata.
  // This is not general negation parsing; changed descriptions remain searchable.
  var DESCRIPTION_EXCLUSIONS = Object.freeze({
    day075: {
      description_ja: "人やOCRの読み取り成功率は測定しません。",
      description_en: "Does not measure human or OCR reading success."
    },
    day089: {
      description_ja: "パスワードの強度や人物の特定には使えません。",
      description_en: "Not a password strength or identity assessment."
    }
  });

  // 全角の英数字・空白と半角のカタカナを NFKC でそろえ、小文字にする。
  function normalize(s) {
    var t = String(s == null ? "" : s);
    if (typeof t.normalize === "function") t = t.normalize("NFKC");
    return t.toLowerCase();
  }

  // 正規化した語が Day 番号（「day」＋数字）なら、3桁にそろえた「day012」の形を返す。そうでなければ null。
  // 数字が0だけの語（「Day050」を打ち始めた途中の「day0」「day00」）は Day 番号として扱わず、ほかの語と同じく
  // 部分一致で探す（0番のツールはないので、そろえると打つ途中で一覧が0件になる）。
  function dayTerm(term) {
    var m = /^day(\d+)$/.exec(term);
    if (!m || !/[1-9]/.test(m[1])) return null;
    var n = String(parseInt(m[1], 10));
    return "day" + (n.length < 3 ? ("000" + n).slice(-3) : n);
  }

  // 検索欄の値を、検索語の配列にする（正規化して空白で分け、空の語は捨てる）。
  // 「Day 12」のように Day と数字のあいだにある空白は詰めて1語にし、Day 番号の語は3桁にそろえる。
  function parseQuery(raw) {
    var s = normalize(raw).replace(/\bday\s+(?=\d)/g, "day");
    var parts = s.split(/\s+/);
    var terms = [];
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      terms.push(dayTerm(parts[i]) || parts[i]);
    }
    return terms;
  }

  // id -> カテゴリー（categories.json の1件）の索引をつくる。
  function categoryIndex(categories) {
    var map = Object.create(null);
    if (!Array.isArray(categories)) return map;
    for (var i = 0; i < categories.length; i++) {
      var c = categories[i];
      if (c && typeof c.id === "string") map[c.id] = c;
    }
    return map;
  }

  function searchDescription(tool, toolId, field) {
    var text = tool[field];
    var excluded = Object.prototype.hasOwnProperty.call(DESCRIPTION_EXCLUSIONS, toolId)
      ? DESCRIPTION_EXCLUSIONS[toolId][field] : "";
    return excluded && typeof text === "string" ? text.split(excluded).join("\n") : text;
  }

  // 1本のツールの検索用の項目（正規化した id と、探す対象をつないだ文字列）。
  // カテゴリーは category_ids から引いた categories.json の日英の名前と、表記ゆれ用の別名（aliases_ja・aliases_en。
  // 「デジタルフォレンジック」「クラシカル暗号」など）を入れる。README にだけ書かれていてカードに出ない名前は入れない。
  function buildEntry(tool, catIndex) {
    var t = tool || {};
    var toolId = normalize(t.id);
    var parts = [t.id, t.title, t.subtitle_ja, t.subtitle_en,
      searchDescription(t, toolId, "description_ja"), searchDescription(t, toolId, "description_en")];
    if (Object.prototype.hasOwnProperty.call(TOOL_ALIASES, toolId)) parts = parts.concat(TOOL_ALIASES[toolId]);
    var i;
    if (Array.isArray(t.tags)) parts = parts.concat(t.tags);
    var coreLength = parts.length;
    var ids = Array.isArray(t.category_ids) ? t.category_ids : [];
    for (i = 0; i < ids.length; i++) {
      var c = catIndex ? catIndex[ids[i]] : null;
      if (!c) continue;
      parts.push(c.ja, c.en);
      if (Array.isArray(c.aliases_ja)) parts = parts.concat(c.aliases_ja);
      if (Array.isArray(c.aliases_en)) parts = parts.concat(c.aliases_en);
    }
    var kept = [], core = [];
    for (i = 0; i < parts.length; i++) {
      if (parts[i] != null && parts[i] !== "") {
        var value = String(parts[i]);
        kept.push(value);
        if (i < coreLength) core.push(value);
      }
    }
    // 項目の境目は改行にする。検索語は空白を含まないので、2つの項目をまたいで当たることはない
    var entry = { id: normalize(t.id), text: normalize(kept.join("\n")) };
    // Keep the full search text unchanged. Only entries with category wording
    // need the optional intrinsic text used to explain a match.
    if (kept.length > core.length) entry.coreText = normalize(core.join("\n"));
    if (Object.prototype.hasOwnProperty.call(TOOL_PHRASES, toolId)) {
      entry.phrases = TOOL_PHRASES[toolId].map(parseQuery);
    }
    return entry;
  }

  // entry（buildEntry の結果）が、terms（parseQuery の結果）の語をすべて含むか（語がなければ true）。
  // Day 番号の語は、その番号のツールにだけ当てる（「Day12」で Day120〜Day127 や、説明に Day012 と書いた
  // ほかのツールを出さない）。
  function matches(entry, terms) {
    if (!terms || !terms.length) return true;
    if (!entry) return false;
    var text = entry.text;
    var phrases = entry.phrases || [];
    for (var p = 0; p < phrases.length; p++) {
      var phrase = phrases[p];
      if (phrase.every(function (term) { return terms.indexOf(term) !== -1; })) {
        text += "\n" + phrase.join("\n");
      }
    }
    for (var i = 0; i < terms.length; i++) {
      var day = dayTerm(terms[i]);
      if (day) {
        if (entry.id !== day) return false;
      } else if (text.indexOf(terms[i]) === -1) {
        return false;
      }
    }
    return true;
  }

  // Explain an existing match; this never changes which entries match. Reuse
  // matches so exact Day terms and activated purpose phrases stay identical.
  // Older entries without coreText cannot identify the source of their words.
  function usesCategory(entry, terms) {
    if (!terms || !terms.length || !entry || typeof entry.coreText !== "string") return false;
    return matches(entry, terms) && !matches({
      id: entry.id, text: entry.coreText, phrases: entry.phrases
    }, terms);
  }

  // A suggestion is a verified search the reader can choose to run. These
  // cues never enter the search index or change ordinary AND / Day matches.
  // Require both a subject and a purpose, and avoid promising nearby features.
  var PURPOSES = [
    ["day007", "位置情報を消す", "metadata removal",
      /写真|画像|撮影|カメラ|スマホ|スマートフォン|\b(?:photo\w*|picture\w*|image\w*|jpeg|jpg|selfie\w*)\b|exif/,
      /位置情報|撮影地|撮影場所|撮った場所|どこで撮|緯度|経度|gps|メタデータ|個人情報|exif|geotag|location|metadata|coordinates|where.{0,24}taken/,
      /地図|復元|追加したい|書き換|偽装|追跡|顔を|地名を当て|recover|spoof|\bmap\b/],
    ["day023", "不可視文字", "WeirdString",
      /文字|テキスト|文章|名前|ユーザ|空白|コピペ|コピー|貼り付|スペース|unicode|\b(?:texts?|strings?|characters?|letters?|whitespace|spaces?|names?|pasted?|copies|copied|words?)\b/,
      /見えな|見えず|同じに見|そっくり|紛らわし|似てい|一致しな|不一致|違[いうっ]|差分|ゼロ幅|不可視|余計な|文字数が|空白が|隠れ|同じ.{0,8}見え|見た目.{0,6}同じ|異なる|合わな|invisible|hidden|zero[ -]?width|look[ -]?alike|identical|same|don.t match|mismatch|differ|confusable|extra spaces?/,
      /文字化け|翻訳|フォント|音声|画像内|文字起こし|認識|ocr\b|translate|fonts?|\bdocument files?\b/],
    ["day021", "画像 比較", "compare images",
      /画像|写真|スクショ|スクリーンショット|静止画|\b(?:images?|photos?|pictures?|screenshots?|pngs?|jpe?gs?)\b/,
      /比べ|くらべ|比較|差分|違い|違う|ちがい|間違い探し|異なる|見比|変わっ|変わり|変化|変更箇所|違って|差が|compar|diff|changed|spot the|side by side|identical|same image/,
      /解像度|ファイルサイズ|位置情報|画質|圧縮|似た画像を探|顔認証|file size|resolution|compression|quality|metadata/],
    ["day131", "結び目", "ropework",
      /ロープ|ひも|紐|結び目|縄|もやい|本結び|\b(?:ropes?|knots?|cords?|strings?|bowline)\b/,
      /結[びぶん]|むす[びぶん]|交[差わ]|上下|上を|下を|通し方|ほど[くけ]|クロス|\b(?:tie|tying|knots?|cross\w*|over|under|weave)\b/,
      /速度|速さ|時速|海里|ノット|\b(?:mph|kmh|speed|miles?|knots? per|knots? to|nautical)\b|靴|ネクタイ|リボン|耐荷重|強度|命綱|安全性|救助|登山|耐え|load|strength|climb|rescue|shoelace/],
    ["day039", "追跡情報", "tracking removal",
      /リンク|url|アドレス|\blinks?\b/,
      /追跡|余計な|トラッキング|不要な|広告用|パラメータ|utm|tracking|trackers?/,
      /短縮|行き先|展開|短く|生成|shorten|expand|destination/],
    ["day040", "ファイル形式", "MagicSign",
      /ファイル|拡張子|\bfiles?\b/,
      /拡張子|形式|本当の種類|中身|先頭バイト|シグネチャ|magic (?:bytes|numbers?)|extension|file type|file format|signature/,
      /変換|修復|復元|改名|名前を変|圧縮|ウイルス|convert|repair|recover|rename|virus/],
    ["day001", "パスワードの強さ", "Password Checker",
      /パスワード|パスフレーズ|passwords?|passphrases?/,
      /強[度さ弱い]|弱[いさ]|安全[か性なだで]|頑丈|強固|strong|strength|\bweak\b|how safe/,
      /生成|作り|漏[え洩れ]|流出|使い回|忘れ|generate|creat|leak|breach|forgot/],
    ["day077", "ブラウザ指紋", "Browser Fingerprint Mirror",
      /ブラウザ|サイト|ウェブ|web|browser/,
      /指紋|フィンガープリント|何が[見わ分]|どこまで.{0,12}[わ分見]|情報が[見伝]|fingerprint|what.{0,30}(?:see|reveal|know|collect)/,
      /消し|隠し|防ぎ|偽装|変更|hide|block|prevent|spoof/],
    ["day102", "QRコード 耐性", "QRCrashTest",
      /qr|二次元コード/,
      /隠[しすれ]|汚[れしす]|欠け|落書き|破損|どこまで|つぶ[すれ]|塗り|誤り訂正|damag|partially|cover|obscur|scratch|error correction/,
      /復元|修復|直し|復旧|repair|recover|restore/]
  ];

  function suggestQueries(raw, lang) {
    var q = normalize(raw).trim();
    if (!q || q.length > 180 || /day\s*\d|https?:\/\/|[\r\n]/.test(q)) return [];
    // Adding metadata or trackers is the reverse of the offered action.
    var adding = /付与|付けた|つけた|埋め?込|追加|書き込|記入|登録|\b(?:add|adding|insert|write|set|create|embed|attach|append)\b/.test(q);
    return PURPOSES.filter(function (rule) {
      if (adding && (rule[0] === "day007" || rule[0] === "day039")) return false;
      return rule[3].test(q) && rule[4].test(q) && !rule[5].test(q);
    }).map(function (rule) {
      var query = lang === "en" ? rule[2] : rule[1];
      if (rule[0] === "day007" && !/消[しす]|外[しす]|削除|除去|除く|取り除|remov|clear|strip|eras|delet/.test(q)) {
        query = lang === "en" ? "Exif GPS" : "画像Exifチェッカー";
      }
      return { id: rule[0], query: query };
    });
  }

  var api = {
    suggestQueries: suggestQueries,
    normalize: normalize,
    dayTerm: dayTerm,
    parseQuery: parseQuery,
    categoryIndex: categoryIndex,
    buildEntry: buildEntry,
    matches: matches,
    usesCategory: usesCategory
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HLOSearch = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
