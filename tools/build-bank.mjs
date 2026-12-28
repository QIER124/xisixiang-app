// ============================================================
// build-bank.mjs —— 把课程题库与 v5 富解析合并成 data/bank.json
//
// 用法（默认按本机原始资料路径）：
//   node tools/build-bank.mjs
// 可用环境变量覆盖：
//   XSX_V5 / XSX_BANK / XSX_MULTI
// ============================================================
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const SRC = {
  v5: process.env.XSX_V5 || 'D:/安装包/xwechat_files/wxid_vveqh9t40jdb12_f8bc/msg/file/2026-12/习思想刷题_v5(2).html',
  bank: process.env.XSX_BANK || 'D:/安装包/xwechat_files/wxid_vveqh9t40jdb12_f8bc/msg/file/2026-12/习思想_题库合集_全17章.txt',
  multi: process.env.XSX_MULTI || 'D:/安装包/xwechat_files/wxid_vveqh9t40jdb12_f8bc/msg/file/2026-12/习思想_多选专项.txt',
};

const TYPE_ORDER = { single: 0, multi: 1, judge: 2, short: 3 };
const TYPE_LABEL = { single: '单选', multi: '多选', judge: '判断', short: '简答' };
const V5_TYPE = { 单选: 'single', 多选: 'multi', 判断: 'judge', 简答: 'short' };
const NORM_ANSWER = { '√': '√', '✓': '√', '对': '√', '正确': '√', 'T': '√', '×': '×', '✗': '×', '错': '×', '错误': '×', 'X': '×', 'F': '×' };

const clean = (s = '') => String(s).replace(/\s+/g, ' ').trim();
const hasSpace = (s) => /\s/.test(s);
const keyNorm = (s = '') => String(s)
  .replace(/[（(]\s*(?:[A-F]{1,6}|√|×|X|✓|✗|对|错|正确|错误|T|F)\s*[）)]/g, '')
  .replace(/[\s，。；、,.;:：""“”"'？?！!（）()《》【】\-—·]/g, '')
  .toLowerCase();
const answerGroupRe = /[（(]\s*([A-F]{1,6}|√|×|X|✓|✗|对|错|正确|错误|T|F)\s*[）)]/g;
const letterGroupRe = /[（(]\s*([A-F]{1,6})\s*[）)]/g;
const hasAnswer = (l) => /[（(]\s*(?:[A-F]{1,6}|√|×|X|✓|✗|对|错|正确|错误|T|F)\s*[）)]/.test(l);
const hasLetterAnswer = (l) => /[（(]\s*[A-F]{1,6}\s*[）)]/.test(l);
const hasJudgeAnswer = (l) => /[（(]\s*(?:√|×|X|✓|✗|对|错|正确|错误|T|F)\s*[）)]/.test(l);
const blankify = (s = '') => String(s).replace(answerGroupRe, '（　）').replace(/\s+/g, ' ').trim();
const stripInlineHeading = (s = '') => String(s).replace(/[\s，。；、]*[一二三四五六七八九十]+[、.．]\s*(?:单项选择题|多项选择题|单项选则题|多项选则题|单选题|多选题|判断题|简答题|论述题?)\s*$/, '').trim();
const isNum = (l) => /^\s*\d{1,3}\s*[.、．]\s*/.test(l);
const isOpt = (l) => /^\s*[A-F]\s*[.、．]/.test(l);

const skipped = [];
const warnings = [];

function chapterBlocks(text) {
  const re = /^={10,}\r?\n(.+?)\r?\n={10,}\s*$/gm;
  const marks = [];
  let m;
  while ((m = re.exec(text))) marks.push({ start: m.index, end: m.index + m[0].length, name: m[1].trim() });
  return marks.map((mk, i) => ({
    name: normalizeChapter(mk.name),
    lines: text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : text.length).split(/\r?\n/),
  }));
}

function normalizeChapter(name) {
  return String(name).replace(/\s*\+\s*/g, ' + ').replace(/\s*练习题\s*$/, '').trim();
}

const TYPE_RE = /^\s*(?:[一二三四五六七八九十]+\s*[、.．]\s*)?(单项选择题|单项选则题|单项选题|多项选择题|多项选则题|多项选题|多选题|单选题|判断题|简答题|简答|论述题|论述)\s*(?:[（(][^）)]*[）)])?\s*[。.]?\s*$/;
function typeOf(name) {
  if (name.includes('单')) return 'single';
  if (name.includes('多')) return 'multi';
  if (name.includes('判断')) return 'judge';
  return 'short';
}
function typeSections(lines) {
  const out = [];
  let cur = { type: null, start: 0 };
  for (let i = 0; i < lines.length; i++) {
    if (TYPE_RE.test(lines[i])) {
      if (cur.type) out.push({ type: cur.type, lines: lines.slice(cur.start, i) });
      cur = { type: typeOf(lines[i].trim()), start: i + 1 };
    }
  }
  if (cur.type) out.push({ type: cur.type, lines: lines.slice(cur.start) });
  return out;
}

function splitChoiceItems(lines) {
  const items = [];
  let cur = null;
  const push = () => { if (cur && cur.length) items.push(cur); cur = null; };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isNum(line)) {
      push();
      cur = [line.replace(/^\s*\d{1,3}\s*[.、．]\s*/, '')];
      continue;
    }
    if (!cur) { cur = [line]; continue; }
    const curHasAns = cur.some(hasAnswer);
    // 无编号的新题：行内带答案括号且不是选项行，而当前题已经有答案括号
    if (hasAnswer(line) && !isOpt(line) && curHasAns) {
      push();
      cur = [line];
      continue;
    }
    cur.push(line);
  }
  push();
  return items;
}

function parseLabeledOptions(lines) {
  let aIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^A\s*(?:[.、．]\s*|\s*(?=[\u4e00-\u9fff]))/.test(lines[i])) { aIdx = i; break; }
  }
  if (aIdx < 0) return null;
  const region = lines.slice(aIdx).join('\n');
  const re = /(?<![A-Za-z])([A-F])\s*(?:[.、．]\s*|\s*(?=[\u4e00-\u9fff]))/g;
  const hits = [];
  let m;
  let expected = 0;
  while ((m = re.exec(region))) {
    const k = m[1].charCodeAt(0) - 65;
    if (k !== expected) continue;
    hits.push({ k, start: m.index, end: re.lastIndex });
    expected++;
    if (expected >= 6) break;
  }
  if (hits.length < 2 || hits[0].k !== 0) return null;
  const opts = hits.map((h, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].start : region.length;
    return clean(region.slice(h.end, end).replace(/^\s*[A-F]\s*[.、．]?\s*/, ''));
  }).filter(Boolean);
  if (opts.length < 2) return null;
  return { stem: lines.slice(0, aIdx).join('\n').trim(), opts };
}

function splitFallbackOptions(lines) {
  const out = [];
  for (let line of lines) {
    line = line.replace(/^\s*[A-F]\s*[.、．]?\s*/, '');
    // 同一行里若出现 "A. xx B. yy" 这种完整选项，再按字母切一次
    const parts = [];
    const re = /(?<![A-Za-z])([A-F])\s*(?:[.、．]\s*|\s*(?=[\u4e00-\u9fff]))/g;
    const hits = [];
    let m;
    while ((m = re.exec(line))) hits.push({ start: m.index, end: re.lastIndex });
    if (hits.length >= 2) {
      for (let i = 0; i < hits.length; i++) {
        const end = i + 1 < hits.length ? hits[i + 1].start : line.length;
        const txt = clean(line.slice(hits[i].end, end));
        if (txt) parts.push(txt);
      }
    }
    if (parts.length >= 2) out.push(...parts);
    else {
      const txt = clean(line);
      if (txt) out.push(txt);
    }
  }
  return out;
}

function parseChoiceRaw(rawLines, type) {
  const lines = rawLines.map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return null;
  let stem = '';
  let opts = [];
  const labeled = parseLabeledOptions(lines);
  if (labeled) {
    stem = labeled.stem;
    opts = labeled.opts;
  } else {
    let lastAns = -1;
    for (let i = 0; i < lines.length; i++) if (hasLetterAnswer(lines[i])) lastAns = i;
    if (lastAns < 0) return null;
    stem = lines.slice(0, lastAns + 1).join('\n').trim();
    opts = splitFallbackOptions(lines.slice(lastAns + 1)).filter((x) => x.length > 0);
  }
  if (!stem || opts.length < 2) return null;
  stem = stripInlineHeading(stem);
  const groups = [...stem.matchAll(letterGroupRe)].map((m) => m[1]);
  if (!groups.length) return null;
  const letters = [...new Set(groups.flatMap((g) => g.split('')))].sort();
  if (!letters.length) return null;
  if (letters.some((ch) => ch.charCodeAt(0) - 65 >= opts.length)) return null;
  const nstem = blankify(stem);
  if (!nstem) return null;
  return { type, stem: nstem, options: opts, answer: letters.join('') };
}

function parseChoiceBlock(lines, type, chapter) {
  const out = [];
  for (const raw of splitChoiceItems(lines)) {
    const it = parseChoiceRaw(raw, type);
    if (it) out.push(it);
    else skipped.push({ chapter, type, raw: raw.join(' / ').slice(0, 180) });
  }
  return out;
}

function parseJudgeBlock(lines, chapter) {
  const numbered = lines.some(isNum);
  const items = [];
  let cur = null;
  const push = () => { if (cur && cur.length) items.push(cur); cur = null; };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isNum(line)) {
      push();
      cur = [line.replace(/^\s*\d{1,3}\s*[.、．]\s*/, '')];
      continue;
    }
    if (!numbered) {
      if (hasJudgeAnswer(line) && !isOpt(line)) { push(); cur = [line]; }
      else if (cur) cur.push(line);
      continue;
    }
    if (cur) cur.push(line);
  }
  push();
  const out = [];
  for (const lines2 of items) {
    const raw = lines2.join('\n');
    const optsAB = /(?:^|\s)A\s*[.、．]\s*/.test(raw) && /(?:^|\s)B\s*[.、．]\s*/.test(raw);
    let stem = lines2.filter((s) => !/^\s*[AB]\s*[.、．]/.test(s)).join('\n');
    let ans = '';
    if (optsAB) {
      const m = stem.match(/[（(]\s*([AB])\s*[）)]/);
      if (!m) { skipped.push({ chapter, type: 'judge', raw: raw.slice(0, 180) }); continue; }
      ans = m[1] === 'A' ? '√' : '×';
      stem = stem.replace(m[0], '（　）');
    } else {
      let found = null;
      for (const m of stem.matchAll(/[（(]\s*([√×X✓✗对错TF]+)\s*[）)]/g)) {
        const t = m[1].replace(/\s+/g, '');
        if (NORM_ANSWER[t]) { found = { m, t }; break; }
      }
      if (!found) { skipped.push({ chapter, type: 'judge', raw: raw.slice(0, 180) }); continue; }
      ans = NORM_ANSWER[found.t];
      stem = stem.replace(found.m[0], '（　）');
    }
    if (!['√', '×'].includes(ans)) continue;
    stem = clean(stripInlineHeading(stem));
    if (!stem) continue;
    out.push({ type: 'judge', stem, options: ['√ 对', '× 错'], answer: ans });
  }
  return out;
}

function parseShortBlock(lines, chapter) {
  const numbered = lines.some(isNum);
  const out = [];
  const pushItem = (q, a, raw) => {
    const stem = clean(q);
    const full = String(a || '').replace(/\s+/g, '');
    if (stem && full.length > 10) out.push({ type: 'short', stem, options: [], answer: '', full });
    else skipped.push({ chapter, type: 'short', raw: String(raw || q || '').slice(0, 180) });
  };
  if (numbered) {
    const items = [];
    let cur = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (isNum(line)) {
        if (cur) items.push(cur);
        cur = [line.replace(/^\s*\d{1,3}\s*[.、．]\s*/, '')];
      } else if (cur) cur.push(line);
    }
    if (cur) items.push(cur);
    for (const it of items) {
      const raw = it.join('\n');
      let idx = raw.indexOf('答：');
      if (idx < 0) idx = raw.indexOf('答:');
      if (idx < 0) { skipped.push({ chapter, type: 'short', raw: raw.slice(0, 180) }); continue; }
      pushItem(raw.slice(0, idx), raw.slice(idx + 2), raw);
    }
    return out;
  }
  let curQ = null;
  let curA = null;
  const push = () => {
    if (curQ && curA) pushItem(curQ.join(' '), curA.join(''), curQ.join(' / '));
    curQ = null; curA = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^答[:：]/.test(line)) {
      const t = line.replace(/^答[:：]\s*/, '');
      if (curA) curA.push(t); else curA = [t];
      continue;
    }
    if (curA) {
      if (/[？?]\s*$/.test(line)) { push(); curQ = [line]; }
      else curA.push(line);
    } else {
      if (!curQ) curQ = [];
      curQ.push(line);
    }
  }
  push();
  return out;
}

function sourceItems(chapter, lines) {
  const out = [];
  for (const sec of typeSections(lines)) {
    let items = [];
    if (sec.type === 'single' || sec.type === 'multi') items = parseChoiceBlock(sec.lines, sec.type, chapter);
    else if (sec.type === 'judge') items = parseJudgeBlock(sec.lines, chapter);
    else items = parseShortBlock(sec.lines, chapter);
    for (const it of items) out.push({ chapter, ...it });
  }
  return out;
}

function parseMultiSpecial(text) {
  const re = /^【\d+】\s*(.+?)\s*·\s*多选\s*$/gm;
  const marks = [];
  let m;
  while ((m = re.exec(text))) marks.push({ start: m.index, end: m.index + m[0].length, name: normalizeChapter(m[1]) });
  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const body = text.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : text.length);
    const lines = body.split(/\r?\n/).filter((line) => !/^\s*━+\s*$/.test(line));
    const items = parseChoiceBlock(lines, 'multi', marks[i].name);
    for (const it of items) out.push({ chapter: marks[i].name, ...it });
  }
  return { items: out, chapters: marks.map((x) => x.name) };
}

// ---------- v5 主干 ----------
function loadV5(path) {
  const html = readFileSync(path, 'utf8');
  const i = html.indexOf('const DATA = ');
  const j = html.indexOf('const KEY', i);
  if (i < 0 || j < 0) throw new Error('v5 中找不到 DATA 数据');
  let raw = html.slice(i + 'const DATA = '.length, j).trim();
  raw = raw.replace(/;\s*$/, '');
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error('v5 DATA 不是数组');
  return data;
}

function normalizeV5(d) {
  const type = V5_TYPE[d.t];
  if (!type) throw new Error('未知题型：' + d.t);
  const options = Array.isArray(d.o) ? d.o.map(clean).filter(Boolean) : [];
  let stem = clean(d.q || '');
  if (type !== 'short') stem = blankify(stem);
  let answer = '';
  if (type === 'single') {
    answer = String(d.a || '').toUpperCase().replace(/[^A-F]/g, '').slice(0, 1);
    if (!answer && Number.isInteger(d.ai) && d.ai >= 0) answer = String.fromCharCode(65 + d.ai);
  } else if (type === 'multi') {
    answer = [...new Set(String(d.a || '').toUpperCase().replace(/[^A-F]/g, '').split(''))].sort().join('');
  } else if (type === 'judge') {
    answer = NORM_ANSWER[String(d.a || '').trim()] || '';
  }
  return {
    chapter: normalizeChapter(d.c),
    type,
    stem,
    options: type === 'short' ? [] : options,
    answer,
    explanation: clean(d.ex || ''),
    deep: clean(d.deep || ''),
    full: type === 'short' ? String(d.full || '').replace(/\s+/g, '') : '',
    points: Array.isArray(d.st) ? d.st.map(clean).filter(Boolean) : [],
    hook: clean(d.hk || ''),
    highlights: Array.isArray(d.hl) ? d.hl.map(clean).filter(Boolean) : [],
    keywords: Array.isArray(d.kw) ? d.kw.map(clean).filter(Boolean) : [],
    _origin: 'v5',
  };
}

function addedExplanation(item) {
  if (item.type === 'single' || item.type === 'multi') {
    const picks = item.answer.split('').map((ch) => {
      const opt = item.options[ch.charCodeAt(0) - 65] || '';
      return ch + '. ' + opt;
    }).join('；');
    return '正确答案 ' + item.answer + '：' + picks + '。';
  }
  if (item.type === 'judge') return '正确答案：' + (item.answer === '√' ? '正确' : '错误') + '。';
  return '';
}

function makeId(item) {
  const raw = item.chapter + '|' + item.type + '|' + keyNorm(item.stem);
  return 'q_' + createHash('sha1').update(raw).digest('hex').slice(0, 12);
}

function validateItem(item, bucket) {
  const warn = (msg) => bucket.push({ id: item.id, chapter: item.chapter, type: item.type, message: msg, stem: item.stem.slice(0, 60) });
  if (!item.stem) warn('题干为空');
  if (item.type === 'single' || item.type === 'multi') {
    if (item.options.length < 2 || item.options.length > 6) warn('选项数量异常：' + item.options.length);
    if (item.answer.length < (item.type === 'multi' ? 1 : 1)) warn('答案为空');
    if (item.type === 'single' && item.answer.length !== 1) warn('单选题答案不是 1 个字母：' + item.answer);
    if (item.type === 'multi' && item.answer.length < 2) warn('多选题答案少于 2 个：' + item.answer);
    if (item.answer.split('').some((ch) => ch.charCodeAt(0) - 65 >= item.options.length)) warn('答案超出选项范围：' + item.answer);
    if (item.options.some((o) => !o)) warn('存在空选项');
  } else if (item.type === 'judge') {
    if (!['√', '×'].includes(item.answer)) warn('判断题答案异常：' + item.answer);
  } else if (item.type === 'short') {
    if ((item.full || '').length < 10) warn('简答题答案过短或缺失');
  }
  if (item.type !== 'short') {
    const leftover = item.stem.match(/[（(]\s*[A-F]{1,6}\s*[）)]\s*$/);
    if (leftover) warn('题干仍含答案字母：' + leftover[0]);
  }
}

// ---------- 主流程 ----------
const chapters = chapterBlocks(readFileSync(SRC.bank, 'utf8'));
const source = [];
for (const ch of chapters) for (const it of sourceItems(ch.name, ch.lines)) source.push(it);
const multi = parseMultiSpecial(readFileSync(SRC.multi, 'utf8'));
const v5Raw = loadV5(SRC.v5);
const v5 = v5Raw.map(normalizeV5);

const finalMap = new Map();
const chapterOrder = [];
for (const ch of chapters) if (!chapterOrder.includes(ch.name)) chapterOrder.push(ch.name);
for (const it of v5) if (!chapterOrder.includes(it.chapter)) chapterOrder.push(it.chapter);
for (const ch of multi.chapters) if (!chapterOrder.includes(ch)) chapterOrder.push(ch);

let baseSeq = 0;
for (const it of v5) {
  const k = it.chapter + '|' + it.type + '|' + keyNorm(it.stem);
  if (finalMap.has(k)) { warnings.push({ id: finalMap.get(k).id, chapter: it.chapter, type: it.type, message: 'v5 内部重复，已保留首条', stem: it.stem.slice(0, 60) }); continue; }
  finalMap.set(k, { ...it, _seq: baseSeq++ });
}

const allParsed = [...source, ...multi.items];
let parsedSeq = 0;
const sourceSeq = new Map();
const parsedUnique = new Map();
for (const it of allParsed) {
  const k = it.chapter + '|' + it.type + '|' + keyNorm(it.stem);
  if (!sourceSeq.has(k)) sourceSeq.set(k, parsedSeq++);
  if (!parsedUnique.has(k)) parsedUnique.set(k, it);
}
let addedCount = 0;
const addedKeys = [];
for (const [k, it] of parsedUnique) {
  if (finalMap.has(k)) {
    const base = finalMap.get(k);
    // v5 的个别多选题只截到了第一个空的答案（如只有 A），用源文件补全
    if (base.type === 'multi' && it.type === 'multi' && it.answer.length > base.answer.length
        && base.answer.split('').every((ch) => it.answer.includes(ch))) {
      base.answer = it.answer;
    }
    // 用源文件顺序校准做题顺序
    base._sourceSeq = sourceSeq.get(k);
    continue;
  }
  const item = {
    chapter: it.chapter,
    type: it.type,
    stem: it.stem,
    options: it.options,
    answer: it.answer,
    explanation: it.type === 'short' ? '' : addedExplanation(it),
    deep: '',
    full: it.full || '',
    points: [],
    hook: '',
    highlights: [],
    keywords: [],
    _origin: 'source',
    _sourceSeq: sourceSeq.get(k),
  };
  finalMap.set(k, item);
  addedCount++;
  addedKeys.push(k);
}

// 把 v5 的匹配项也放到源文件顺序上；未匹配的 v5 项放在后面
for (const it of finalMap.values()) {
  if (it._sourceSeq === undefined) it._sourceSeq = 100000 + (it._seq || 0);
}

const final = [...finalMap.values()].map((it) => {
  const id = makeId(it);
  const out = {
    id,
    chapter: it.chapter,
    type: it.type,
    stem: it.stem,
    options: it.options,
    answer: it.answer,
    explanation: it.explanation || '',
    deep: it.deep || '',
    full: it.full || '',
    points: it.points || [],
    hook: it.hook || '',
    highlights: it.highlights || [],
    keywords: it.keywords || [],
    _order: TYPE_ORDER[it.type] * 100000 + it._sourceSeq,
  };
  return out;
});

final.sort((a, b) => {
  const ca = chapterOrder.indexOf(a.chapter);
  const cb = chapterOrder.indexOf(b.chapter);
  if (ca !== cb) return ca - cb;
  if (TYPE_ORDER[a.type] !== TYPE_ORDER[b.type]) return TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
  return a._order - b._order;
});

for (const it of final) delete it._order;

// 问卷件校验
const byChapter = new Map();
for (const ch of chapterOrder) byChapter.set(ch, { single: 0, multi: 0, judge: 0, short: 0 });
const auditWarnings = [];
for (const it of final) {
  const c = byChapter.get(it.chapter) || { single: 0, multi: 0, judge: 0, short: 0 };
  c[it.type] = (c[it.type] || 0) + 1;
  byChapter.set(it.chapter, c);
  validateItem(it, auditWarnings);
}
const ids = new Set();
for (const it of final) {
  if (ids.has(it.id)) auditWarnings.push({ id: it.id, chapter: it.chapter, type: it.type, message: 'ID 重复', stem: it.stem.slice(0, 60) });
  ids.add(it.id);
}
const byType = { single: 0, multi: 0, judge: 0, short: 0 };
for (const it of final) byType[it.type]++;

const bank = {
  version: 1,
  title: '习近平新时代中国特色社会主义思想概论 · 题库',
  builtAt: new Date().toISOString(),
  sources: {
    base: '习思想刷题_v5(2).html',
    bank: '习思想_题库合集_全17章.txt',
    multi: '习思想_多选专项.txt',
  },
  counts: { total: final.length, ...byType },
  chapters: chapterOrder.map((name) => {
    const c = byChapter.get(name);
    return { name, total: c.single + c.multi + c.judge + c.short, ...c };
  }),
  questions: final,
};

mkdirSync(join(ROOT, 'data'), { recursive: true });
mkdirSync(join(ROOT, 'reports'), { recursive: true });
writeFileSync(join(ROOT, 'data', 'bank.json'), JSON.stringify(bank, null, 1), 'utf8');

const audit = {
  builtAt: bank.builtAt,
  base: { total: v5.length, byType: v5.reduce((o, x) => (o[x.type] = (o[x.type] || 0) + 1, o), {}) },
  source: { total: source.length, byType: source.reduce((o, x) => (o[x.type] = (o[x.type] || 0) + 1, o), {}) },
  multiSpecial: { total: multi.items.length, chapters: multi.chapters },
  final: { total: final.length, byType, byChapter: Object.fromEntries(byChapter) },
  added: addedKeys.length,
  warnings: [...warnings, ...auditWarnings],
  skipped: skipped.slice(0, 500),
};
writeFileSync(join(ROOT, 'reports', 'bank-audit.json'), JSON.stringify(audit, null, 2), 'utf8');

const report = [];
report.push('# 习题库构建报告');
report.push('');
report.push('- 构建时间：' + bank.builtAt);
report.push('- v5 主干：' + v5.length + ' 题（' + Object.entries(audit.base.byType).map(([k, v]) => TYPE_LABEL[k] + ' ' + v).join(' / ') + '）');
report.push('- 源题库解析：' + source.length + ' 题；多选专项解析：' + multi.items.length + ' 条（多数与主库重复，用于核对与补漏）');
report.push('- 合并后入库：' + final.length + ' 题（' + Object.entries(byType).map(([k, v]) => TYPE_LABEL[k] + ' ' + v).join(' / ') + '）');
report.push('- 从源文件新增：' + addedCount + ' 题');
report.push('');
report.push('## 逐章题数');
report.push('');
report.push('| 章节 | 单选 | 多选 | 判断 | 简答 | 合计 |');
report.push('| --- | ---: | ---: | ---: | ---: | ---: |');
for (const [name, c] of byChapter) {
  report.push('| ' + name + ' | ' + c.single + ' | ' + c.multi + ' | ' + c.judge + ' | ' + c.short + ' | ' + (c.single + c.multi + c.judge + c.short) + ' |');
}
report.push('');
report.push('## 校验提示');
report.push('');
if (!audit.warnings.length) report.push('- 无 schema 级告警。');
else {
  report.push('- 共 ' + audit.warnings.length + ' 条提示（不中断构建，详见 reports/bank-audit.json）。');
  for (const w of audit.warnings.slice(0, 40)) report.push('  - [' + w.chapter + '·' + TYPE_LABEL[w.type] + '] ' + w.message + '：' + (w.stem || ''));
}
report.push('');
report.push('## 未能解析的源条目');
report.push('');
if (!skipped.length) report.push('- 无。');
else {
  report.push('- 解析器跳过 ' + skipped.length + ' 条（原文可能被 v5 覆盖，或格式特殊；详见 reports/bank-audit.json）。');
  for (const s of skipped.slice(0, 20)) report.push('  - [' + s.chapter + '·' + TYPE_LABEL[s.type] + '] ' + s.raw.replace(/\s+/g, ' ').slice(0, 120));
}
report.push('');
report.push('> 说明：源文件文案写“约 473 题”，与 v5 的 425 题、解析出的条目数存在口径差异；以本报告逐章清点为准。');
report.push('');
writeFileSync(join(ROOT, 'reports', 'bank-report.md'), report.join('\n'), 'utf8');

console.log('v5:', v5.length, 'source:', source.length, 'multi:', multi.items.length, 'final:', final.length, 'added:', addedCount);
console.log('byType:', byType);
console.log('warnings:', audit.warnings.length, 'skipped:', skipped.length);
console.log('written:', join(ROOT, 'data', 'bank.json'));
