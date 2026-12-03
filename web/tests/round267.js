/* 第267轮：静态资源豁免限流（版本自检不能被限流打死） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第267轮 静态资源豁免限流');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // 源码守卫：豁免必须限定在 /api/static/ 前缀
  const s = src.indexOf('const rateLimit = new Map()');
  const seg = src.slice(s, s + 3000);
  ck.ok(/req\.path\.startsWith\("\/api\/static\/"\)/.test(seg), '静态资源路径被豁免');
  ck.ok(/return next\(\)/.test(seg.slice(seg.indexOf('startsWith("/api/static/")'), seg.indexOf('startsWith("/api/static/")') + 300)),
    '豁免后直接放行');
  // 豁免必须在 bucket.count++ 之前
  const exemptPos = seg.indexOf('startsWith("/api/static/")');
  const countPos = seg.indexOf('bucket.count++');
  ck.ok(exemptPos > 0 && countPos > 0 && exemptPos < countPos, '豁免判断在计数之前');
  // 不能放宽 API
  ck.ok(!/startsWith\("\/api\/"\)/.test(seg), '未放开整个 /api/ 前缀');
  ck.ok(!/RATE_MAX = \d{3,}/.test(src), '未通过调大阈值绕过');

  // 实测：并发 60 次静态资源全部 200
  const results = await Promise.all(Array.from({ length: 60 }, async () => {
    const r = await fetch(BASE + '/api/static/ver');
    await r.arrayBuffer().catch(() => {});
    return r.status;
  }));
  ck.ok(results.every((x) => x === 200), '静态资源并发 60 次全部 200',
    results.filter((x) => x !== 200).length + ' 次非 200');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
