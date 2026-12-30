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
  var KEY = '頭臉眼耳鼻口嘴唇牙舌喉頸脖肩胸心肺肚腹胃腰背臀手腳腿膝踝指皮尿便血水痰屎麻癢腦咳吞活病貧';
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
  // 太籠統、單獨搜尋時看不出是哪個病的詞：不當成病名
  var GENERIC = ['嚴重', '感染', '問題', '其他', '急性', '慢性', '藥物', '疾病', '出血', '發炎', '受傷', '懷孕', '過敏', '破裂', '原因', '解便', '排尿', '咳嗽', '久站'];
  function splitNames(name) {
    // 括號裡只收短的別名（盲腸炎、小中風），說明句（「例如…」「…引起的抽搐」）不收
    var s = String(name || ''), parts = [s.replace(/[（(][^）)]*[）)]/g, '、')];
    (s.match(/[（(][^）)]*[）)]/g) || []).forEach(function (m) {
      var inner = m.slice(1, -1);
      if (/^例如|：|的/.test(inner)) return;
      inner.split(/[、，,]/).forEach(function (x) { if (x.length <= 10) parts.push(x); });
    });
    return parts.join('、').split(/[、，,／\/；;：:]|或/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function causeIndex(s) {
    if (s._causes) return s._causes;
    var out = [], pc = s.possibleCauses || {};
    function add(c) {
      if (!c || !c.name) return;
      splitNames(c.name).forEach(function (n) { var t = normalize(n); if (t.length >= 2 && GENERIC.indexOf(t) < 0) out.push({ t: t, raw: c.name }); });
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
    // 「是不是肺炎」「可能是中風嗎」→ 只留病名（normalize 已去掉「會」，所以「會不會是」剩「不是」）
    var q = normalize(query).replace(/^(是不是|不是|是否|可能|得|怕|是)+/, '').replace(/嗎$/, '');
    if (q.length < 2 || GENERIC.indexOf(q) >= 0) return [];
    var results = [];
    symptoms.forEach(function (s, order) {
      var idx = causeIndex(s), best = 0, matched = '';
      for (var i = 0; i < idx.length; i++) {
        var t = idx[i].t, sc = 0;
        if (q === t) sc = 100;
        else if (t.length >= 3 && q.indexOf(t) >= 0) sc = 85; // 「爸爸心肌梗塞」含「心肌梗塞」；兩個字太短，「腸胃炎」不等於「胃炎」
        else if (q.length >= 3 ? t.indexOf(q) >= 0 : t.slice(-q.length) === q) sc = 60; // 「梗塞」→「心肌梗塞」；兩個字只比對病名結尾
        if (sc > best) { best = sc; matched = idx[i].raw; }
      }
      if (best > 0) results.push({ symptom: s, score: best, matched: matched, order: order });
    });
    results.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    return results;
  }

  var CHILD = /^(小孩|孩子|兒童|寶寶|嬰兒)/;
  /* 緊急協助頁的段落（CPR、噎到、打 119）。只是導覽用的說法對照，不含醫療判斷。 */
  function emergencyPages(e) {
    var out = [];
    function add(sec, id, aliases) { if (sec) out.push({ url: 'emergency.html#' + id, title: sec.heading, aliases: aliases }); }
    if (!e) return out;
    var choke = ['噎到', '嗆到', '哽到', '哽塞', '異物哽塞', '東西卡喉嚨', '東西卡住喉嚨', '哈姆立克'];
    add(e.cpr, 'cpr', ['CPR', '心肺復甦術', '心肺復甦', 'AED', '電擊器', '壓胸', '沒有呼吸', '沒呼吸', '沒有心跳', '沒心跳', '急救']);
    add(e.childCpr, 'child-cpr', ['兒童CPR', '嬰兒CPR', '小孩CPR', '寶寶沒有呼吸', '小孩沒有呼吸']);
    add(e.adultChoking, 'adult-choking', choke.concat(['大人噎到', '成人噎到']));
    add(e.childChoking, 'choking', choke.concat(['小孩噎到', '寶寶噎到']));
    add(e.onThePhone, 'on-the-phone', ['119', '112', '救護車', '叫救護車', '報案']);
    return out;
  }
  /* 症狀頁與緊急頁段落一起排序。緊急頁只收明確說到的（「呼吸」不等於「沒有呼吸」）；同分時症狀頁在前。 */
  function searchAll(symptoms, emergency, query) {
    var ex = search(emergencyPages(emergency), query).filter(function (r) { return r.score >= 85; });
    return search(symptoms, query).concat(ex).sort(function (a, b) { return b.score - a.score; });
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
      // 「小孩感冒發燒」中間夾了別的字，也要找到「小孩發燒」這一頁
      if (s.bodyArea === 'child' && best < 90) {
        (s.aliases || []).forEach(function (term) {
          var t = normalize(term), m = CHILD.exec(t), rest = m && t.slice(m[0].length);
          if (rest && rest.length >= 2 && CHILD.test(q.slice(0, m[0].length)) && q.indexOf(m[0]) === 0 && q.indexOf(rest) > 0) { best = 90; matched = term; }
        });
      }
      if (best > 0) results.push({ symptom: s, score: best, matched: matched });
    });
    results.sort(function (a, b) { return b.score - a.score; });
    // 有強命中（完全相符或包含）時，捨棄弱的模糊結果，避免把「心口痛」帶到不相關的頁面
    if (results.length && results[0].score >= 85) {
      results = results.filter(function (r) { return r.score >= 85; });
    }
    return results;
  }

  var api = { normalize: normalize, search: search, searchAll: searchAll, searchCauses: searchCauses, editDistance: editDistance };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.YDSearch = api;
})(this);
