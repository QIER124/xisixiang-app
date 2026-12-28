// ============================================================
// check-bank.mjs —— 题库 schema / 答案 / 章节完整性校验
// ============================================================
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(ROOT, 'data', 'bank.json');
if (!existsSync(file)) { console.error('缺少 data/bank.json，请先运行 node tools/build-bank.mjs'); process.exit(1); }
const bank = JSON.parse(readFileSync(file, 'utf8'));
const bank2 = JSON.parse(readFileSync(join(ROOT, 'data', 'recite.json'), 'utf8'));
const errors = [];
const warnings = [];
const expect = (cond, msg) => { if (!cond) errors.push(msg); };
const TYPES = ['single', 'multi', 'judge', 'short'];

expect(bank.questions.length >= 473, '题库少于 473 题：' + bank.questions.length);
expect(bank.counts.total === bank.questions.length, 'counts.total 与题数不一致');
for (const t of TYPES) {
  expect(bank.counts[t] === bank.questions.filter((q) => q.type === t).length, 'counts.' + t + ' 与题数不一致');
}
const ids = new Set();
const keys = new Set();
const byChapter = new Map();
for (const q of bank.questions) {
  const tag = q.id + ' [' + q.chapter + '·' + q.type + ']';
  expect(typeof q.id === 'string' && /^q_[0-9a-f]{12}$/.test(q.id), tag + ' id 格式错误');
  expect(!ids.has(q.id), tag + ' id 重复');
  ids.add(q.id);
  expect(typeof q.stem === 'string' && q.stem.length >= 2, tag + ' 题干为空');
  expect(Array.isArray(q.options), tag + ' options 不是数组');
  expect(Array.isArray(q.points), tag + ' points 不是数组');
  expect(Array.isArray(q.highlights), tag + ' highlights 不是数组');
  const key = q.chapter + '|' + q.type + '|' + q.stem.replace(/[（(]\\s*[A-F]{1,6}\\s*[）)]/g, '').replace(/\\s+/g, '');
  expect(!keys.has(key), tag + ' 重复题：' + q.stem.slice(0, 30));
  keys.add(key);
  byChapter.set(q.chapter, (byChapter.get(q.chapter) || 0) + 1);
  if (q.type === 'single' || q.type === 'multi') {
    expect(q.options.length >= 2 && q.options.length <= 6, tag + ' 选项数量异常：' + q.options.length);
    expect(q.options.every((o) => typeof o === 'string' && o.trim()), tag + ' 存在空选项');
    expect(/^[A-F]+$/.test(q.answer), tag + ' 答案格式错误：' + q.answer);
    expect(q.answer.split('').every((ch) => ch.charCodeAt(0) - 65 < q.options.length), tag + ' 答案越界：' + q.answer);
    if (q.type === 'single') expect(q.answer.length === 1, tag + ' 单选答案不是 1 个字母：' + q.answer);
    if (q.type === 'multi') expect(q.answer.length >= 2, tag + ' 多选答案少于 2 个：' + q.answer);
    expect(!/[（(]\\s*[A-F]{1,6}\\s*[）)]\\s*$/.test(q.stem), tag + ' 题干残留答案字母');
    expect(q.explanation.length > 0, tag + ' 选择题缺少解析');
  } else if (q.type === 'judge') {
    expect(q.answer === '√' || q.answer === '×', tag + ' 判断题答案异常：' + q.answer);
    expect(!/[（(]\\s*[√×X✓✗]\\s*[）)]\\s*$/.test(q.stem), tag + ' 判断题题干残留答案');
    expect(q.explanation.length > 0, tag + ' 判断题缺少解析');
  } else if (q.type === 'short') {
    expect((q.full || '').length >= 10, tag + ' 简答题答案过短');
    expect(q.explanation === '', tag + ' 简答题不应有选择题解析');
  } else {
    errors.push(tag + ' 未知题型');
  }
}
for (const c of bank.chapters) {
  const actual = byChapter.get(c.name) || 0;
  const sum = c.single + c.multi + c.judge + c.short;
  expect(actual === sum, c.name + ' 章节题数与计数不一致：' + actual + ' vs ' + sum);
  expect(c.total === sum, c.name + ' total 不一致');
}
expect((byChapter.get('第九章') || 0) >= 20, '第九章题量过少，可能没补齐：' + (byChapter.get('第九章') || 0));
expect((byChapter.get('第十五章') || 0) >= 20, '第十五章题量过少，可能没补齐：' + (byChapter.get('第十五章') || 0));
expect(bank.chapters.length === 17, '章节数不是 17：' + bank.chapters.length);
expect(Array.isArray(bank2.groups) && bank2.groups.length === 11, '必背清单不是 11 组');
expect(Array.isArray(bank2.traps) && bank2.traps.length === 3, '多选陷阱不是 3 类');
expect(Array.isArray(bank2.tips) && bank2.tips.length === 5, '考场提醒不是 5 条');

if (errors.length) {
  console.error('题库校验失败：' + errors.length + ' 项');
  for (const e of errors.slice(0, 50)) console.error(' - ' + e);
  process.exit(1);
}
console.log('题库校验通过：' + bank.questions.length + ' 题 / ' + bank.chapters.length + ' 章');
console.log('题型：单选 ' + bank.counts.single + ' / 多选 ' + bank.counts.multi + ' / 判断 ' + bank.counts.judge + ' / 简答 ' + bank.counts.short);
console.log('第九章 ' + byChapter.get('第九章') + ' 题，第十五章 ' + byChapter.get('第十五章') + ' 题');
if (warnings.length) warnings.forEach((w) => console.warn(' - ' + w));
