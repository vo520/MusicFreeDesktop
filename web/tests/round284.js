/* 第284轮：前端 api() 实测 —— 缓存命中不超时、挂起请求会超时 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第284轮 api() 超时实测');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 抽取 api() 的完整函数体。
  // 坑：函数头 `async function api(url, options, opts = {})` 里就有一个 {}，
  // 从它开始配对大括号会少算一层 → 提前截断 → 语法错误。
  // 正确做法：先跳过参数列表（用括号配对找到参数列表结束的 ')'），
  // 再从它后面的第一个 '{' 开始按大括号配对。
  const s = app.indexOf('async function api(');
  let p = app.indexOf('(', s), paren = 0, bodyStart = -1;
  for (let i = p; i < app.length; i++) {
    if (app[i] === '(') paren++;
    else if (app[i] === ')') { paren--; if (paren === 0) { bodyStart = app.indexOf('{', i); break; } }
  }
  let depth = 0, end = -1;
  for (let i = bodyStart; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  const src = app.slice(s, end);
  ck.ok(end > 0, '定位到 api() 函数体');

  // 沙箱：fetch 挂起，验证会被 abort
  let aborted = false, signal = null;
  const ctx = {
    console,
    cacheRead: () => null,
    cacheWrite: () => {},
    API_TIMEOUT_MS: 50,
    fetch: (u, o) => { signal = o && o.signal; return new Promise((_, rej) => {
      signal.addEventListener('abort', () => { aborted = true; const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
    }); },
    navigator: { onLine: true },
    Date, encodeURIComponent, setTimeout, clearTimeout, JSON, Error, AbortController,
  };
  vm.runInNewContext(src + '\nglobalThis.api = api;', ctx);
  const t0 = Date.now();
  let err = null;
  try { await ctx.api('/api/x'); } catch (e) { err = e; }
  const dt = Date.now() - t0;
  ck.ok(!!err, '挂起的请求最终抛错');
  ck.ok(aborted, '确实调用了 abort');
  // 超时后 api() 会把 AbortError 转成带 status=504 的业务错误（不是原样抛出）——
  // 这正是设计：调用方靠 status 区分「超时(504)」与「断网(0)」。
  ck.ok(err && err.status === 504, '超时转换为 status=504', err && err.status);
  ck.ok(err && err.timeout === true, '带 timeout 标记');
  ck.ok(err && /超时/.test(err.message), '文案说明是超时', err && err.message);
  ck.ok(dt < 3000, '在超时时间内结束', dt + 'ms');
  ck.ok(!!signal, 'fetch 收到了 signal');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
