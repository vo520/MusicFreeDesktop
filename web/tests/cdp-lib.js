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

/**
 * 导航到 url 并等到**新文档**的初始化真正结束。
 *
 * 为什么不能只用 cdp.navigate + waitFor(某个全局变量)：
 * navigate 是异步的，waitFor 可能在**旧文档**上就通过了 ——
 * 旧文档的全局变量本来就有值，条件立即成立，
 * 于是后续操作打在了即将被替换的旧页面上，随后被新页面覆盖。
 * 表现是「偶发失败」：断言读到的状态是别的页面的，极难归因。
 *
 * 判据：导航前在旧文档打一个标记，新文档里它必然是 undefined。
 * 再叠加 __initDone（app.js 在 restoreNav 跑完后置位）确认初始化也结束了。
 */
async function navigateReady(cdp, url, timeout = 15000) {
  await cdp.evaluate(`(() => { try { window.__navMark = 1; } catch (e) {} })()`).catch(() => {});
  await cdp.navigate(url);
  await waitFor(cdp, `window.__navMark === undefined && window.__initDone === true`, timeout);
  await sleep(150);
}

/**
 * 刷新当前页面并等它就绪。
 *
 * 与 navigateReady 的区别：不改 URL —— 用于打开的是子页面（歌词悬浮窗等）的测试，
 * 导航到主页面会把子页面换掉，元素全都不存在了。
 */
async function reloadReady(cdp, timeout = 15000) {
  await cdp.evaluate(`(() => { try { window.__navMark = 1; } catch (e) {} })()`).catch(() => {});
  await cdp.evaluate(`location.reload()`).catch(() => {});
  await waitFor(cdp, `window.__navMark === undefined`, timeout);
  await sleep(150);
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
    // 老脚本（round41–97 等约 50 个）结尾只调 ck.report()，没把返回值转成退出码 ——
    // 断言失败仍 exit 0，runner 记成通过（实测 round41 22/23、round50 13/14 都被吞）。
    // 在这里兜底设 exitCode：失败 = 1；成功不碰（保持默认 0）。
    // 显式 process.exit(ck.items.every(...) ? 0 : 1) 的新脚本不受影响（显式值覆盖）。
    if (failed.length && typeof process !== 'undefined') process.exitCode = 1;
    return failed.length === 0;
  }
}

/**
 * 跨轮次持久化污染是全量回归假失败的头号原因：
 * 上一轮测试把某个用户偏好改成非默认值（如「放歌方式=双击」、
 * 「列表点击行为=追加到队列」），下一轮没归零就继承了那个状态，
 * 于是「单击点击歌曲应播放」这类断言必然失败。
 *
 * 这里统一归零「用户偏好类」键（行为/外观/排序），数据类键
 * （收藏/历史/歌单/下载）不动 —— 那些由各测试自己准备。
 */
const PREFERENCE_KEYS = [
  'mf_nav_state', 'mf_theme', 'mf_accent', 'mf_quality', 'mf_quality_missing',
  'mf_volume', 'mf_remember_volume', 'mf_playback_rate', 'mf_repeat_mode',
  'mf_play_error', 'mf_auto_load_more', 'mf_auto_sources', 'mf_source_choice',
  'mf_source_status', 'mf_source_fails', 'mf_history_max', 'mf_hidden_cols',
  'mf_click_mode', 'mf_case_sensitive', 'mf_play_trigger', 'mf_plugin_view',
  'mf_plugin_order', 'mf_local_view', 'mf_list_view', 'mf_collapsed_groups',
  'mf_dl_config', 'mf_lyric_font',
  // 用户数据键：跨轮不归零会污染断言（如关联歌词残留上一轮的 key，
  // 换源降级就地替换歌对象后 unlink 删的是新 key，旧 key 永远残留）
  'mf_linked_lyrics', 'mf_favorites', 'mf_history', 'mf_recent_plays',
  'mf_sheets', 'mf_downloads', 'mf_starred_sheets', 'mf_ver_checked',
];
async function resetState(cdp) {
  await cdp.evaluate(`(() => {
    const keys = ${JSON.stringify(PREFERENCE_KEYS)};
    keys.forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
    // API 缓存键是动态生成的（mf_api_/api/xxx?...），不是单个 mf_api_cache。
    // 只删一个固定键会让上一轮的搜索/歌词/播放地址缓存残留到下一轮，
    // 于是「改了上游数据再验证」的断言读到旧值，制造假失败。
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('mf_api_'))
        .forEach((k) => localStorage.removeItem(k));
    } catch (e) {}
    // hash 也要清：reload 会保留 hash，而 init() 里「hash 深链优先于 nav 状态」——
    // 上一轮停在 #theme 的页面会把这一轮劫持到设置页，
    // 于是断言「导航 view 是 xxx」读到 theme，制造跨轮次假失败。
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  })()`);
  // **IndexedDB 也要清**：本地音乐（musicfree_local_music）存在 IndexedDB 里，
  // 不在 localStorage 的清理范围内。上一轮导入的文件没删干净 → 下一轮
  // 「本地文件按「歌手 - 标题」解析」断言会读到多出来的 k1/k2/k3 而失败。
  // 实测：清掉 IndexedDB 后 round68 从 12/14 变 14/14。
  //
  // 用 CDP 的 Storage.clearDataForOrigin 而不是页面内 indexedDB.deleteDatabase：
  // 应用自己持有 IndexedDB 连接，页面内删除会卡在 onblocked（只能超时兜底，
  // 于是删不干净 → 表现为「11/14、12/14、14/14 随机跳」）。
  // 浏览器级清理不受页面连接影响。
  try {
    const origin = await cdp.evaluate(`location.origin`);
    await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "indexeddb" });
  } catch (e) { /* 清理失败不该让整轮测试挂掉 */ }
  // 光删 localStorage 不够：页面内存里的偏好变量（playTriggerMode / clickMusicList 等）
  // 是在脚本加载时读进去的，不重载就还是旧值 —— 归零了却仍按旧行为跑。
  // 这里重载页面，让所有内存状态从（已归零的）存储重新初始化。
  // reload 也会换文档：先在旧文档打标记，等新文档（标记消失）再继续。
  // 不用 __initDone 判断 —— reload 未完成时旧文档的 __initDone 已经是 true，
  // 条件会立即成立，后续操作打在即将被替换的旧页面上。
  await cdp.evaluate(`(() => { try { window.__resetMark = 1; } catch (e) {} })()`).catch(() => {});
  await cdp.evaluate(`location.reload()`).catch(() => {});
  await waitFor(cdp, `window.__resetMark === undefined && window.__initDone === true`, 15000).catch(() => {});
  await sleep(150);
  // **再删一次并再 reload 一次**：
  // reload 会触发 init() 里的 switchView（写 nav={view:"search"}），
  // 旧页面 pending 的异步写回也可能在这期间落地 —— 只删一次会留下残留。
  // 残留的代价很实在：nav 里留着上一轮的 sub（例如上一轮停在歌手页，
  // nav.sub.type="artist"），restoreNav 会把它当成「用户上次停在这个子页面」
  // 恢复，断言读到别的视图。
  //
  // 光「删了但不再 reload」也不够：init() 早已跑完，它的 restoreNav 已经
  // 读过旧 nav 并写回过；删完之后页面内存里仍然是「恢复过某个子页面」的状态，
  // 而且之后任何异步写回都可能再写一次。
  // **再 reload 一次**才是干净起点：这一次 init() 读到的 nav 已经是空的，
  // 不会恢复任何东西。
  //
  // 等初始化结束再删：init() 内部有网络 await，restoreNav 在它 resolve 之后
  // 才跑，restoreNav 里的 saveNav 会写 nav。等它彻底结束再删，才不会撞车
  // （撞车表现为「断言读到的 nav 是 undefined」，而且是偶发的 —— 极难归因）。
  await waitFor(cdp, `window.__initDone === true`, 15000).catch(() => {});
  await cdp.evaluate(`(() => {
    ${JSON.stringify(PREFERENCE_KEYS)}.forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  })()`).catch(() => {});
  await sleep(200);
  // **不再做第二次 reload**：
  // 第一次 reload 后 init() 读到的 nav 已经是空的 → 它不会恢复任何子页面，
  // 只会写一个 {view:"search"}（无 sub）—— 上面那次删除正好把它清掉。
  // 页面内存里「已恢复过某个子页面」的状态已经不存在（因为 nav 是空的，没有 sub 可恢复）。
  // 省掉第二次 reload 每个脚本能省 2~3 秒（147 个脚本 → 全量回归快 8 分钟）。
  //
  // 再清一次 hash：reload 前清的那次可能被页面里 pending 的
  // 异步任务（switchView 之类）用 pushState 覆盖掉。
  // hash 残留的代价很实在：init() 里 hash 深链优先 → 上一轮停在 #settings
  // 的页面会把这一轮劫持到设置页，断言「导航 view 是 xxx」读到 settings。
  await cdp.evaluate(`(() => { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} })()`).catch(() => {});
  await sleep(150);
}

/**
 * 取页面里某个元素的文本。
 *
 * 为什么不直接 `(await cdp.evaluate(...)).includes(...)`：
 * await 的优先级低于成员访问 —— `await cdp.evaluate(x).includes(y)` 会先求值
 * `cdp.evaluate(x).includes(y)`（在 Promise 上调 includes → undefined），
 * 再 await 整个结果，运行时直接抛 "cdp.evaluate(...).includes is not a function"。
 * 这个坑在几十个脚本里反复出现，所以统一用这个辅助函数。
 */
async function text(cdp, selector) {
  return String(await cdp.evaluate(`(document.querySelector(${JSON.stringify(selector)})||{}).textContent||''`));
}
/** 判断页面里某元素的文本是否包含子串 */
async function textHas(cdp, selector, needle) {
  return (await text(cdp, selector)).includes(needle);
}


/**
 * 取「按索引存储的派生状态」迁移函数源码，给用 vm 跑函数片段的老测试用。
 *
 * 这些测试把 app.js 里某个函数切出来单独跑，早期版本里迁移逻辑是内联在
 * 各函数里的，切出来就能跑；后来统一抽成 remapSelectionStates / remapQueueIndexes，
 * 单独切一个函数就会 ReferenceError。这里把三个 helper 一起拼进沙箱，
 * 让老测试继续验证「重排/删除后索引怎么走」，而不是验证「函数能不能找到」。
 */
function selectionHelperSrc(app) {
  const s = app.indexOf('function remapShuffleHistory(');
  const e = app.indexOf('let playbackRate = Number(', s);
  if (s < 0 || e < 0) throw new Error('app.js 里找不到迁移函数源码区间');
  // 沙箱里这些状态原本由测试自己塞进 ctx；缺失时补个默认值，
  // 但**不能直接 var x = ...**（会盖掉测试传进来的值）。
  const prelude = `var __g = this;
if (__g.shuffleHistory === undefined) __g.shuffleHistory = [];
if (__g.queueSelection === undefined) __g.queueSelection = new Set();
if (__g.lastQueueSelected === undefined) __g.lastQueueSelected = -1;
if (__g.selectedRows === undefined) __g.selectedRows = new Set();
if (__g.lastSelectedRow === undefined) __g.lastSelectedRow = -1;
`;
  return prelude + app.slice(s, e);
}

module.exports = { CDP, BASE, sleep, listTargets, newTarget, closeTarget, attach, openPage, waitFor, navigateReady, reloadReady, collectErrors, Checks, resetState, text, textHas, selectionHelperSrc };
