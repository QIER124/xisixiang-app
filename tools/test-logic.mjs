// ============================================================
// test-logic.mjs —— 纯逻辑单测（node 直接跑，不依赖 DOM）
// ============================================================
import assert from 'node:assert/strict';
import * as L from '../assets/core/logic.js';

const q = (id, type, answer, options) => ({ id, chapter: '第一章', type, answer, options: options || [] });
const bank = {
  questions: [
    q('s1', 'single', 'B', ['甲', '乙', '丙', '丁']),
    q('m1', 'multi', 'AC', ['甲', '乙', '丙', '丁']),
    q('j1', 'judge', '×', ['√ 对', '× 错']),
    q('t1', 'short', ''),
  ],
  chapters: [{ name: '第一章', single: 1, multi: 1, judge: 1, short: 1 }],
};

// 判分
assert.equal(L.answerResult(bank.questions[0], 'B'), true);
assert.equal(L.answerResult(bank.questions[0], 'A'), false);
assert.equal(L.answerResult(bank.questions[1], ['A', 'C']), true);
assert.equal(L.answerResult(bank.questions[1], ['C', 'A']), true);
assert.equal(L.answerResult(bank.questions[1], ['A']), false);
assert.equal(L.answerResult(bank.questions[1], 'AC'), true);
assert.equal(L.answerResult(bank.questions[2], '×'), true);
assert.equal(L.answerResult(bank.questions[2], '√'), false);
assert.equal(L.answerResult(bank.questions[3], 'anything'), null);

// 错题连对两次移出
let s = L.defaultState();
let info = L.recordAnswer(s, 'm1', false, Date.UTC(2026, 11, 28, 10));
assert.equal(info.addedWrong, true);
assert.ok(s.wrong.m1);
assert.equal(s.wrong.m1.streak, 0);
info = L.recordAnswer(s, 'm1', false, Date.UTC(2026, 11, 28, 10, 1));
assert.equal(s.wrong.m1.streak, 0);
assert.equal(info.addedWrong, false);
info = L.recordAnswer(s, 'm1', true, Date.UTC(2026, 11, 28, 10, 2));
assert.equal(s.wrong.m1.streak, 1);
assert.equal(info.removedWrong, false);
info = L.recordAnswer(s, 'm1', true, Date.UTC(2026, 11, 28, 10, 3));
assert.equal(info.removedWrong, true);
assert.equal(s.wrong.m1, undefined);
assert.equal(s.history.m1.attempts, 4);
assert.equal(s.history.m1.correct, 2);
assert.equal(s.daily['2026-12-28'].answered, 4);
assert.equal(s.daily['2026-12-28'].correct, 2);

// 连续天数
const daily = { '2026-12-26': { answered: 1 }, '2026-12-27': { answered: 2 }, '2026-12-28': { answered: 3 } };
assert.equal(L.streakDays(daily, Date.UTC(2026, 11, 28, 12)), 3);
assert.equal(L.streakDays(daily, Date.UTC(2026, 11, 29, 12)), 3);
assert.equal(L.streakDays({ '2026-12-28': { answered: 2 } }, Date.UTC(2026, 11, 29, 12)), 1);
assert.equal(L.streakDays({}, Date.UTC(2026, 11, 28, 12)), 0);

// 日期与考试倒计时
assert.equal(L.dayKey(Date.UTC(2026, 11, 28, 12)), '2026-12-28');
assert.equal(L.daysUntil('2026-12-29', Date.UTC(2026, 11, 28, 12)), 1);
assert.equal(L.daysUntil('2026-12-29', Date.UTC(2026, 11, 29, 12)), 0);
assert.equal(L.daysUntil('2026-12-29', Date.UTC(2026, 11, 30, 12)), -1);

// 汇总统计
let s2 = L.defaultState();
s2.settings.dailyGoal = 50;
L.recordAnswer(s2, 's1', false, Date.UTC(2026, 11, 28, 10));
L.recordAnswer(s2, 'm1', true, Date.UTC(2026, 11, 28, 10));
L.recordAnswer(s2, 'j1', true, Date.UTC(2026, 11, 28, 10));
s2.favorites.push('s1');
const st = L.statsFor(bank, s2, Date.UTC(2026, 11, 28, 12));
assert.equal(st.total, 4);
assert.equal(st.doneUnique, 3);
assert.equal(st.attempts, 3);
assert.equal(st.correct, 2);
assert.equal(st.accuracy, 67);
assert.equal(st.wrongCount, 1);
assert.equal(st.favCount, 1);
assert.equal(st.chapters[0].done, 3);
assert.equal(st.chapters[0].attempts, 3);
assert.equal(st.chapters[0].correct, 2);
assert.equal(st.types.find((t) => t.type === 'single').done, 1);
assert.equal(st.types.find((t) => t.type === 'short').done, 0);
assert.equal(st.days.length, 14);
assert.equal(st.days[13].isToday, true);
assert.equal(st.days[13].count, 3);
assert.equal(st.examIn, 1);

// 筛选
assert.equal(L.filterQuestions(bank.questions, { status: 'wrong' }, s2).length, 1);
assert.equal(L.filterQuestions(bank.questions, { status: 'fav' }, s2).length, 1);
assert.equal(L.filterQuestions(bank.questions, { status: 'unseen' }, s2).length, 1);
assert.equal(L.filterQuestions(bank.questions, { type: 'multi' }, s2).length, 1);
assert.equal(L.filterQuestions(bank.questions, { search: '不存在' }, s2).length, 0);
assert.equal(L.filterQuestions(bank.questions, { search: '甲' }, s2).length, 2);

// 会话
const sess = L.createSession(['s1', 'm1', 's1'], 'test', 'x', 1000);
assert.deepEqual(sess.ids, ['s1', 'm1']);
assert.equal(sess.index, 0);
assert.equal(L.refreshSession(sess, new Set(['m1'])).ids.join(), 'm1');
assert.equal(L.refreshSession(sess, new Set(['nope'])), null);
assert.equal(L.formatDuration(65000), '1 分 5 秒');

// 导入校验
assert.throws(() => L.validateImport({ version: 9 }), /版本/);
assert.throws(() => L.validateImport({ version: 1, settings: {}, history: [] }), /答题记录/);
const normalized = L.validateImport({ version: 1, settings: { dailyGoal: 9999, examDate: 'bad' }, history: {}, wrong: {}, favorites: ['s1', 's1'], daily: {}, session: null });
assert.equal(normalized.settings.dailyGoal, 500);
assert.equal(normalized.settings.examDate, '2026-12-29');
assert.deepEqual(normalized.favorites, ['s1']);
assert.equal(L.normalizeState({ settings: { dailyGoal: 1 } }).settings.dailyGoal, 10);

console.log('逻辑单测通过：判分 / 错题 / 连续天数 / 统计 / 筛选 / 会话 / 导入');
