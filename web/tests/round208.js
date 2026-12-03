/* 第208轮：同源请求要拿到 CORS 响应头，跨源不得拿到 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第208轮 CORS 响应头');
  const same = await fetch(`${BASE}/api/plugins`, { headers: { Origin: 'http://127.0.0.1:8080' } });
  const acao = same.headers.get('access-control-allow-origin');
  ck.ok(acao === 'http://127.0.0.1:8080', '同源下发 Allow-Origin', String(acao));
  ck.ok(/Origin/i.test(same.headers.get('vary') || ''), '下发 Vary: Origin', same.headers.get('vary'));
  ck.ok(same.headers.get('access-control-allow-methods') !== null, '下发 Allow-Methods');
  await same.arrayBuffer().catch(() => {});

  const cross = await fetch(`${BASE}/api/plugins`, { headers: { Origin: 'https://evil.com' } });
  ck.ok(cross.headers.get('access-control-allow-origin') === null, '跨源不下发 Allow-Origin');
  await cross.arrayBuffer().catch(() => {});
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
