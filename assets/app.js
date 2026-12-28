// ============================================================
// app.js —— 思途 · 习思想刷题
// 原生 ES 模块，无依赖；数据只存本机 localStorage
// ============================================================
import * as L from './core/logic.js';
import { loadState, saveState, importState, exportState } from './core/store.js';

var bank = null;
var recite = null;
var state = L.defaultState();
var qMap = new Map();
var qOrder = new Map();
var chapterOrder = [];
var deferredPrompt = null;
var storageOk = true;
var toastTimer = null;
var ui = {
  view: 'home',
  bankFilter: { chapter: 'all', type: 'all', status: 'all', search: '' },
  bankPage: 1,
  wrongTab: 'wrong',
  study: null,
  summary: null,
  sheet: null
};

var VIEWS = ['home', 'bank', 'wrong', 'stats', 'me'];

// ---------- 小工具 ----------
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function nl2br(s) { return esc(s).split('\n').join('<br>'); }
function chapterName(name) { return String(name || '').split(' + ').join('·'); }
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function typeBadge(q) {
  return '<span class="badge type-' + q.type + '">' + L.TYPE_NAME[q.type] + '</span>';
}
function isStandalone() {
  try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (e) { return false; }
}
function urlForView(view) {
  var u = new URL(location.href);
  u.searchParams.set('view', view);
  return u.pathname + u.search + u.hash;
}
function readView() {
  var v = new URLSearchParams(location.search).get('view');
  return VIEWS.indexOf(v) >= 0 ? v : 'home';
}
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme === 'dark' ? 'dark' : 'light');
}
function save() {
  var ok = saveState(state);
  if (!ok) storageOk = false;
  return ok;
}
function toast(text) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); el.hidden = true; }, 2200);
}
function answerText(q) {
  if (q.type === 'short') return '见参考答案';
  if (q.type === 'judge') return q.answer === '√' ? '正确' : '错误';
  return q.answer.split('').map(function (ch) {
    var i = ch.charCodeAt(0) - 65;
    return ch + '. ' + (q.options[i] || '');
  }).join('；');
}
function answerLineHtml(q) {
  return '<div class="answer-line"><span>正确答案</span>' + esc(answerText(q)) + '</div>';
}
function filterTitle(f) {
  var parts = [];
  if (f.chapter !== 'all') parts.push(chapterName(f.chapter));
  if (f.type !== 'all') parts.push(L.TYPE_LABEL[f.type]);
  if (f.status === 'unseen') parts.push('未做');
  else if (f.status === 'wrong') parts.push('错题');
  else if (f.status === 'fav') parts.push('收藏');
  if (f.search && f.search.trim()) parts.push('搜索“' + f.search.trim() + '”');
  return parts.length ? '题库 · ' + parts.join(' · ') : '全部题目';
}

// ---------- 启动 ----------
function fetchJson(url) {
  return fetch(url, { cache: 'no-cache' }).then(function (res) {
    if (!res.ok) throw new Error('加载失败：' + url);
    return res.json();
  });
}

async function boot() {
  state = loadState();
  applyTheme();
  bindGlobal();
  try {
    var results = await Promise.all([
      fetchJson('./data/bank.json'),
      fetchJson('./data/recite.json').catch(function () { return null; })
    ]);
    bank = results[0];
    recite = results[1];
    if (!bank || !Array.isArray(bank.questions) || !bank.questions.length) throw new Error('题库为空');
    bank.questions.forEach(function (q, i) {
      qMap.set(q.id, q);
      qOrder.set(q.id, i);
    });
    chapterOrder = (bank.chapters || []).map(function (c) { return c.name; });
    if (state.session) {
      state.session = L.refreshSession(state.session, qMap);
      if (!state.session) save();
    }
    ui.view = readView();
    history.replaceState({ view: ui.view }, '', location.href);
    document.getElementById('boot').hidden = true;
    document.getElementById('main').hidden = false;
    document.getElementById('tabbar').hidden = false;
    render();
    document.documentElement.dataset.appReady = '1';
    registerSW();
  } catch (err) {
    bootError(err);
  }
}

function bootError(err) {
  var boot = document.getElementById('boot');
  if (!boot) return;
  boot.innerHTML = '<div class="boot-logo">思</div>' +
    '<div class="boot-text">打开失败</div>' +
    '<div class="boot-error">' + esc(err && err.message ? err.message : '未知错误') + '</div>' +
    '<div class="boot-hint">请确认网络可用；如果直接双击本地 index.html，请先用本地服务器打开。</div>' +
    '<button type="button" class="btn primary" id="boot-retry">重试</button>';
  var btn = document.getElementById('boot-retry');
  if (btn) btn.addEventListener('click', function () { location.reload(); });
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').catch(function () { /* 离线增强失败不影响在线使用 */ });
}

// ---------- 事件 ----------
function bindGlobal() {
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  window.addEventListener('popstate', onPop);
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    if (ui.view === 'me') render();
  });
}

function onClick(e) {
  var t = e.target.closest('[data-view],[data-quick],[data-chapter],[data-act]');
  if (!t) return;
  if (t.dataset.view) { switchView(t.dataset.view); return; }
  if (t.dataset.quick) { handleQuick(t.dataset.quick); return; }
  if (t.dataset.chapter) { startChapter(t.dataset.chapter); return; }
  if (t.dataset.act) handleAction(t.dataset.act, t);
}

function onInput(e) {
  if (e.target && e.target.id === 'bank-search') {
    ui.bankFilter.search = e.target.value;
    ui.bankPage = 1;
    renderBankResults();
  }
}

function onChange(e) {
  var t = e.target;
  if (!t) return;
  if (t.dataset && t.dataset.bankFilter) {
    ui.bankFilter[t.dataset.bankFilter] = t.value;
    ui.bankPage = 1;
    renderBank();
    return;
  }
  if (t.dataset && t.dataset.setting === 'examDate') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) {
      toast('请选择有效的考试日期');
      t.value = state.settings.examDate;
      return;
    }
    state.settings.examDate = t.value;
    save();
    render();
    return;
  }
  if (t.dataset && t.dataset.setting === 'theme') {
    state.settings.theme = t.checked ? 'dark' : 'light';
    applyTheme();
    save();
    render();
    return;
  }
  if (t.id === 'import-file') {
    var file = t.files && t.files[0];
    t.value = '';
    if (file) handleImportFile(file);
  }
}

function onKey(e) {
  if (e.key !== 'Escape') return;
  if (ui.sheet) { closeSheet(); return; }
  if (isStudyOpen()) requestCloseStudy();
}

function onPop() {
  if (ui.sheet) closeSheet();
  if (isStudyOpen()) closeStudyUI();
  ui.view = readView();
  render();
  window.scrollTo(0, 0);
}

function switchView(view, push) {
  if (VIEWS.indexOf(view) < 0 || isStudyOpen()) return;
  if (ui.view === view) { render(); return; }
  ui.view = view;
  if (push !== false) history.pushState({ view: view }, '', urlForView(view));
  render();
  window.scrollTo(0, 0);
}

// ---------- 全局渲染 ----------
function render() {
  if (!bank) return;
  var main = document.getElementById('main');
  var html = '';
  if (ui.view === 'home') html = renderHome();
  else if (ui.view === 'bank') html = renderBank();
  else if (ui.view === 'wrong') html = renderWrong();
  else if (ui.view === 'stats') html = renderStats();
  else html = renderMe();
  main.innerHTML = html;
  $$('.tab').forEach(function (b) {
    var on = b.dataset.view === ui.view;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (ui.view === 'bank') renderBankResults();
}

function renderHome() {
  var s = L.statsFor(bank, state);
  var session = state.session;
  var primaryTitle = session ? '继续刷题' : '开始刷题';
  var primarySub = session
    ? (session.title + ' · 第 ' + (session.index + 1) + ' / ' + session.ids.length + ' 题')
    : (s.unseen > 0 ? '未做 ' + s.unseen + ' 题 · 按章节顺序' : '全部 ' + s.total + ' 题');
  var pct = Math.min(100, s.dailyGoal ? Math.round(s.today.answered / s.dailyGoal * 100) : 0);
  var html = '<div class="view home-view">';
  html += '<header class="home-head">' +
    '<div class="brand"><div class="brand-mark">思</div><div><div class="brand-name">思途</div><div class="brand-sub">习思想刷题</div></div></div>' +
    '<button type="button" class="streak-pill" data-view="stats" aria-label="查看统计">' +
    (s.streak > 0 ? '连续 ' + s.streak + ' 天' : '今天开始') + '</button>' +
    '</header>';
  html += '<section class="exam-card">' +
    '<div class="exam-main">' +
    '<span class="eyebrow">' + (s.examIn === null ? '考试倒计时' : s.examIn === 0 ? '考试日' : s.examIn > 0 ? '距离考试' : '考试状态') + '</span>' +
    '<div class="exam-days">' +
    (s.examIn === null ? '<b>—</b>' : s.examIn > 0 ? '<b>' + s.examIn + '</b><span>天</span>' : s.examIn === 0 ? '<b class="exam-today">今天</b><span>考试</span>' : '<b class="exam-over">已结束</b>') +
    '</div>' +
    '<div class="exam-date">' + esc(L.keyLabel(s.examDate)) + '</div>' +
    '</div>' +
    '<div class="goal-ring" style="--p:' + pct + '"><div class="goal-inner"><b>' + s.today.answered + '</b><span>今日 / ' + s.dailyGoal + '</span></div></div>' +
    '</section>';
  html += '<button type="button" class="btn primary main-cta" data-act="primary">' +
    '<span class="cta-play">▶</span>' +
    '<span class="cta-text"><b>' + primaryTitle + '</b><small>' + esc(primarySub) + '</small></span>' +
    '<span class="cta-arrow">→</span>' +
    '</button>';
  html += '<div class="quick-grid">';
  html += quickCard('multi', '多', '多选专项', bank.counts.multi + ' 题 · 拉开差距', 'ico-red');
  html += quickCard('random', '随', '随机 20 题', '单选 / 多选 / 判断', 'ico-blue');
  html += quickCard('short', '简', '简答 / 论述', bank.counts.short + ' 题 · 背关键词', 'ico-green');
  html += quickCard('wrong', '错', '错题重刷', s.wrongCount + ' 题 · 连对两次移出', 'ico-amber');
  html += '</div>';
  html += '<button type="button" class="recite-banner" data-act="recite">' +
    '<span class="recite-badge">背</span>' +
    '<span class="recite-copy"><b>必背清单</b><small>两个确立、五位一体、四个全面……考前 10 分钟过一遍</small></span>' +
    '<span class="arrow">→</span>' +
    '</button>';
  html += '<section class="section">' +
    '<div class="section-head"><div><h2>章节练习</h2><p>' + chapterOrder.length + ' 个章节 · 共 ' + s.total + ' 题</p></div></div>' +
    '<div class="chapter-list">' + chapterRows(s.chapters) + '</div>' +
    '</section>';
  html += '</div>';
  return html;
}

function quickCard(kind, glyph, title, sub, cls) {
  return '<button type="button" class="quick-card" data-quick="' + kind + '">' +
    '<span class="quick-ico ' + cls + '">' + glyph + '</span>' +
    '<span class="quick-copy"><b>' + title + '</b><small>' + esc(sub) + '</small></span>' +
    '</button>';
}

function chapterRows(chapters) {
  var html = '';
  chapters.forEach(function (c, i) {
    var pct = c.total ? Math.round(c.done / c.total * 100) : 0;
    html += '<button type="button" class="chapter-row" data-chapter="' + esc(c.name) + '">' +
      '<span class="chapter-idx">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span>' +
      '<span class="chapter-main"><span class="chapter-title">' + esc(chapterName(c.name)) + '</span>' +
      '<span class="chapter-bar"><i style="width:' + pct + '%"></i></span></span>' +
      '<span class="chapter-count">' + c.done + ' / ' + c.total + '</span>' +
      '<span class="chapter-arrow">›</span>' +
      '</button>';
  });
  return html;
}

// ---------- 首页动作 ----------
function primaryAction() {
  if (state.session) { resumeSession(); return; }
  var unseen = bank.questions.filter(function (q) { return !state.history[q.id]; });
  var ids = (unseen.length ? unseen : bank.questions).map(function (q) { return q.id; });
  startSession(ids, unseen.length ? '未做优先' : '全部题目', 'primary');
}

function handleQuick(kind) {
  if (kind === 'recite') { openRecite(); return; }
  if (kind === 'multi') {
    var multi = bank.questions.filter(function (q) { return q.type === 'multi'; });
    startSession(multi.map(function (q) { return q.id; }), '多选专项', 'multi');
    return;
  }
  if (kind === 'random') {
    var pool = bank.questions.filter(function (q) { return q.type !== 'short'; });
    var picked = L.shuffle(pool).slice(0, 20);
    startSession(picked.map(function (q) { return q.id; }), '随机 20 题', 'random');
    return;
  }
  if (kind === 'short') {
    var shortQs = bank.questions.filter(function (q) { return q.type === 'short'; });
    startSession(shortQs.map(function (q) { return q.id; }), '简答 / 论述', 'short');
    return;
  }
  if (kind === 'wrong') {
    var wrongQs = bank.questions.filter(function (q) { return !!state.wrong[q.id]; });
    startSession(wrongQs.map(function (q) { return q.id; }), '错题重刷', 'wrong');
  }
}

function startChapter(name) {
  var qs = bank.questions.filter(function (q) { return q.chapter === name; });
  startSession(qs.map(function (q) { return q.id; }), chapterName(name), 'chapter');
}

// ---------- 题库 ----------
function renderBank() {
  var f = ui.bankFilter;
  var chapterOpts = '<option value="all">全部章节</option>' + (bank.chapters || []).map(function (c) {
    return '<option value="' + esc(c.name) + '"' + (f.chapter === c.name ? ' selected' : '') + '>' + esc(chapterName(c.name)) + '</option>';
  }).join('');
  var typeOpts = '<option value="all">全部题型</option>' + L.TYPE_ORDER.map(function (t) {
    return '<option value="' + t + '"' + (f.type === t ? ' selected' : '') + '>' + L.TYPE_NAME[t] + '</option>';
  }).join('');
  var statusOpts = [['all', '全部状态'], ['unseen', '未做'], ['wrong', '错题'], ['fav', '收藏']].map(function (a) {
    return '<option value="' + a[0] + '"' + (f.status === a[0] ? ' selected' : '') + '>' + a[1] + '</option>';
  }).join('');
  return '<div class="view bank-view">' +
    '<header class="page-head"><div><h1>题库</h1><p>' + bank.counts.total + ' 题 · ' + chapterOrder.length + ' 个章节</p></div></header>' +
    '<div class="search-box">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.2-3.2"></path></svg>' +
    '<input id="bank-search" type="search" inputmode="search" placeholder="搜索题干或选项" autocomplete="off" value="' + esc(f.search) + '" aria-label="搜索题库">' +
    '</div>' +
    '<div class="filter-row">' +
    '<select data-bank-filter="chapter" aria-label="章节筛选">' + chapterOpts + '</select>' +
    '<select data-bank-filter="type" aria-label="题型筛选">' + typeOpts + '</select>' +
    '<select data-bank-filter="status" aria-label="状态筛选">' + statusOpts + '</select>' +
    '</div>' +
    '<div id="bank-results"></div>' +
    '</div>';
}

function renderBankResults() {
  var box = document.getElementById('bank-results');
  if (!box) return;
  var filtered = L.filterQuestions(bank.questions, ui.bankFilter, state);
  var pageSize = 30;
  var pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  if (ui.bankPage > pages) ui.bankPage = pages;
  if (ui.bankPage < 1) ui.bankPage = 1;
  var slice = filtered.slice((ui.bankPage - 1) * pageSize, ui.bankPage * pageSize);
  var html = '';
  html += '<div class="bank-summary"><span>找到 <b>' + filtered.length + '</b> 题</span>' +
    '<button type="button" class="btn primary small" data-act="start-filter"' + (filtered.length ? '' : ' disabled') + '>开始刷筛选</button></div>';
  if (!slice.length) {
    html += '<div class="empty"><div class="empty-mark">∅</div><b>没有符合条件的题</b><p>换个筛选或搜索关键词试试。</p></div>';
  } else {
    html += '<div class="q-list">';
    slice.forEach(function (q) {
      html += '<button type="button" class="q-item" data-act="preview" data-id="' + esc(q.id) + '">' +
        '<span class="q-item-meta">' + typeBadge(q) + '<span class="q-item-ch">' + esc(chapterName(q.chapter)) + '</span>' + qStatusHtml(q) + '</span>' +
        '<span class="q-item-stem">' + esc(q.stem) + '</span>' +
        '</button>';
    });
    html += '</div>';
  }
  if (pages > 1) {
    html += '<div class="pager">' +
      '<button type="button" data-act="bank-prev"' + (ui.bankPage <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<span>' + ui.bankPage + ' / ' + pages + '</span>' +
      '<button type="button" data-act="bank-next"' + (ui.bankPage >= pages ? ' disabled' : '') + '>下一页</button>' +
      '</div>';
  }
  box.innerHTML = html;
}

function qStatusHtml(q) {
  var s = '';
  if (state.wrong[q.id]) s += '<span class="mini-tag wrong">错题</span>';
  if (state.favorites.indexOf(q.id) >= 0) s += '<span class="mini-tag fav">收藏</span>';
  if (state.history[q.id]) s += '<span class="mini-tag done">已做</span>';
  return s;
}

function startFiltered() {
  var filtered = L.filterQuestions(bank.questions, ui.bankFilter, state);
  startSession(filtered.map(function (q) { return q.id; }), filterTitle(ui.bankFilter), 'filter');
}

// ---------- 错题与收藏 ----------
function renderWrong() {
  var isWrong = ui.wrongTab === 'wrong';
  var ids = isWrong ? Object.keys(state.wrong) : state.favorites.slice();
  var idSet = new Set(ids);
  var items = bank.questions.filter(function (q) { return idSet.has(q.id); });
  var html = '<div class="view wrong-view">' +
    '<header class="page-head"><div><h1>错题与收藏</h1><p>错题连对两次自动移出</p></div></header>' +
    '<div class="seg">' +
    '<button type="button" class="' + (isWrong ? 'on' : '') + '" data-act="wrong-tab" data-tab="wrong">错题本 <span>' + Object.keys(state.wrong).length + '</span></button>' +
    '<button type="button" class="' + (!isWrong ? 'on' : '') + '" data-act="wrong-tab" data-tab="fav">收藏 <span>' + state.favorites.length + '</span></button>' +
    '</div>' +
    '<div class="wrong-actions"><button type="button" class="btn primary wide" data-act="start-wrong-tab"' + (items.length ? '' : ' disabled') + '>' +
    (isWrong ? '只刷错题' : '只刷收藏') + '</button></div>';
  if (!items.length) {
    html += '<div class="empty"><div class="empty-mark">' + (isWrong ? '✓' : '☆') + '</div><b>' + (isWrong ? '错题本还是空的' : '还没有收藏题目') + '</b>' +
      '<p>' + (isWrong ? '做错的题会自动收进来；答对一次记“连对 1/2”，再答对一次自动移出。' : '刷题时点右上角星标，就能把题收在这里。') + '</p></div>';
  } else {
    var groups = chapterOrder.map(function (name) {
      return { name: name, items: items.filter(function (q) { return q.chapter === name; }) };
    }).filter(function (g) { return g.items.length; });
    groups.forEach(function (g) {
      html += '<div class="group-title"><span>' + esc(chapterName(g.name)) + '</span><small>' + g.items.length + ' 题</small></div>';
      g.items.forEach(function (q) {
        var w = state.wrong[q.id];
        html += '<div class="wrong-card">' +
          '<button type="button" class="wrong-main" data-act="preview" data-id="' + esc(q.id) + '">' +
          '<span class="q-item-meta">' + typeBadge(q) + (w && w.streak ? '<span class="mini-tag streak">连对 ' + w.streak + '/2</span>' : '') + '</span>' +
          '<span class="wrong-stem">' + esc(q.stem) + '</span>' +
          answerLineHtml(q) +
          '</button>' +
          '<button type="button" class="mini-btn danger" data-act="' + (isWrong ? 'remove-wrong' : 'remove-fav') + '" data-id="' + esc(q.id) + '">' + (isWrong ? '移出' : '取消收藏') + '</button>' +
          '</div>';
      });
    });
  }
  html += '</div>';
  return html;
}

function startWrongTab() {
  var ids = ui.wrongTab === 'wrong' ? Object.keys(state.wrong) : state.favorites.slice();
  var qs = bank.questions.filter(function (q) { return ids.indexOf(q.id) >= 0; });
  startSession(qs.map(function (q) { return q.id; }), ui.wrongTab === 'wrong' ? '错题重刷' : '收藏重刷', 'wrong');
}

// ---------- 统计 ----------
function renderStats() {
  var s = L.statsFor(bank, state);
  var todayPct = Math.min(100, s.dailyGoal ? Math.round(s.today.answered / s.dailyGoal * 100) : 0);
  var html = '<div class="view stats-view">' +
    '<header class="page-head"><div><h1>统计</h1><p>看着进度一天天往上走</p></div></header>' +
    '<div class="tiles">' +
    '<div class="tile"><b>' + s.doneUnique + '</b><span>已做题目</span><small>共 ' + s.total + ' 题</small></div>' +
    '<div class="tile"><b>' + s.accuracy + '%</b><span>正确率</span><small>累计 ' + s.attempts + ' 次</small></div>' +
    '<div class="tile"><b>' + s.wrongCount + '</b><span>错题本</span><small>收藏 ' + s.favCount + ' 题</small></div>' +
    '<div class="tile"><b>' + s.streak + ' 天</b><span>连续刷题</span><small>' + (s.streak ? '保持住' : '今天开始') + '</small></div>' +
    '</div>' +
    '<div class="goal-card"><div class="goal-card-top"><span>今日目标</span><b>' + s.today.answered + ' / ' + s.dailyGoal + '</b></div>' +
    '<div class="progress"><i style="width:' + todayPct + '%"></i></div></div>';
  html += '<section class="panel"><div class="panel-head"><h2>最近 14 天</h2><small>' + s.days.reduce(function (a, d) { return a + d.count; }, 0) + ' 题</small></div>' +
    dailyChart(s.days) + '</section>';
  html += '<section class="panel"><div class="panel-head"><h2>章节进度</h2><small>' + chapterOrder.length + ' 章</small></div><div class="stat-list">';
  s.chapters.forEach(function (c) {
    var pct = c.total ? Math.round(c.done / c.total * 100) : 0;
    html += '<div class="stat-row"><div class="stat-row-head"><span>' + esc(chapterName(c.name)) + '</span><small>' + c.done + ' / ' + c.total + '</small></div>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div></div>';
  });
  html += '</div></section>';
  html += '<section class="panel"><div class="panel-head"><h2>题型正确率</h2><small>按作答次数</small></div><div class="type-stats">';
  s.types.forEach(function (t) {
    var pct = t.attempts ? Math.round(t.correct / t.attempts * 100) : 0;
    html += '<div class="type-stat"><span class="type-stat-name">' + t.label + '</span>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
      '<b>' + (t.attempts ? pct + '%' : '—') + '</b>' +
      '<small>' + t.done + '/' + t.total + '</small></div>';
  });
  html += '</div></section></div>';
  return html;
}

function dailyChart(days) {
  var max = Math.max.apply(null, days.map(function (d) { return d.count; }).concat([1]));
  var html = '<div class="chart">';
  days.forEach(function (d, i) {
    var h = Math.round(d.count / max * 100);
    var showLabel = i % 2 === 0 || d.isToday;
    html += '<div class="chart-col" title="' + esc(L.keyLabel(d.key)) + '：' + d.count + ' 题">' +
      '<div class="chart-bar-wrap"><div class="chart-bar' + (d.isToday ? ' today' : '') + '" style="height:' + (d.count ? Math.max(4, h) : 2) + '%"></div></div>' +
      '<span class="chart-label">' + (showLabel ? esc(d.label) : '') + '</span>' +
      '</div>';
  });
  html += '</div>';
  return html;
}

// ---------- 我的 ----------
function renderMe() {
  var settings = state.settings;
  var standalone = isStandalone();
  var html = '<div class="view me-view">' +
    '<header class="me-head"><div class="brand-mark big">思</div><div><h1>思途</h1><p>习思想刷题 · v' + L.APP_VERSION + '</p></div></header>';
  if (!storageOk) {
    html += '<div class="notice warn">当前浏览器无法保存学习记录，请关闭无痕模式或允许网站使用本地存储。</div>';
  }
  html += '<div class="panel">' +
    '<div class="panel-head"><h2>学习设置</h2></div>' +
    '<div class="set-row"><div class="set-text"><b>每日目标</b><small>每天想刷多少题</small></div>' +
    '<div class="stepper"><button type="button" class="step" data-act="goal-dec" aria-label="减少目标">−</button><b>' + settings.dailyGoal + '</b><button type="button" class="step" data-act="goal-inc" aria-label="增加目标">+</button></div></div>' +
    '<div class="set-row"><div class="set-text"><b>考试日期</b><small>首页倒计时</small></div>' +
    '<input type="date" class="date-input" data-setting="examDate" value="' + esc(settings.examDate) + '" aria-label="考试日期"></div>' +
    '<div class="set-row"><div class="set-text"><b>深色模式</b><small>夜里刷题不刺眼</small></div>' +
    '<label class="switch"><input type="checkbox" data-setting="theme"' + (settings.theme === 'dark' ? ' checked' : '') + '><span class="slider"></span></label></div>' +
    '<button type="button" class="row-btn" data-act="recite"><span>必背清单</span><span class="row-arrow">→</span></button>' +
    '</div>';
  html += '<div class="panel">' +
    '<div class="panel-head"><h2>数据</h2><small>只存本机</small></div>' +
    '<button type="button" class="row-btn" data-act="export"><span>导出学习记录</span><span class="row-arrow">→</span></button>' +
    '<button type="button" class="row-btn" data-act="import"><span>导入学习记录</span><span class="row-arrow">→</span></button>' +
    '<button type="button" class="row-btn danger" data-act="reset"><span>清空学习记录</span><span class="row-arrow">→</span></button>' +
    '<input id="import-file" type="file" accept="application/json,.json" hidden>' +
    '</div>';
  html += '<div class="panel">' +
    '<div class="panel-head"><h2>应用</h2><small>可装到主屏幕</small></div>' +
    '<button type="button" class="row-btn" data-act="install"><span>' + (standalone ? '已从主屏幕打开' : '安装到手机') + '</span><span class="row-arrow">→</span></button>' +
    '<button type="button" class="row-btn" data-act="update"><span>检查更新</span><span class="row-arrow">→</span></button>' +
    '<div class="set-row"><div class="set-text"><b>版本</b><small>当前版本</small></div><span class="version-text">v' + L.APP_VERSION + '</span></div>' +
    '</div>';
  html += '<div class="about-card"><h2>关于题库</h2><p>共 ' + bank.counts.total + ' 题：单选 ' + bank.counts.single + ' · 多选 ' + bank.counts.multi + ' · 判断 ' + bank.counts.judge + ' · 简答/论述 ' + bank.counts.short + '。</p>' +
    '<p>题目和解析来自你提供的课程资料；第 9、15 章已按源文件补齐。答案仅供复习参考，以老师和教材为准。</p></div>';
  html += '</div>';
  return html;
}

// ---------- 刷题会话 ----------
function isStudyOpen() { return !!(ui.study || ui.summary); }
function freshStudy() { return { selected: [], submitted: false, revealed: false, correct: null, response: null, info: null }; }
function currentQuestion() {
  if (!state.session) return null;
  return qMap.get(state.session.ids[state.session.index]) || null;
}
function showStudyUI() {
  if (!history.state || !history.state.study) history.pushState({ view: ui.view, study: true }, '', urlForView(ui.view));
  document.body.classList.add('study-open');
  renderStudy(true);
}
function startSession(ids, title, mode) {
  var valid = [];
  var seen = new Set();
  ids.forEach(function (id) {
    if (qMap.has(id) && !seen.has(id)) { seen.add(id); valid.push(id); }
  });
  if (!valid.length) { toast('没有可刷的题'); return; }
  state.session = L.createSession(valid, title, mode);
  ui.summary = null;
  ui.study = freshStudy();
  save();
  showStudyUI();
}
function resumeSession() {
  if (!state.session || !currentQuestion()) { state.session = null; save(); toast('没有可继续的题目'); render(); return; }
  ui.summary = null;
  ui.study = freshStudy();
  showStudyUI();
}
function requestCloseStudy() {
  if (history.state && history.state.study) history.back();
  else { closeStudyUI(); render(); }
}
function closeStudyUI() {
  ui.study = null;
  ui.summary = null;
  var root = document.getElementById('study-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('study-open');
}
function recordCurrent(q, correct) {
  var info = L.recordAnswer(state, q.id, correct, Date.now());
  var s = state.session;
  if (s) {
    s.answered += 1;
    if (correct) s.correct += 1;
    else if (s.wrongIds.indexOf(q.id) < 0) s.wrongIds.push(q.id);
  }
  save();
  return info;
}
function afterAnswerScroll() {
  requestAnimationFrame(function () {
    var el = document.querySelector('.feedback, .short-answer, .self-result');
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
}
function onStudyOption(key) {
  var q = currentQuestion();
  var st = ui.study;
  if (!q || !st || st.submitted) return;
  if (q.type === 'multi') {
    var i = st.selected.indexOf(key);
    if (i >= 0) st.selected.splice(i, 1); else st.selected.push(key);
    renderStudy(false);
    return;
  }
  submitChoice(q, key, false);
}
function submitChoice(q, response, skip) {
  var st = ui.study;
  if (!st || st.submitted) return;
  var correct = skip ? false : L.answerResult(q, response);
  var info = recordCurrent(q, correct);
  st.submitted = true;
  st.correct = correct;
  st.response = skip ? null : response;
  st.info = info;
  st.revealed = true;
  renderStudy(false);
  afterAnswerScroll();
  if (info.removedWrong) toast('连对 2 次，已移出错题本');
}
function submitMulti() {
  var q = currentQuestion();
  var st = ui.study;
  if (!q || !st || !st.selected.length) return;
  submitChoice(q, st.selected.slice().sort().join(''), false);
}
function skipAnswer() {
  var q = currentQuestion();
  if (!q || !ui.study) return;
  submitChoice(q, null, true);
}
function revealAnswer() {
  if (!ui.study) return;
  ui.study.revealed = true;
  renderStudy(false);
  afterAnswerScroll();
}
function selfAssess(correct) {
  var q = currentQuestion();
  var st = ui.study;
  if (!q || !st || !st.revealed || st.submitted) return;
  var info = recordCurrent(q, correct);
  st.submitted = true;
  st.correct = correct;
  st.response = null;
  st.info = info;
  renderStudy(false);
  afterAnswerScroll();
  if (info.removedWrong) toast('连对 2 次，已移出错题本');
}
function nextStudy() {
  var s = state.session;
  var st = ui.study;
  if (!s || !st || !st.submitted) return;
  if (s.index + 1 >= s.ids.length) { finishSession(); return; }
  s.index += 1;
  ui.study = freshStudy();
  save();
  renderStudy(true);
}
function finishSession() {
  var s = state.session;
  if (!s) return;
  ui.summary = {
    title: s.title,
    total: s.ids.length,
    answered: s.answered,
    correct: s.correct,
    wrongIds: s.wrongIds.slice(),
    duration: Math.max(0, Date.now() - s.startedAt)
  };
  state.session = null;
  ui.study = null;
  save();
  renderStudy(false);
  var main = document.getElementById('study-main');
  if (main) main.scrollTop = 0;
}
function retryWrong() {
  if (!ui.summary) return;
  var ids = ui.summary.wrongIds.filter(function (id) { return qMap.has(id); });
  if (!ids.length) { toast('本轮没有错题'); return; }
  ui.summary = null;
  state.session = L.createSession(ids, '本轮错题', 'review');
  ui.study = freshStudy();
  save();
  showStudyUI();
}
function goHomeFromSummary() {
  ui.view = 'home';
  history.replaceState({ view: 'home' }, '', urlForView('home'));
  closeStudyUI();
  render();
  window.scrollTo(0, 0);
}

function renderStudy(resetScroll) {
  var root = document.getElementById('study-root');
  if (!root) return;
  if (!ui.study && !ui.summary) { root.innerHTML = ''; return; }
  document.body.classList.add('study-open');
  var oldMain = root.querySelector('.study-main');
  var keepScroll = oldMain ? oldMain.scrollTop : 0;
  if (ui.summary) {
    root.innerHTML = summaryHtml();
    return;
  }
  var s = state.session;
  var q = currentQuestion();
  if (!s || !q) { closeStudyUI(); render(); return; }
  var st = ui.study;
  var fav = state.favorites.indexOf(q.id) >= 0;
  var last = s.index + 1 >= s.ids.length;
  var pct = Math.round((s.index + 1) / s.ids.length * 100);
  var html = '<div class="study-view">' +
    '<header class="study-top">' +
    '<button type="button" class="icon-btn" data-act="close-study" aria-label="返回">←</button>' +
    '<div class="study-title"><b>' + esc(s.title) + '</b><small>' + (st.submitted ? '已作答' : '答题中') + ' · ' + (s.index + 1) + ' / ' + s.ids.length + '</small></div>' +
    '<button type="button" class="icon-btn star' + (fav ? ' on' : '') + '" data-act="study-star" aria-label="收藏">' + (fav ? '★' : '☆') + '</button>' +
    '</header>' +
    '<div class="study-progress"><i style="width:' + pct + '%"></i></div>' +
    '<main class="study-main" id="study-main">' +
    '<article class="q-card">' +
    '<div class="q-meta">' + typeBadge(q) + '<span class="q-chapter">' + esc(chapterName(q.chapter)) + '</span></div>' +
    '<h1 class="q-stem">' + esc(q.stem) + '</h1>';
  if (q.type === 'short') {
    if (st.revealed) html += shortAnswerHtml(q);
    if (st.submitted) html += selfResultHtml(q, st);
  } else {
    html += optionsHtml(q, st);
    if (st.submitted) html += feedbackHtml(q, st);
    else html += '<button type="button" class="text-btn" data-act="study-skip">不会，直接看答案</button>';
  }
  html += '</article></main>' +
    '<footer class="study-foot">' + studyFooterHtml(q, st, last) + '</footer>' +
    '</div>';
  root.innerHTML = html;
  var main = document.getElementById('study-main');
  if (main) main.scrollTop = resetScroll ? 0 : keepScroll;
}

function optionsHtml(q, st) {
  var html = '<div class="options' + (q.type === 'judge' ? ' judge' : '') + '">';
  if (q.type === 'judge') {
    [{ key: '√', label: '正确' }, { key: '×', label: '错误' }].forEach(function (o) {
      var selected = st.response === o.key;
      var ok = q.answer === o.key;
      var cls = 'opt judge-opt';
      if (st.submitted) {
        if (ok) cls += ' ok';
        if (selected && !ok) cls += ' bad';
        if (selected) cls += ' sel';
      } else if (selected) cls += ' sel';
      html += '<button type="button" class="' + cls + '" data-act="study-opt" data-key="' + o.key + '"' + (st.submitted ? ' disabled' : '') + '>' + o.label + '</button>';
    });
  } else {
    q.options.forEach(function (opt, i) {
      var letter = String.fromCharCode(65 + i);
      var selected = q.type === 'multi' ? st.selected.indexOf(letter) >= 0 : st.response === letter;
      var ok = q.answer.indexOf(letter) >= 0;
      var cls = 'opt';
      if (selected) cls += ' sel';
      if (st.submitted) {
        if (ok) cls += ' ok';
        if (selected && !ok) cls += ' bad';
      }
      html += '<button type="button" class="' + cls + '" data-act="study-opt" data-key="' + letter + '"' + (st.submitted ? ' disabled' : '') + '>' +
        '<span class="opt-key">' + letter + '</span><span class="opt-text">' + esc(opt) + '</span></button>';
    });
  }
  html += '</div>';
  return html;
}

function feedbackHtml(q, st) {
  var correct = !!st.correct;
  var html = '<div class="feedback ' + (correct ? 'ok' : 'bad') + '">' +
    '<div class="fb-title">' + (correct ? '✓ 回答正确' : '✗ 回答错误') + '</div>';
  if (!correct && st.response == null) html += '<div class="fb-sub">已直接看答案，按答错记录</div>';
  if (q.type === 'multi' && st.response) {
    var picked = st.response.split('');
    var ans = q.answer.split('');
    var missed = ans.filter(function (x) { return picked.indexOf(x) < 0; });
    var extra = picked.filter(function (x) { return ans.indexOf(x) < 0; });
    if (missed.length) html += '<div class="fb-sub">漏选：' + missed.join('、') + '</div>';
    if (extra.length) html += '<div class="fb-sub">多选：' + extra.join('、') + '</div>';
  }
  html += answerLineHtml(q);
  if (st.info && st.info.addedWrong) html += '<div class="fb-sub">已加入错题本，连对两次自动移出</div>';
  if (st.info && st.info.removedWrong) html += '<div class="fb-sub">已连对两次，移出错题本</div>';
  html += explanationHtml(q);
  html += '</div>';
  return html;
}

function selfResultHtml(q, st) {
  var correct = !!st.correct;
  return '<div class="self-result ' + (correct ? 'ok' : 'bad') + '">' +
    (correct ? '记住了 · 回答正确' : '没记住 · 已加入错题本') +
    ((st.info && st.info.removedWrong) ? '，连对两次已移出' : '') +
    '</div>';
}

function explanationHtml(q) {
  var html = '';
  if (q.explanation) {
    html += '<div class="explain"><div class="explain-label">解析</div><div class="explain-text">' + nl2br(q.explanation) + '</div></div>';
  }
  if (q.deep) {
    html += '<details class="deep"><summary>深入理解</summary><div class="deep-body">' + nl2br(q.deep) + '</div></details>';
  }
  return html;
}

function highlightTerms(text, terms) {
  var list = (terms || []).filter(function (t) { return t && String(t).length; }).map(String).sort(function (a, b) { return b.length - a.length; });
  if (!list.length) return nl2br(text);
  var pattern = list.map(function (t) { return t.replace(/[.*+?^$(){}|\[\]\\]/g, '\\$&'); }).join('|');
  var re = new RegExp('(' + pattern + ')', 'g');
  var raw = String(text);
  var out = '';
  var last = 0;
  var m;
  while ((m = re.exec(raw))) {
    out += esc(raw.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
    last = m.index + m[0].length;
  }
  out += esc(raw.slice(last));
  return out.split('\n').join('<br>');
}

function shortAnswerHtml(q) {
  var html = '<section class="short-answer">' +
    '<div class="sa-label">参考答案</div>' +
    '<div class="sa-full">' + (q.full ? highlightTerms(q.full, q.highlights) : '暂无答案') + '</div>';
  if (q.points && q.points.length) {
    html += '<div class="sa-points"><div class="sa-label">要点骨架</div><ul>' + q.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul></div>';
  }
  if (q.hook) html += '<div class="sa-hook"><b>记忆钩子</b>' + esc(q.hook) + '</div>';
  if (q.highlights && q.highlights.length) {
    html += '<div class="sa-keywords"><span>关键词</span>' + q.highlights.map(function (k) { return '<i>' + esc(k) + '</i>'; }).join('') + '</div>';
  }
  html += '</section>';
  return html;
}

function studyFooterHtml(q, st, last) {
  if (st.submitted) {
    return '<button type="button" class="btn primary wide" data-act="study-next">' + (last ? '完成本轮' : '下一题') + '</button>';
  }
  if (q.type === 'short') {
    if (!st.revealed) return '<button type="button" class="btn primary wide" data-act="study-reveal">看答案</button>';
    return '<div class="self-assess">' +
      '<button type="button" class="btn ghost" data-act="study-forget">没记住</button>' +
      '<button type="button" class="btn primary" data-act="study-remember">记住了</button>' +
      '</div>';
  }
  if (q.type === 'multi') {
    return '<button type="button" class="btn primary wide" data-act="study-submit"' + (st.selected.length ? '' : ' disabled') + '>提交答案</button>';
  }
  return '<div class="foot-hint">点击选项作答</div>';
}

function summaryHtml() {
  var s = ui.summary;
  var acc = s.answered ? Math.round(s.correct / s.answered * 100) : 0;
  var html = '<div class="study-view summary-view">' +
    '<header class="study-top">' +
    '<button type="button" class="icon-btn" data-act="summary-home" aria-label="回首页">←</button>' +
    '<div class="study-title"><b>本轮完成</b><small>' + esc(s.title) + '</small></div>' +
    '<span class="icon-placeholder"></span>' +
    '</header>' +
    '<main class="study-main summary-main" id="study-main">' +
    '<div class="summary-hero">' +
    '<div class="summary-ring"><b>' + acc + '%</b><span>正确率</span></div>' +
    '<h1>' + (s.wrongIds.length ? '还有 ' + s.wrongIds.length + ' 道错题要再看一眼' : '本轮全对，稳住手感') + '</h1>' +
    '<p>' + esc(s.title) + '</p>' +
    '</div>' +
    '<div class="summary-tiles">' +
    '<div><b>' + s.answered + '</b><span>已答</span></div>' +
    '<div><b>' + s.correct + '</b><span>答对</span></div>' +
    '<div><b>' + esc(L.formatDuration(s.duration)) + '</b><span>用时</span></div>' +
    '</div>';
  if (s.wrongIds.length) {
    html += '<div class="summary-wrong"><div class="summary-wrong-head">本轮错题</div><ul>' +
      s.wrongIds.map(function (id) {
        var q = qMap.get(id);
        return q ? '<li>' + esc(q.stem) + '</li>' : '';
      }).join('') + '</ul></div>';
  }
  html += '</main>' +
    '<footer class="study-foot summary-foot">' +
    '<button type="button" class="btn ghost" data-act="summary-retry"' + (s.wrongIds.length ? '' : ' disabled') + '>重做本轮错题</button>' +
    '<button type="button" class="btn primary" data-act="summary-home">回首页</button>' +
    '</footer></div>';
  return html;
}

// ---------- 题目预览 ----------
function openDetail(id) {
  if (!qMap.has(id)) return;
  ui.sheet = { type: 'detail', id: id };
  renderSheet();
}
function detailHtml(q) {
  var html = '<div class="detail">' +
    '<div class="q-meta">' + typeBadge(q) + '<span class="q-chapter">' + esc(chapterName(q.chapter)) + '</span></div>' +
    '<h2 class="detail-stem">' + esc(q.stem) + '</h2>';
  if (q.type === 'short') {
    html += shortAnswerHtml(q);
  } else if (q.type === 'judge') {
    html += '<div class="detail-options">';
    [{ key: '√', label: '正确' }, { key: '×', label: '错误' }].forEach(function (o) {
      html += '<div class="preview-opt' + (q.answer === o.key ? ' correct' : '') + '">' + o.label + '</div>';
    });
    html += '</div>' + answerLineHtml(q);
  } else {
    html += '<div class="detail-options">';
    q.options.forEach(function (opt, i) {
      var letter = String.fromCharCode(65 + i);
      html += '<div class="preview-opt' + (q.answer.indexOf(letter) >= 0 ? ' correct' : '') + '"><i>' + letter + '</i>' + esc(opt) + '</div>';
    });
    html += '</div>' + answerLineHtml(q);
  }
  html += explanationHtml(q);
  html += '</div>';
  return html;
}

// ---------- 弹层 ----------
function openSheet(sheet) {
  ui.sheet = sheet;
  renderSheet();
}
function closeSheet() {
  ui.sheet = null;
  var root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}
function sheetWrap(title, body, extra) {
  return '<div class="modal-mask" data-act="close-sheet"></div>' +
    '<section class="sheet" role="dialog" aria-modal="true">' +
    '<div class="sheet-grip"></div>' +
    '<div class="sheet-head"><h2>' + title + '</h2><div class="sheet-actions">' + (extra || '') +
    '<button type="button" class="icon-btn" data-act="close-sheet" aria-label="关闭">✕</button></div></div>' +
    '<div class="sheet-body">' + body + '</div>' +
    '</section>';
}
function renderSheet() {
  var root = document.getElementById('modal-root');
  if (!root) return;
  if (!ui.sheet) { root.innerHTML = ''; return; }
  if (ui.sheet.type === 'detail') {
    var q = qMap.get(ui.sheet.id);
    if (!q) { closeSheet(); return; }
    var fav = state.favorites.indexOf(q.id) >= 0;
    var extra = '<button type="button" class="icon-btn star' + (fav ? ' on' : '') + '" data-act="sheet-star" data-id="' + esc(q.id) + '" aria-label="收藏">' + (fav ? '★' : '☆') + '</button>';
    root.innerHTML = sheetWrap('题目', detailHtml(q), extra);
    return;
  }
  if (ui.sheet.type === 'recite') {
    root.innerHTML = sheetWrap('必背清单', reciteHtml());
    return;
  }
  if (ui.sheet.type === 'install') {
    root.innerHTML = sheetWrap('安装到手机', installHtml());
    return;
  }
  if (ui.sheet.type === 'confirm') {
    var s = ui.sheet;
    root.innerHTML = sheetWrap(esc(s.title), '<p class="confirm-text">' + esc(s.message) + '</p>' +
      '<div class="confirm-actions">' +
      '<button type="button" class="btn ghost" data-act="confirm-no">取消</button>' +
      '<button type="button" class="btn ' + (s.danger ? 'danger' : 'primary') + '" data-act="confirm-yes">' + esc(s.confirmText || '确定') + '</button>' +
      '</div>');
  }
}
function openConfirm(opts) {
  openSheet({ type: 'confirm', title: opts.title, message: opts.message, confirmText: opts.confirmText, danger: !!opts.danger, onConfirm: opts.onConfirm });
}
function reciteHtml() {
  if (!recite) return '<div class="empty"><div class="empty-mark">?</div><b>速记内容未加载</b><p>联网后重试。</p></div>';
  var html = '<div class="recite">' +
    '<p class="sheet-note">' + esc(recite.intro) + '</p>';
  html += '<div class="recite-list">';
  recite.groups.forEach(function (g, i) {
    html += '<details class="recite-card"><summary><span class="recite-index">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span><span>' + esc(g.title) + '</span><span class="recite-chev">⌄</span></summary>' +
      '<div class="recite-content">' + nl2br(g.content) + '</div></details>';
  });
  html += '</div>';
  html += '<h3 class="sheet-h3">多选三陷阱</h3><div class="trap-list">';
  recite.traps.forEach(function (t) {
    html += '<div class="trap-card"><b>' + esc(t.title) + '</b><p>' + esc(t.content) + '</p></div>';
  });
  html += '</div>';
  html += '<h3 class="sheet-h3">考场提醒</h3><ol class="tip-list">' + recite.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>';
  html += '<p class="sheet-note small">' + esc(recite.note) + '</p>';
  html += '</div>';
  return html;
}
function installHtml() {
  return '<div class="install">' +
    '<div class="install-app"><div class="brand-mark big">思</div><div><b>思途</b><small>习思想刷题</small></div></div>' +
    '<p class="sheet-note">装到主屏幕后可以像 App 一样打开，第一次在线加载后即可离线刷题。</p>' +
    '<h3 class="sheet-h3">iPhone / iPad</h3><ol class="tip-list"><li>用 Safari 打开本页。</li><li>点底部「分享」按钮。</li><li>选「添加到主屏幕」，再点「添加」。</li></ol>' +
    '<h3 class="sheet-h3">安卓手机</h3><ol class="tip-list"><li>用 Chrome 或 Edge 打开本页。</li><li>点右上角菜单。</li><li>选「安装应用」或「添加到主屏幕」。</li></ol>' +
    '<div class="notice">如果是在微信里打开的，先点右上角「…」选择「在浏览器打开」，再按上面的方法安装。</div>' +
    '</div>';
}

// ---------- 我的页动作 ----------
function handleImportFile(file) {
  file.text().then(function (text) {
    var next;
    try { next = importState(text); }
    catch (err) { toast(err.message || '导入失败'); return; }
    openConfirm({
      title: '导入学习记录',
      message: '导入会替换当前的学习记录和设置，是否继续？',
      confirmText: '导入并替换',
      onConfirm: function () {
        state = next;
        save();
        applyTheme();
        closeStudyUI();
        ui.view = 'home';
        history.replaceState({ view: 'home' }, '', urlForView('home'));
        closeSheet();
        render();
        window.scrollTo(0, 0);
        toast('已导入学习记录');
      }
    });
  }).catch(function () { toast('读取文件失败'); });
}
function exportData() {
  try {
    var blob = new Blob([exportState(state)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '思途-学习记录-' + L.dayKey() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
    toast('已导出学习记录');
  } catch (err) { toast('导出失败'); }
}
function resetData() {
  openConfirm({
    title: '清空学习记录',
    message: '会清空答题记录、错题本、统计和当前进度；收藏与设置保留。',
    confirmText: '清空',
    danger: true,
    onConfirm: function () {
      var settings = state.settings;
      var favorites = state.favorites.slice();
      state = L.defaultState();
      state.settings = settings;
      state.favorites = favorites;
      save();
      closeStudyUI();
      closeSheet();
      render();
      toast('已清空学习记录');
    }
  });
}
function checkUpdate() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) { location.reload(); return; }
  toast('正在检查更新…');
  var chain = Promise.resolve();
  if (navigator.serviceWorker.getRegistration) {
    chain = navigator.serviceWorker.getRegistration().then(function (reg) { return reg ? reg.update() : null; }).catch(function () { return null; });
  }
  chain.then(function () { return caches.keys(); }).then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('situ-') === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { location.reload(); }).catch(function () { location.reload(); });
}
function startInstall() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function (choice) {
      if (choice && choice.outcome === 'accepted') toast('已添加到主屏幕');
      deferredPrompt = null;
      render();
    }).catch(function () { deferredPrompt = null; render(); });
    return;
  }
  if (isStandalone()) { toast('已经在主屏幕打开了'); return; }
  openSheet({ type: 'install' });
}

// ---------- 动作分发 ----------
function handleAction(act, el) {
  if (act === 'primary') { primaryAction(); return; }
  if (act === 'recite') { openRecite(); return; }
  if (act === 'start-filter') { startFiltered(); return; }
  if (act === 'preview') { openDetail(el.dataset.id); return; }
  if (act === 'bank-prev') { if (ui.bankPage > 1) { ui.bankPage -= 1; renderBankResults(); } return; }
  if (act === 'bank-next') { ui.bankPage += 1; renderBankResults(); return; }
  if (act === 'wrong-tab') { ui.wrongTab = el.dataset.tab; render(); return; }
  if (act === 'start-wrong-tab') { startWrongTab(); return; }
  if (act === 'remove-wrong') {
    delete state.wrong[el.dataset.id];
    save();
    render();
    toast('已移出错题本');
    return;
  }
  if (act === 'remove-fav') {
    var i = state.favorites.indexOf(el.dataset.id);
    if (i >= 0) state.favorites.splice(i, 1);
    save();
    render();
    toast('已取消收藏');
    return;
  }
  if (act === 'close-sheet') { closeSheet(); return; }
  if (act === 'sheet-star') { toggleFavorite(el.dataset.id); renderSheet(); render(); return; }
  if (act === 'confirm-yes') {
    var fn = ui.sheet && ui.sheet.onConfirm;
    closeSheet();
    if (typeof fn === 'function') fn();
    return;
  }
  if (act === 'confirm-no') { closeSheet(); return; }
  if (act === 'goal-dec') { setGoal(state.settings.dailyGoal - 10); return; }
  if (act === 'goal-inc') { setGoal(state.settings.dailyGoal + 10); return; }
  if (act === 'export') { exportData(); return; }
  if (act === 'import') { var input = document.getElementById('import-file'); if (input) input.click(); return; }
  if (act === 'reset') { resetData(); return; }
  if (act === 'install') { startInstall(); return; }
  if (act === 'update') { checkUpdate(); return; }
  if (act === 'close-study') { requestCloseStudy(); return; }
  if (act === 'study-star') { toggleFavorite(currentQuestion().id); renderStudy(false); return; }
  if (act === 'study-opt') { onStudyOption(el.dataset.key); return; }
  if (act === 'study-submit') { submitMulti(); return; }
  if (act === 'study-skip') { skipAnswer(); return; }
  if (act === 'study-reveal') { revealAnswer(); return; }
  if (act === 'study-remember') { selfAssess(true); return; }
  if (act === 'study-forget') { selfAssess(false); return; }
  if (act === 'study-next') { nextStudy(); return; }
  if (act === 'summary-retry') { retryWrong(); return; }
  if (act === 'summary-home') { goHomeFromSummary(); return; }
}

function setGoal(n) {
  state.settings.dailyGoal = Math.min(500, Math.max(10, n));
  save();
  render();
}
function toggleFavorite(id) {
  if (!id) return;
  var i = state.favorites.indexOf(id);
  if (i >= 0) state.favorites.splice(i, 1); else state.favorites.push(id);
  save();
  toast(i >= 0 ? '已取消收藏' : '已收藏');
}
function openRecite() {
  if (!recite) { toast('速记内容未加载'); return; }
  openSheet({ type: 'recite' });
}

// 自检用：把主要函数挂到 window，方便浏览器里排查；不参与业务
try {
  window.__situ = {
    version: L.APP_VERSION,
    getState: function () { return state; },
    getBank: function () { return bank; },
    render: render
  };
} catch (e) { /* ignore */ }

boot();
