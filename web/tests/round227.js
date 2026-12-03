/* 第227轮：插件列表缓存时效——服务端与前端 TTL 都必须短 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第227轮 插件列表 TTL');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // TTL 值可能是 "30 * 1000" 这类表达式，需安全求值
  const evalNum = (expr) => {
    try { return Function('"use strict";return (' + expr + ')')(); } catch { return NaN; }
  };
  // 服务端 LIST_TTL
  const s = src.indexOf('const LIST_TTL = {');
  const seg = src.slice(s, s + 900);
  const m = seg.match(/"\/api\/plugins":\s*([^,\n]+)/);
  ck.ok(!!m, '服务端有 /api/plugins 的 TTL');
  if (m) {
    const ttl = evalNum(m[1].trim());
    ck.ok(ttl > 0 && ttl <= 60 * 1000, '服务端 TTL ≤ 60 秒（插件一改就生效）', m[1]);
  }
  // 前端 API_TTL
  const a = app.indexOf('const API_TTL = {');
  const aseg = app.slice(a, a + 900);
  const am = aseg.match(/"\/api\/plugins":\s*([^,\n]+)/);
  ck.ok(!!am, '前端有 /api/plugins 的 TTL');
  if (am) {
    const ttl = evalNum(am[1].trim());
    ck.ok(ttl > 0 && ttl <= 60 * 1000, '前端 TTL ≤ 60 秒', am[1]);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
