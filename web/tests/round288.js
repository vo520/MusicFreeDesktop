/* 第288轮：缓存命中路径不受超时影响（不能因加了超时而误伤快路径） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第288轮 缓存命中路径');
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
  let fetchCalled = false;
  const ctx = {
    console, cacheRead: () => ({ cached: true }), cacheWrite: () => {},
    API_TIMEOUT_MS: 30000,
    fetch: () => { fetchCalled = true; return Promise.resolve({ ok: true, json: async () => ({}) }); },
    navigator: { onLine: true },
    Date, encodeURIComponent, setTimeout, clearTimeout, JSON, Error, AbortController,
  };
  vm.runInNewContext(src + '\nglobalThis.api = api;', ctx);
  const r = await ctx.api('/api/x');
  ck.ok(!fetchCalled, '缓存命中不发请求');
  ck.ok(r && r.cached === true, '返回缓存内容');
  // fresh 模式必须绕过缓存
  const ctx2 = {
    console, cacheRead: () => ({ cached: true }), cacheWrite: () => {},
    API_TIMEOUT_MS: 30000,
    fetch: () => { fetchCalled = true; return Promise.resolve({ ok: true, json: async () => ({ fresh: 1 }) }); },
    navigator: { onLine: true },
    Date, encodeURIComponent, setTimeout, clearTimeout, JSON, Error, AbortController,
  };
  vm.runInNewContext(src + '\nglobalThis.api = api;', ctx2);
  const r2 = await ctx2.api('/api/x', null, { fresh: true });
  ck.ok(fetchCalled, 'fresh 模式绕过缓存');
  ck.ok(r2 && r2.fresh === 1, 'fresh 返回新数据');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
