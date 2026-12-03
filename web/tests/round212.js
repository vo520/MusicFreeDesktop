/* 第212轮：/api/static 通道的边界——未知 key、路径穿越、带扩展名 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第212轮 静态通道边界');
  const bad = [
    '/api/static/app.js', '/api/static/../server.js', '/api/static/%2e%2e/server.js',
    '/api/static/unknown', '/api/static/', '/api/static/style.css',
  ];
  for (const url of bad) {
    const r = await fetch(BASE + url);
    ck.ok(r.status === 404, url + ' → 404', String(r.status));
    await r.arrayBuffer().catch(() => {});
    await new Promise((r2) => setTimeout(r2, 40));
  }
  // 合法 key 全部可用
  const keys = ['ver', 'app', 'style', 'hls', 'lyricjs', 'lyriccss', 'mini', 'minicss'];
  for (const k of keys) {
    const r = await fetch(`${BASE}/api/static/${k}`);
    ck.ok(r.status === 200, '/api/static/' + k + ' → 200', String(r.status));
    await r.arrayBuffer().catch(() => {});
    await new Promise((r2) => setTimeout(r2, 40));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
