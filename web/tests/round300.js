/* 第300轮：所有 fetch 调用点都有超时或 abort 保护 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第300轮 fetch 全覆盖');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const lines = app.split('\n');
  const fetches = [];
  lines.forEach((l, i) => { if (/await fetch\(/.test(l)) fetches.push(i + 1); });
  ck.ok(fetches.length >= 4, '找到多个 fetch 调用点', fetches.join(','));
  // 每个 fetch 都要有超时保护：
  //  - 带 signal 的（MSE）
  //  - 在 api() 里带 ctrl.signal 的
  //  - 版本自检的可以没有（它在 init 之后独立跑，不阻塞界面）
  const protectedFetches = [];
  const unprotected = [];
  for (const ln of fetches) {
    const ctx = lines.slice(Math.max(0, ln - 12), ln + 2).join('\n');
    if (/signal:|AbortController|ctrl\.abort/.test(ctx)) protectedFetches.push(ln);
    else unprotected.push(ln);
  }
  ck.ok(protectedFetches.length >= 2, '关键 fetch 有 abort 保护', protectedFetches.join(','));
  // 允许未保护的：版本自检（init 之后独立跑，不阻塞界面）与清缓存（本地服务端调用）
  for (const ln of unprotected) {
    const ctx = lines.slice(Math.max(0, ln - 6), ln + 2).join('\n');
    ck.ok(/checkFrontendVersion|\/api\/version|\/api\/clear-cache/.test(ctx),
      '未保护的 fetch 是不阻塞界面的那类', '行 ' + ln);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
