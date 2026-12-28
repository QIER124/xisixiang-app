// ============================================================
// layout-check.mjs —— 手机尺寸排版回归（发布前必跑）
// 内嵌静态服务器 + 无头 Edge，检查 5 个标签页、刷题页、简答页。
// 用法：node tools/layout-check.mjs
// 退出码：0 通过；1 有排版问题；2 环境错误。
// ============================================================
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const WIDTHS = arg('--widths', '390x844,360x800').split(',').map((s) => s.trim()).filter(Boolean);
const OUT_ROOT = resolve(arg('--out', 'E:/AI/tmp/shots'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT_DIR = join(OUT_ROOT, stamp);

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const edge = EDGE_PATHS.find((p) => existsSync(p));
if (!edge) { console.error('LAYOUT ENV: 找不到 msedge.exe'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
};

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
  return new Promise((resolveFn) => server.listen(0, '127.0.0.1', () => {
    resolveFn({ server, port: server.address().port });
  }));
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else ok(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push('EXCEPTION: ' + String(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').slice(0, 220));
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 220));
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.errors.push('LOG: ' + String(msg.params.entry.text).slice(0, 220));
      }
    });
  }
  ready() {
    return new Promise((ok, fail) => {
      this.ws.addEventListener('open', () => ok(), { once: true });
      this.ws.addEventListener('error', () => fail(new Error('WebSocket 连接失败')), { once: true });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((ok, fail) => {
      this.pending.set(id, { resolve: ok, reject: fail });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); fail(new Error('CDP 超时：' + method)); }
      }, 25000);
    });
  }
  close() { try { this.ws.close(); } catch { } }
}

function checkHeight() {
  const de = document.documentElement;
  const vw = de.clientWidth;
  const study = document.querySelector('.study-view');
  const root = study ? document.querySelector('.study-main') : document.querySelector('#main');
  const clipped = (n) => {
    const r0 = n.getBoundingClientRect();
    let p = n.parentElement;
    while (p && p !== document.body) {
      const s = getComputedStyle(p);
      if (s.overflowY !== 'visible' || s.overflowX !== 'visible') {
        const pr = p.getBoundingClientRect();
        if (r0.bottom <= pr.top + 1 || r0.top >= pr.bottom - 1) return true;
      }
      p = p.parentElement;
    }
    return false;
  };
  const bad = [];
  if (root) {
    for (const n of root.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (clipped(n)) continue;
      if (r.right > vw + 1 || r.left < -1) {
        bad.push({ tag: n.tagName.toLowerCase(), cls: String(n.className || '').slice(0, 50), left: Math.round(r.left), right: Math.round(r.right) });
      }
    }
  }
  return {
    overflow: de.scrollWidth - vw,
    rootOverflow: root ? root.scrollWidth - root.clientWidth : 0,
    vw,
    bad: bad.slice(0, 12),
    title: document.title,
    view: study ? 'study' : 'tab',
  };
}

function checkNav() {
  const nav = document.querySelector('.tabbar');
  if (!nav || nav.hidden || getComputedStyle(nav).display === 'none') return { missing: true, covered: [] };
  const nr = nav.getBoundingClientRect();
  // 滚到底后检查内容末尾是否仍被底栏压住（滚动过程中经过底栏是正常的）
  window.scrollTo(0, document.documentElement.scrollHeight);
  const view = document.querySelector('#main .view');
  const covered = [];
  if (view) {
    const r = view.getBoundingClientRect();
    if (r.bottom > nr.top + 1 && r.top < nr.bottom - 1) {
      covered.push({ tag: 'div', cls: String(view.className || '').slice(0, 50), top: Math.round(r.top), bottom: Math.round(r.bottom) });
    }
  }
  return { navTop: Math.round(nr.top), navHeight: Math.round(nr.height), covered: covered.slice(0, 10) };
}

function checkStudyFoot() {
  const foot = document.querySelector('.study-foot');
  const main = document.querySelector('.study-main');
  if (!foot || !main) return { ok: true };
  const fr = foot.getBoundingClientRect();
  const mr = main.getBoundingClientRect();
  return {
    ok: fr.bottom <= window.innerHeight + 1 && fr.top >= 0 && mr.bottom <= fr.top + 1,
    footTop: Math.round(fr.top), footBottom: Math.round(fr.bottom), mainBottom: Math.round(mr.bottom), height: window.innerHeight,
  };
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r && r.result ? r.result.value : undefined;
}

async function waitReady(cdp) {
  for (let i = 0; i < 80; i += 1) {
    await sleep(250);
    if (await evaluate(cdp, "document.documentElement.dataset.appReady === '1'")) return true;
  }
  return false;
}

async function waitSelector(cdp, selector, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    await sleep(200);
    if (await evaluate(cdp, "!!document.querySelector(" + JSON.stringify(selector) + ")")) return true;
  }
  return false;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const { server, port } = await startServer();
  const base = 'http://127.0.0.1:' + port;
  const dbgPort = 9400 + Math.floor(Math.random() * 300);
  const userDir = join(OUT_ROOT, 'edge-profile-' + stamp);
  const proc = spawn(edge, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-scrollbars', '--mute-audio', '--no-sandbox',
    '--remote-debugging-port=' + dbgPort, '--user-data-dir=' + userDir, 'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch('http://127.0.0.1:' + dbgPort + '/json/list');
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch { /* not ready */ }
    await sleep(250);
  }
  if (!wsUrl) { proc.kill(); server.close(); throw new Error('Edge 调试端口没起来'); }

  const cdp = new CDP(wsUrl);
  await cdp.ready();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  const results = [];
  async function shot(width, name, full) {
    const file = join(OUT_DIR, width + '-' + name + '.png');
    const params = { format: 'png' };
    if (full) {
      try {
        const metrics = await cdp.send('Page.getLayoutMetrics');
        const size = metrics.cssContentSize || metrics.contentSize;
        const fullHeight = Math.min(Math.ceil(size.height), 6000);
        params.captureBeyondViewport = true;
        params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: fullHeight, scale: 1 };
      } catch { /* use viewport */ }
    }
    const s = await cdp.send('Page.captureScreenshot', params);
    await writeFile(file, Buffer.from(s.data, 'base64'));
    return file;
  }
  function record(width, name, h, navInfo, footInfo, ready) {
    const ok = ready && h.overflow <= 0 && h.rootOverflow <= 0 && !h.bad.length && (!navInfo || !navInfo.covered || !navInfo.covered.length) && (!footInfo || footInfo.ok) && cdp.errors.length === 0;
    const why = [];
    if (!ready) why.push('未就绪');
    if (h.overflow > 0) why.push('页面溢出 ' + h.overflow + 'px');
    if (h.rootOverflow > 0) why.push('内容溢出 ' + h.rootOverflow + 'px');
    if (h.bad.length) why.push('越界元素 ' + h.bad.length);
    if (navInfo && navInfo.covered && navInfo.covered.length) why.push('被底栏遮挡 ' + navInfo.covered.length);
    if (footInfo && !footInfo.ok) why.push('底栏布局异常');
    if (cdp.errors.length) why.push('控制台报错 ' + cdp.errors.length);
    const row = {
      width, name, ok, ready, view: h.view, overflow: h.overflow, rootOverflow: h.rootOverflow,
      overflowElements: h.bad, coveredByNav: navInfo ? navInfo.covered : [], foot: footInfo || null,
      consoleErrors: cdp.errors.slice(0, 5), why,
    };
    results.push(row);
    console.log((ok ? 'OK   ' : 'FAIL ') + width + 'px ' + name + (ok ? '' : '  ← ' + why.join('、')));
  }

  for (const w of WIDTHS) {
    const [width, height] = w.split('x').map(Number);
    if (!width || !height) continue;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    try { await cdp.send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'local_storage' }); } catch { /* ignore */ }

    const tabs = ['home', 'bank', 'wrong', 'stats', 'me'];
    for (const view of tabs) {
      cdp.errors.length = 0;
      await cdp.send('Page.navigate', { url: base + '/index.html?view=' + view });
      const ready = await waitReady(cdp);
      await sleep(400);
      const h = await evaluate(cdp, '(' + checkHeight.toString() + ')()');
      const navInfo = await evaluate(cdp, '(' + checkNav.toString() + ')()');
      await evaluate(cdp, 'window.scrollTo(0, 0)');
      await sleep(150);
      await shot(width, view, false);
      record(width, view, h, navInfo, null, ready);
    }

    // 刷题页：从首页主按钮进入，然后点“不会，直接看答案”
    cdp.errors.length = 0;
    await cdp.send('Page.navigate', { url: base + '/index.html?view=home' });
    let ready = await waitReady(cdp);
    await evaluate(cdp, "document.querySelector('[data-act=\"primary\"]').click()");
    let opened = await waitSelector(cdp, '.study-view');
    await sleep(400);
    let h = await evaluate(cdp, '(' + checkHeight.toString() + ')()');
    let foot = await evaluate(cdp, '(' + checkStudyFoot.toString() + ')()');
    await shot(width, 'study', false);
    record(width, 'study', h, null, foot, ready && opened);

    // 直接看答案（按答错收进错题本）
    cdp.errors.length = 0;
    await evaluate(cdp, "document.querySelector('[data-act=\"study-skip\"]').click()");
    await waitSelector(cdp, '.feedback');
    await sleep(300);
    h = await evaluate(cdp, '(' + checkHeight.toString() + ')()');
    foot = await evaluate(cdp, '(' + checkStudyFoot.toString() + ')()');
    await shot(width, 'study-feedback', false);
    record(width, 'study-feedback', h, null, foot, ready);

    // 简答页：回首页，从“简答/论述”入口开始，看答案
    cdp.errors.length = 0;
    await cdp.send('Page.navigate', { url: base + '/index.html?view=home' });
    ready = await waitReady(cdp);
    await evaluate(cdp, "document.querySelector('[data-quick=\"short\"]').click()");
    opened = await waitSelector(cdp, '.study-view');
    await sleep(300);
    const reveal = await evaluate(cdp, "!!document.querySelector('[data-act=\"study-reveal\"]')");
    if (reveal) await evaluate(cdp, "document.querySelector('[data-act=\"study-reveal\"]').click()");
    await waitSelector(cdp, '.short-answer');
    await sleep(350);
    h = await evaluate(cdp, '(' + checkHeight.toString() + ')()');
    foot = await evaluate(cdp, '(' + checkStudyFoot.toString() + ')()');
    await shot(width, 'study-short', false);
    record(width, 'study-short', h, null, foot, ready && opened && reveal);

    // 带数据的错题页和统计页
    for (const view of ['wrong', 'stats']) {
      cdp.errors.length = 0;
      await cdp.send('Page.navigate', { url: base + '/index.html?view=' + view });
      ready = await waitReady(cdp);
      await sleep(350);
      h = await evaluate(cdp, '(' + checkHeight.toString() + ')()');
      const navInfo = await evaluate(cdp, '(' + checkNav.toString() + ')()');
      await shot(width, view + '-data', false);
      record(width, view + '-data', h, navInfo, null, ready);
    }
  }

  cdp.close();
  try { proc.kill(); } catch { }
  server.close();
  await sleep(400);
  await rm(userDir, { recursive: true, force: true }).catch(() => {});

  const failed = results.filter((x) => !x.ok);
  await writeFile(join(OUT_DIR, 'layout.json'), JSON.stringify({ at: new Date().toISOString(), url: base, outDir: OUT_DIR, checked: results.length, failed: failed.length, results }, null, 2), 'utf8');
  console.log('\n截图目录：' + OUT_DIR);
  if (failed.length) { console.error('LAYOUT FAIL: ' + failed.length + ' 项有问题'); process.exit(1); }
  console.log('LAYOUT OK');
}

main().catch((e) => {
  console.error('LAYOUT ENV ERROR:', e && e.message ? e.message : e);
  process.exit(2);
});
