// ============================================================
// logic.js —— 纯逻辑（可在 Node 里单测，不依赖 DOM / localStorage）
// ============================================================

export const APP_VERSION = '1.0.0';
export const STORAGE_VERSION = 1;
export const EXAM_DATE_DEFAULT = '2026-12-29';
export const DEFAULT_DAILY_GOAL = 80;
export const TYPE_ORDER = ['single', 'multi', 'judge', 'short'];
export const TYPE_LABEL = { single: '单选', multi: '多选', judge: '判断', short: '简答' };
export const TYPE_NAME = { single: '单选', multi: '多选', judge: '判断', short: '简答/论述' };

export function defaultState() {
  return {
    version: STORAGE_VERSION,
    settings: { dailyGoal: DEFAULT_DAILY_GOAL, examDate: EXAM_DATE_DEFAULT, theme: 'light' },
    history: {},
    wrong: {},
    favorites: [],
    daily: {},
    session: null,
  };
}

function asInt(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : fallback; }
function asObj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
function isValidDateKey(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(keyToUtc(s)); }

export function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const s = base;
  const rs = asObj(raw.settings);
  s.settings.dailyGoal = Math.min(500, Math.max(10, asInt(rs.dailyGoal, base.settings.dailyGoal)));
  s.settings.examDate = isValidDateKey(rs.examDate) ? rs.examDate : base.settings.examDate;
  s.settings.theme = rs.theme === 'dark' ? 'dark' : 'light';

  const hist = asObj(raw.history);
  for (const [id, h] of Object.entries(hist)) {
    const x = asObj(h);
    s.history[id] = {
      attempts: Math.max(0, asInt(x.attempts, 0)),
      correct: Math.max(0, asInt(x.correct, 0)),
      lastAt: asInt(x.lastAt, 0),
      last: !!x.last,
    };
  }
  const wrong = asObj(raw.wrong);
  for (const [id, w] of Object.entries(wrong)) {
    const x = asObj(w);
    s.wrong[id] = { streak: Math.max(0, asInt(x.streak, 0)), at: asInt(x.at, 0) };
  }
  if (Array.isArray(raw.favorites)) s.favorites = [...new Set(raw.favorites.filter((id) => typeof id === 'string'))];
  const daily = asObj(raw.daily);
  for (const [k, d] of Object.entries(daily)) {
    if (!isValidDateKey(k)) continue;
    const x = asObj(d);
    s.daily[k] = { answered: Math.max(0, asInt(x.answered, 0)), correct: Math.max(0, asInt(x.correct, 0)) };
  }
  const session = raw.session && typeof raw.session === 'object' && Array.isArray(raw.session.ids) ? raw.session : null;
  if (session) {
    const ids = session.ids.filter((x) => typeof x === 'string');
    const index = asInt(session.index, 0);
    if (ids.length && index >= 0 && index < ids.length) {
      s.session = {
        ids,
        index,
        title: typeof session.title === 'string' ? session.title : '刷题',
        mode: typeof session.mode === 'string' ? session.mode : 'all',
        answered: Math.max(0, asInt(session.answered, 0)),
        correct: Math.max(0, asInt(session.correct, 0)),
        wrongIds: Array.isArray(session.wrongIds) ? [...new Set(session.wrongIds.filter((x) => typeof x === 'string'))] : [],
        startedAt: asInt(session.startedAt, 0),
      };
    }
  }
  return s;
}

export function validateImport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('文件内容不是思途的学习记录');
  if (raw.version !== STORAGE_VERSION) throw new Error('学习记录版本不兼容');
  if (!raw.history || typeof raw.history !== 'object' || Array.isArray(raw.history)) throw new Error('缺少答题记录');
  if (!raw.settings || typeof raw.settings !== 'object' || Array.isArray(raw.settings)) throw new Error('缺少设置');
  return normalizeState(raw);
}

// ---------- 日期 ----------
export function dayKey(now = Date.now()) {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}
export function keyToUtc(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return NaN;
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export function shiftKey(key, deltaDays) {
  const t = keyToUtc(key);
  if (Number.isNaN(t)) return key;
  const d = new Date(t + deltaDays * 86400000);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
export function keyLabel(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return m + '月' + d + '日';
}
export function shortKeyLabel(key) {
  const [, m, d] = String(key).split('-').map(Number);
  return m + '/' + d;
}
export function daysUntil(examDate, now = Date.now()) {
  if (!isValidDateKey(examDate)) return null;
  const today = dayKey(now);
  return Math.round((keyToUtc(examDate) - keyToUtc(today)) / 86400000);
}

// ---------- 做题 ----------
export function answerResult(q, response) {
  if (!q) return null;
  if (q.type === 'multi') {
    const picked = Array.isArray(response) ? response : String(response || '').replace(/[^A-F]/g, '').split('');
    const a = [...new Set(picked)].sort().join('');
    const b = [...new Set(q.answer.split(''))].sort().join('');
    return a === b;
  }
  if (q.type === 'single' || q.type === 'judge') return response === q.answer;
  return null;
}

export function recordAnswer(state, qid, correct, now = Date.now()) {
  const h = state.history[qid] || (state.history[qid] = { attempts: 0, correct: 0, lastAt: 0, last: false });
  h.attempts += 1;
  if (correct) h.correct += 1;
  h.lastAt = now;
  h.last = !!correct;
  const dk = dayKey(now);
  const d = state.daily[dk] || (state.daily[dk] = { answered: 0, correct: 0 });
  d.answered += 1;
  if (correct) d.correct += 1;
  const info = { addedWrong: false, removedWrong: false, streak: 0 };
  if (correct) {
    if (state.wrong[qid]) {
      const w = state.wrong[qid];
      w.streak = (w.streak || 0) + 1;
      w.at = now;
      info.streak = w.streak;
      if (w.streak >= 2) {
        delete state.wrong[qid];
        info.removedWrong = true;
      }
    }
  } else {
    if (!state.wrong[qid]) {
      state.wrong[qid] = { streak: 0, at: now };
      info.addedWrong = true;
    } else {
      state.wrong[qid].streak = 0;
      state.wrong[qid].at = now;
    }
  }
  return info;
}

export function createSession(ids, title, mode = 'custom', now = Date.now()) {
  return {
    ids: [...new Set(ids)],
    index: 0,
    title,
    mode,
    answered: 0,
    correct: 0,
    wrongIds: [],
    startedAt: now,
  };
}

export function refreshSession(session, validIds) {
  if (!session) return null;
  const set = validIds instanceof Set ? validIds : new Set(validIds);
  const ids = session.ids.filter((id) => set.has(id));
  if (!ids.length) return null;
  session.ids = ids;
  if (session.index >= ids.length) session.index = ids.length - 1;
  return session;
}

export function filterQuestions(questions, filter = {}, state) {
  const { chapter = 'all', type = 'all', status = 'all', search = '' } = filter;
  const q = String(search).trim().toLowerCase();
  return questions.filter((item) => {
    if (chapter !== 'all' && item.chapter !== chapter) return false;
    if (type !== 'all' && item.type !== type) return false;
    if (status === 'unseen' && state.history[item.id]) return false;
    if (status === 'wrong' && !state.wrong[item.id]) return false;
    if (status === 'fav' && !state.favorites.includes(item.id)) return false;
    if (q) {
      const hay = (item.stem + ' ' + (item.options || []).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function shuffle(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- 统计 ----------
export function streakDays(daily, now = Date.now()) {
  let cursor = dayKey(now);
  if (!(daily[cursor] && daily[cursor].answered > 0)) cursor = shiftKey(cursor, -1);
  let n = 0;
  while (daily[cursor] && daily[cursor].answered > 0) {
    n += 1;
    cursor = shiftKey(cursor, -1);
  }
  return n;
}

export function statsFor(bank, state, now = Date.now()) {
  const questions = bank.questions;
  const qById = new Map(questions.map((q) => [q.id, q]));
  const chapterBase = bank.chapters || [];
  const chapters = chapterBase.map((c) => ({ name: c.name, total: c.single + c.multi + c.judge + c.short, done: 0, attempts: 0, correct: 0 }));
  const chapterMap = new Map(chapters.map((c) => [c.name, c]));
  const types = TYPE_ORDER.map((t) => ({ type: t, label: TYPE_NAME[t], total: 0, done: 0, attempts: 0, correct: 0 }));
  const typeMap = new Map(types.map((t) => [t.type, t]));
  for (const q of questions) {
    const c = chapterMap.get(q.chapter);
    if (c) c.total += 0;
    const t = typeMap.get(q.type);
    if (t) t.total += 1;
  }
  let doneUnique = 0;
  let attempts = 0;
  let correct = 0;
  for (const [id, h] of Object.entries(state.history)) {
    const q = qById.get(id);
    if (!q) continue;
    if (!h || !h.attempts) continue;
    doneUnique += 1;
    attempts += h.attempts;
    correct += Math.min(h.correct, h.attempts);
    const c = chapterMap.get(q.chapter);
    if (c) { c.done += 1; c.attempts += h.attempts; c.correct += Math.min(h.correct, h.attempts); }
    const t = typeMap.get(q.type);
    if (t) { t.done += 1; t.attempts += h.attempts; t.correct += Math.min(h.correct, h.attempts); }
  }
  const todayKey = dayKey(now);
  const today = state.daily[todayKey] || { answered: 0, correct: 0 };
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const k = shiftKey(todayKey, -i);
    const d = state.daily[k] || { answered: 0, correct: 0 };
    days.push({ key: k, label: shortKeyLabel(k), count: d.answered || 0, correct: d.correct || 0, isToday: i === 0 });
  }
  const wrongCount = Object.keys(state.wrong).filter((id) => qById.has(id)).length;
  const favCount = state.favorites.filter((id) => qById.has(id)).length;
  return {
    total: questions.length,
    doneUnique,
    unseen: Math.max(0, questions.length - doneUnique),
    attempts,
    correct,
    accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
    wrongCount,
    favCount,
    today,
    dailyGoal: state.settings.dailyGoal,
    streak: streakDays(state.daily, now),
    days,
    chapters,
    types,
    examIn: daysUntil(state.settings.examDate, now),
    examDate: state.settings.examDate,
  };
}

export function formatDuration(ms) {
  const sec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 60) return Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
  if (m > 0) return m + ' 分 ' + s + ' 秒';
  return s + ' 秒';
}
