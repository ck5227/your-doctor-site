/* 症狀搜尋：同義詞、簡繁、贅字與一字之差的容錯；另可依疾病名找出提到它的症狀頁。不做診斷推測。
   瀏覽器與 Node 測試共用。 */
(function (root) {
  'use strict';

  // 常見簡體字 → 繁體（僅限症狀相關字）
  var S2T = { '头': '頭', '发': '發', '烧': '燒', '难': '難', '闷': '悶', '气': '氣', '热': '熱', '脑': '腦', '晕': '暈', '胀': '脹', '压': '壓', '迫': '迫', '紧': '緊', '呕': '嘔', '吐': '吐', '腹': '腹', '泻': '瀉', '肤': '膚', '颈': '頸', '脏': '臟', '疼': '疼', '冷': '冷', '体': '體', '温': '溫', '咙': '嚨', '喉': '喉', '过': '過', '呼': '呼', '吸': '吸', '阳': '陽', '穴': '穴', '后': '後', '脐': '臍', '绞': '絞', '刺': '刺', '灼': '灼', '觉': '覺', '点': '點', '这': '這', '个': '個', '还': '還' };

  // 口語贅字：比對前移除（長的放前面）
  var FILLERS = ['有一點', '有點', '一點', '一直', '覺得', '感覺', '好像', '非常', '真的', '突然', '我的', '很', '好', '超', '我', '的', '了', '啊', '呀', '耶', '會'];

  function normalize(s) {
    if (!s) return '';
    s = String(s).normalize('NFKC').toLowerCase();
    var out = '';
    for (var i = 0; i < s.length; i++) { var c = s[i]; out += S2T[c] || c; }
    out = out.replace(/臺/g, '台').replace(/痲/g, '麻');
    out = out.replace(/[\s　.,，。、!！?？:：;；~～\-_/\\()（）「」『』"'`]+/g, '');
    for (var j = 0; j < FILLERS.length; j++) out = out.split(FILLERS[j]).join('');
    return out;
  }

  function editDistance(a, b) {
    var m = a.length, n = b.length;
    if (Math.abs(m - n) > 1) return 99;
    var prev = [], cur = [];
    for (var j = 0; j <= n; j++) prev[j] = j;
    for (var i = 1; i <= m; i++) {
      cur = [i];
      for (var k = 1; k <= n; k++) {
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  // 身體部位與分泌物的字：錯一個字就是不同的症狀（脖子痛≠肚子痛、流鼻水≠流鼻血），不當成錯字容錯
  var KEY = '頭臉眼耳鼻口嘴唇牙舌喉頸脖肩胸心肺肚腹胃腰背臀手腳腿膝踝指皮尿便血水痰屎麻癢';
  function keyCharDiffers(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i] && (KEY.indexOf(a[i]) >= 0 || KEY.indexOf(b[i]) >= 0)) return true;
    }
    return false;
  }

  function scoreTerm(q, term) {
    var t = normalize(term);
    if (!t) return 0;
    if (q === t) return 100;
    if (t.length >= 2 && q.indexOf(t) >= 0) return 85;          // 「我胸口悶好幾天」含「胸口悶」
    if (t.length === 1 && q.indexOf(t) >= 0 && q.length <= 3) return 70; // 「好喘」→「喘」
    if (q.length >= 2 && t.indexOf(q) >= 0) return 60;          // 「胸口」→「胸口悶」
    if (q.length >= 3 && t.length >= 3 && editDistance(q, t) === 1 && !keyCharDiffers(q, t)) return 50; // 一字之差
    return 0;
  }

  // 疾病名索引：各症狀頁「可能的原因」列出的名稱。
  // 口語說法（標題、同義詞）由 search() 負責，查不到就回傳空結果、不猜測；
  // searchCauses() 另外回答「哪些症狀頁的可能原因提到這個病名」，例如「心肌梗塞」「盲腸炎」。
  // 這是名稱比對，不是診斷推測；畫面上要和症狀搜尋結果分開顯示。
  function splitNames(name) {
    return String(name || '').split(/[（）()、，,／\/；;：:]|或/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function causeIndex(s) {
    if (s._causes) return s._causes;
    var out = [], pc = s.possibleCauses || {};
    function add(c) {
      if (!c || !c.name) return;
      splitNames(c.name).forEach(function (n) { var t = normalize(n); if (t.length >= 2) out.push({ t: t, raw: c.name }); });
    }
    (pc.ruleOutFirst || []).forEach(add);
    (pc.otherCommon || []).forEach(add);
    (pc.byLocation || []).forEach(function (r) { (r.causes || []).forEach(add); });
    try { Object.defineProperty(s, '_causes', { value: out, enumerable: false }); } catch (e) { /* 凍結的物件：不快取 */ }
    return out;
  }
  /**
   * @returns {Array<{symptom, score, matched}>} 可能原因名稱提到查詢字的症狀頁（matched 是該原因的完整名稱）
   */
  function searchCauses(symptoms, query) {
    var q = normalize(query);
    if (q.length < 2) return [];
    var results = [];
    symptoms.forEach(function (s, order) {
      var idx = causeIndex(s), best = 0, matched = '';
      for (var i = 0; i < idx.length; i++) {
        var t = idx[i].t, sc = 0;
        if (q === t) sc = 100;
        else if (q.indexOf(t) >= 0) sc = 85;      // 「是不是心肌梗塞」含「心肌梗塞」
        else if (t.indexOf(q) >= 0) sc = 60;      // 「梗塞」→「心肌梗塞」
        if (sc > best) { best = sc; matched = idx[i].raw; }
      }
      if (best > 0) results.push({ symptom: s, score: best, matched: matched, order: order });
    });
    results.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    return results;
  }

  /**
   * @param {Array} symptoms 每筆至少有 slug、title、aliases
   * @param {string} query 使用者輸入
   * @returns {Array<{symptom, score, matched}>} 依分數排序；有明確命中時不附帶模糊結果
   */
  function search(symptoms, query) {
    var q = normalize(query);
    if (!q) return [];
    var results = [];
    symptoms.forEach(function (s) {
      var best = 0, matched = '';
      [s.title].concat(s.aliases || []).forEach(function (term) {
        var sc = scoreTerm(q, term);
        if (sc > best) { best = sc; matched = term; }
      });
      if (best > 0) results.push({ symptom: s, score: best, matched: matched });
    });
    results.sort(function (a, b) { return b.score - a.score; });
    // 有強命中（完全相符或包含）時，捨棄弱的模糊結果，避免把「心口痛」帶到不相關的頁面
    if (results.length && results[0].score >= 85) {
      results = results.filter(function (r) { return r.score >= 85; });
    }
    return results;
  }

  var api = { normalize: normalize, search: search, searchCauses: searchCauses, editDistance: editDistance };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.YDSearch = api;
})(this);
