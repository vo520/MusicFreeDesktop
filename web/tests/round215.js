/* 第215轮：安全响应头在所有路径上一致（含 404、预检、静态） */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

const EXPECT = [
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'strict-origin-when-cross-origin'],
  ['x-frame-options', 'SAMEORIGIN'],
];

(async () => {
  const ck = new Checks('第215轮 安全响应头覆盖');
  const urls = [
    '/api/plugins', '/api/version', '/api/nonexistent', '/app.js', '/api/home',
  ];
  for (const url of urls) {
    const r = await fetch(BASE + url);
    for (const [h, v] of EXPECT) {
      ck.ok(String(r.headers.get(h) || '').toLowerCase() === v.toLowerCase(), url + ' ' + h, String(r.headers.get(h)));
    }
    await r.arrayBuffer().catch(() => {});
  }
  // OPTIONS 预检响应同样带安全头
  const pre = await fetch(`${BASE}/api/plugins`, { method: 'OPTIONS', headers: { Origin: 'https://evil.com' } });
  ck.ok(pre.headers.get('x-content-type-options') === 'nosniff', '预检响应带 nosniff');
  await pre.arrayBuffer().catch(() => {});
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
