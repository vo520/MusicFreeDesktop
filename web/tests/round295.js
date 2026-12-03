/* 第295轮：接口缓存层不受超时改动影响 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第295轮 缓存层回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  ck.ok(/function cacheRead\(/.test(app), '缓存读取函数仍在');
  ck.ok(/function cacheWrite\(/.test(app), '缓存写入函数仍在');
  // 缓存命中必须在 fetch 之前返回
  const s = app.indexOf('async function api(');
  const seg = app.slice(s, s + 1600);
  const cachePos = seg.indexOf('cacheRead');
  const fetchPos = seg.indexOf('await fetch(');
  ck.ok(cachePos > 0 && fetchPos > 0 && cachePos < fetchPos, '缓存命中在 fetch 之前返回');
  // 形状校验
  ck.ok(/isCacheShapeValid/.test(app), '缓存形状校验仍在');
  const cr = app.slice(app.indexOf('function cacheRead'), app.indexOf('function cacheRead') + 1500);
  ck.ok(/delete\(\)|\.removeItem|delete /.test(cr), '坏缓存会自愈');
  // 服务端缓存头
  ck.ok(/no-store/.test(src), '服务端仍有 no-store');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
