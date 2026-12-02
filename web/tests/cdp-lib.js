/* 轻量 CDP 客户端：Node 22 原生 WebSocket，无第三方依赖 */
'use strict';

const BASE = process.env.CDP_BASE || 'http://127.0.0.1:9222';

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.pending = new Map();
    this.listeners = new Map();
    this.id = 0;
    this.closed = false;
  }

  static async connect(wsUrl) {
    const c = new CDP(wsUrl);
    await c.open();
    return c;
  }

  open() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), 10000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = (e) => { clearTimeout(timer); reject(new Error('CDP WebSocket 错误: ' + (e.message || 'unknown'))); };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(`CDP ${p.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
          else p.resolve(msg.result);
        } else if (msg.method) {
          const ls = this.listeners.get(msg.method) || [];
          for (const fn of ls) { try { fn(msg.params); } catch {} }
        }
      };
      ws.onclose = () => { this.closed = true; };
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}, timeout = 15000) {
    if (this.closed) return Promise.reject(new Error('CDP 已关闭'));
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 超时: ${method}`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, opts = {}) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
      ...opts,
    });
    if (r.exceptionDetails) {
      const e = r.exceptionDetails.exception;
      throw new Error('JS 异常: ' + (e?.description || r.exceptionDetails.text || 'unknown'));
    }
    return r.result?.value;
  }

  async navigate(url, waitMs = 1200) {
    await this.send('Page.navigate', { url });
    await this.waitReady(waitMs);
  }

  async waitReady(fallbackMs = 1200) {
    try {
      await this.send('Runtime.evaluate', {
        expression: 'new Promise(r => { if (document.readyState === "complete") return r(1); window.addEventListener("load", () => r(1), { once: true }); setTimeout(() => r(0), 8000); })',
        awaitPromise: true,
        returnByValue: true,
      }, 12000);
    } catch {}
    await sleep(fallbackMs);
  }

  async screenshot(path) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    require('fs').writeFileSync(path, Buffer.from(r.data, 'base64'));
    return path;
  }

  close() { try { this.ws.close(); } catch {} }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function listTargets() {
  const r = await fetch(`${BASE}/json/list`);
  return r.json();
}

async function newTarget(url = 'about:blank') {
  const r = await fetch(`${BASE}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  if (!r.ok) throw new Error('创建页面失败: ' + r.status);
  return r.json();
}

async function closeTarget(id) {
  try { await fetch(`${BASE}/json/close/${id}`); } catch {}
}

async function attach(urlOrTarget) {
  const t = typeof urlOrTarget === 'string'
    ? (await listTargets()).find((x) => x.type === 'page' && x.url.includes(urlOrTarget))
    : urlOrTarget;
  if (!t) throw new Error('未找到页面: ' + urlOrTarget);
  const c = await CDP.connect(t.webSocketDebuggerUrl);
  await Promise.all([
    c.send('Runtime.enable'),
    c.send('Page.enable'),
    c.send('Log.enable'),
  ]);
  return { cdp: c, target: t };
}

async function openPage(url) {
  const t = await newTarget(url);
  const { cdp } = await attach(t);
  await cdp.waitReady();
  return { cdp, target: t };
}

/* 轮询等待表达式为真 */
async function waitFor(cdp, expression, timeout = 9000, interval = 200) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      if (await cdp.evaluate(expression)) return true;
    } catch {}
    await sleep(interval);
  }
  return false;
}

/* 收集 console 错误与异常 */
function collectErrors(cdp) {
  const errs = [];
  cdp.on('Runtime.exceptionThrown', (p) => {
    errs.push('exception: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
  });
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') errs.push('console.error: ' + p.args.map((a) => a.value ?? a.description ?? '').join(' '));
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error') errs.push('log: ' + p.entry.text + (p.entry.url ? ' @ ' + p.entry.url.slice(0, 120) : ''));
  });
  return errs;
}

/* 断言收集器 */
class Checks {
  constructor(name) { this.name = name; this.items = []; }
  ok(cond, label, detail = '') {
    this.items.push({ pass: !!cond, label, detail });
    return !!cond;
  }
  report() {
    const passed = this.items.filter((i) => i.pass).length;
    const failed = this.items.filter((i) => !i.pass);
    console.log(`\n=== ${this.name}: ${passed}/${this.items.length} 通过 ===`);
    for (const i of failed) console.log(`  ✗ ${i.label}${i.detail ? ' — ' + i.detail : ''}`);
    return failed.length === 0;
  }
}

module.exports = { CDP, BASE, sleep, listTargets, newTarget, closeTarget, attach, openPage, waitFor, collectErrors, Checks };
