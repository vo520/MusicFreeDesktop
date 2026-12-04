/* 第345轮：全局错误兜底不能刷屏（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第345轮 错误兜底克制');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // window.onerror 兜底存在且克制
  ck.ok(/window\.addEventListener\("error"/.test(app), '有全局错误兜底');
  ck.ok(/window\.addEventListener\("unhandledrejection"/.test(app), '有 Promise 拒绝兜底');
  // 兜底逻辑在 reportUnexpected 里
  const s = app.indexOf('function reportUnexpected(');
  ck.ok(s > 0, '有 reportUnexpected');
  const seg = app.slice(s, s + 1200);
  ck.ok(/AbortError/.test(seg), '过滤主动中止');
  ck.ok(/lastErrorToastAt/.test(seg) && /< 1500/.test(seg), '有防抖');
  ck.ok(!/localStorage\.setItem[^)]*error/.test(seg), '不上传用户数据');
  ck.ok(/try \{ toast\(/.test(seg), '兜底自身不抛错');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
