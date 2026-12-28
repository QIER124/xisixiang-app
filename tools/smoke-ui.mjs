// ============================================================
// smoke-ui.mjs —— 真实无头 Edge 里的主链路冒烟
// 刷题、多选、判断、简答、错题本、收藏、统计、设置、返回、离线
// 用法：node tools/smoke-ui.mjs
// ============================================================
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, stat, rm, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve('E:/AI/tmp/smoke-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const edge = EDGE_PATHS.find((p) => existsSync(p));
if (!edge) { console.error('SMOKE ENV: 找不到 msedge.exe'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png' };

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const abs = resolve(join(ROOT, normalize(p)));
      if (!abs.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
      const s = await stat(abs);
      if (s.isDirectory()) { res.writeHead(302, { Location: p + '/' }).end(); return; }
      const body = await readFile(abs);
      res.writeHead(200, { 'Content-Type': TYPES[extname(abs)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
    }
  });
  return new Promise((resolveFn) => server.listen(0, '127.0.0.1', () => resolveFn({ server, port: server.address().port })));
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    this.ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error')); else ok(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') this.errors.push('EXCEPTION: ' + String(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').slice(0, 240));
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') this.errors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 240));
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') this.errors.push('LOG: ' + String(msg.params.entry.text).slice(0, 240));
    });
  }
  ready() { return new Promise((ok, fail) => { this.ws.addEventListener('open', () => ok(), { once: true }); this.ws.addEventListener('error', () => fail(new Error('WebSocket 失败')), { once: true }); }); }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((ok, fail) => {
      this.pending.set(id, { resolve: ok, reject: fail });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); fail(new Error('CDP 超时：' + method)); } }, 30000);
    });
  }
  close() { try { this.ws.close(); } catch { } }
}

let pass = 0;
function ok(cond, name) {
  if (cond) { pass += 1; console.log('PASS ' + name); }
  else { console.error('FAIL ' + name); throw new Error(name); }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const { server, port } = await startServer();
  const base = 'http://127.0.0.1:' + port;
  const dbgPort = 9400 + Math.floor(Math.random() * 300);
  const userDir = join(OUT_DIR, 'edge-profile');
  const proc = spawn(edge, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--hide-scrollbars', '--mute-audio', '--no-sandbox', '--remote-debugging-port=' + dbgPort, '--user-data-dir=' + userDir, 'about:blank',
  ], { stdio: 'ignore' });
  let wsUrl = null;
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + dbgPort + '/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch { /* not ready */ }
    await sleep(250);
  }
  if (!wsUrl) throw new Error('Edge 调试端口没起来');
  const cdp = new CDP(wsUrl);
  await cdp.ready();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  async function ev(expression) {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) throw new Error('evaluate failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r && r.result ? r.result.value : undefined;
  }
  async function waitExpr(expression, timeout = 10000, interval = 150) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try { if (await ev(expression)) return true; } catch { /* context moving */ }
      await sleep(interval);
    }
    return false;
  }
  async function waitReady() {
    const ready = await waitExpr("document.documentElement.dataset.appReady === '1'", 15000);
    if (!ready) throw new Error('应用未就绪');
    await sleep(250);
  }
  async function nav(url) {
    await cdp.send('Page.navigate', { url });
    await waitReady();
  }
  async function go(view) { await nav(base + '/index.html?view=' + view); }
  async function click(selector) {
    const sel = JSON.stringify(selector);
    const found = await waitExpr('!!document.querySelector(' + sel + ')', 8000);
    if (!found) throw new Error('找不到元素：' + selector);
    const clicked = await ev("(function(){var el=document.querySelector(" + sel + "); if(!el) return false; el.click(); return true;})()");
    if (!clicked) throw new Error('点击失败：' + selector);
    await sleep(180);
  }
  async function state() { return await ev('JSON.parse(JSON.stringify(window.__situ.getState()))'); }
  async function question(id) { return await ev('window.__situ.getBank().questions.find(function(q){return q.id===' + JSON.stringify(id) + ';})'); }
  async function current() {
    const s = await state();
    const id = s.session.ids[s.session.index];
    return { s, id, q: await question(id) };
  }
  async function resetApp() {
    await nav(base + '/index.html?view=home');
    await ev('localStorage.clear()');
    await cdp.send('Page.reload');
    await waitReady();
  }
  async function startFilter(type) {
    await go('bank');
    await ev("(function(){var s=document.querySelector('[data-bank-filter=\"type\"]'); s.value=" + JSON.stringify(type) + "; s.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await sleep(250);
    await click('[data-act="start-filter"]');
    const opened = await waitExpr("!!document.querySelector('.study-view')", 8000);
    ok(opened, '开始刷题（' + type + '）');
    await sleep(300);
  }
  async function lettersToKeys(letters) {
    return letters.split('').map((ch) => '[data-act="study-opt"][data-key="' + ch + '"]');
  }

  cdp.errors.length = 0;
  await resetApp();

  // 1. 首页数据
  ok((await ev('window.__situ.getBank().counts.total')) === 488, '题库总数 488');
  ok((await ev("document.querySelector('.brand-name').textContent")) === '思途', '首页品牌');

  // 2. 单选：答对一题、答错一题
  await startFilter('single');
  let cur = await current();
  ok(cur.q.type === 'single', '单选题型正确');
  await click('[data-act="study-opt"][data-key="' + cur.q.answer + '"]');
  let fb = await waitExpr("!!document.querySelector('.feedback.ok')");
  ok(fb, '单选题答对反馈');
  let s1 = await state();
  ok(s1.history[cur.id] && s1.history[cur.id].correct === 1, '单选题答对写入记录');
  await click('[data-act="study-next"]');
  await sleep(300);
  cur = await current();
  const wrongKey = ['A', 'B', 'C', 'D', 'E'].find((k) => cur.q.answer.indexOf(k) < 0);
  await click('[data-act="study-opt"][data-key="' + wrongKey + '"]');
  fb = await waitExpr("!!document.querySelector('.feedback.bad')");
  ok(fb, '单选题答错反馈');
  let s2 = await state();
  ok(!!s2.wrong[cur.id], '单选题答错进入错题本');
  ok(s2.wrong[cur.id].streak === 0, '错题连对计数从 0 开始');

  // 3. 多选：漏选判错、全对判对
  await startFilter('multi');
  cur = await current();
  ok(cur.q.type === 'multi' && cur.q.answer.length >= 2, '多选题型与答案');
  await click('[data-act="study-opt"][data-key="' + cur.q.answer.charAt(0) + '"]');
  await click('[data-act="study-submit"]');
  fb = await waitExpr("!!document.querySelector('.feedback.bad')");
  ok(fb, '多选题漏选判错');
  let s3 = await state();
  ok(s3.wrong[cur.id] && s3.wrong[cur.id].streak === 0, '多选题漏选进入错题本');
  await click('[data-act="study-next"]');
  await sleep(300);
  cur = await current();
  for (const ch of cur.q.answer) await click('[data-act="study-opt"][data-key="' + ch + '"]');
  await click('[data-act="study-submit"]');
  fb = await waitExpr("!!document.querySelector('.feedback.ok')");
  ok(fb, '多选题全对判对');

  // 4. 判断：答对
  await startFilter('judge');
  cur = await current();
  ok(cur.q.type === 'judge', '判断题型');
  await click('[data-act="study-opt"][data-key="' + cur.q.answer + '"]');
  fb = await waitExpr("!!document.querySelector('.feedback.ok')");
  ok(fb, '判断题答对');

  // 5. 简答：看答案、自评、收藏
  await startFilter('short');
  cur = await current();
  ok(cur.q.type === 'short', '简答题型');
  await click('[data-act="study-reveal"]');
  const shown = await waitExpr("!!document.querySelector('.short-answer')");
  ok(shown, '简答显示参考答案');
  await click('[data-act="study-star"]');
  let s5 = await state();
  ok(s5.favorites.indexOf(cur.id) >= 0, '简答题收藏写入');
  await click('[data-act="study-remember"]');
  fb = await waitExpr("!!document.querySelector('.self-result.ok')");
  ok(fb, '简答自评记住');
  s5 = await state();
  ok(s5.history[cur.id] && s5.history[cur.id].correct === 1, '简答自评写入记录');

  // 6. 统计与错题本
  const st = await state();
  const doneIds = Object.keys(st.history);
  ok(doneIds.length === 6, '共 6 道不同题写入记录（实际 ' + doneIds.length + '）');
  ok(Object.keys(st.wrong).length === 2, '错题本 2 题');
  ok(st.favorites.length === 1, '收藏 1 题');
  await go('stats');
  ok((await ev("document.querySelectorAll('.tile')[0].querySelector('b').textContent")) === '6', '统计页已做题目 6');
  ok((await ev("document.querySelectorAll('.tile')[2].querySelector('b').textContent")) === '2', '统计页错题 2');
  await go('wrong');
  ok((await ev("document.querySelectorAll('.wrong-card').length")) === 2, '错题页显示 2 题');
  await click('[data-act="wrong-tab"][data-tab="fav"]');
  ok((await ev("document.querySelectorAll('.wrong-card').length")) === 1, '收藏页显示 1 题');

  // 7. 必背清单与题目预览弹层
  await go('home');
  await click('[data-act="recite"]');
  ok(await waitExpr("!!document.querySelector('.sheet')"), '必背清单弹层打开');
  ok((await ev("document.querySelectorAll('.recite-card').length")) === 11, '必背清单 11 组');
  await click('.sheet [data-act="close-sheet"]');
  ok(await waitExpr("!document.querySelector('.sheet')"), '必背清单关闭');
  await go('bank');
  await click('.q-item');
  ok(await waitExpr("!!document.querySelector('.detail-stem')"), '题目预览弹层打开');
  await click('.sheet [data-act="close-sheet"]');
  ok(await waitExpr("!document.querySelector('.sheet')"), '题目预览弹层关闭');

  // 8. 深色模式切换与持久化
  await go('me');
  await click('input[data-setting="theme"]');
  ok((await ev("document.documentElement.dataset.theme")) === 'dark', '深色模式生效');
  await cdp.send('Page.reload');
  await waitReady();
  ok((await ev("document.documentElement.dataset.theme")) === 'dark', '深色模式刷新后保留');

  // 9. 返回关闭刷题层并保留会话
  await go('home');
  await click('[data-act="primary"]');
  ok(await waitExpr("!!document.querySelector('.study-view')"), '继续刷题打开');
  await ev('history.back()');
  ok(await waitExpr("!document.querySelector('.study-view')", 5000), '浏览器返回关闭刷题层');
  const afterBack = await state();
  ok(!!afterBack.session, '返回后保留未完成会话');

  // 10. Service Worker 与离线
  await go('home');
  const sw = await ev("navigator.serviceWorker.ready.then(function(r){return !!(r && r.active);})");
  ok(sw, 'Service Worker 已激活');
  await cdp.send('Page.reload');
  await waitReady();
  ok(await ev('!!navigator.serviceWorker.controller'), '刷新后页面受 Service Worker 控制');
  const keys = await ev('caches.keys()');
  ok(keys.some((k) => k.indexOf('situ-') === 0), '缓存使用 situ- 前缀');
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp.send('Page.navigate', { url: base + '/index.html?view=home' });
  let offlineReady = false;
  try { await waitReady(); offlineReady = true; } catch { /* handle below */ }
  ok(offlineReady, '离线重载仍能启动');
  ok((await ev('window.__situ.getBank().counts.total')) === 488, '离线仍读取 488 题');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await sleep(400);

  ok(cdp.errors.length === 0, '全程无控制台错误' + (cdp.errors.length ? '：' + cdp.errors.join(' | ') : ''));

  cdp.close();
  try { proc.kill(); } catch { }
  server.close();
  await sleep(300);
  await rm(userDir, { recursive: true, force: true }).catch(() => {});
  console.log('\n冒烟通过：' + pass + ' 项');
}

main().catch(async (e) => {
  console.error('SMOKE FAIL:', e && e.message ? e.message : e);
  process.exit(1);
});
