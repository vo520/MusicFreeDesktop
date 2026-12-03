/* 第173轮：CORS 预检与安全响应头在本次重构后不回退 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第173轮 站点安全边界');
  const origin = new URL(BASE).origin;
  const allowed = await fetch(`${BASE}/api/version`, { method: 'OPTIONS', headers: { Origin: origin } });
  ck.ok(allowed.status === 204, '同源预检 204', String(allowed.status));
  await allowed.arrayBuffer().catch(() => {});

  const denied = await fetch(`${BASE}/api/version`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  ck.ok(denied.status === 403, '异源预检 403', String(denied.status));
  await denied.arrayBuffer().catch(() => {});

  const r = await fetch(`${BASE}/api/version`);
  for (const [header, label] of [
    ['x-content-type-options', 'nosniff'],
    ['referrer-policy', 'Referrer-Policy'],
    ['x-frame-options', 'X-Frame-Options'],
    ['permissions-policy', 'Permissions-Policy'],
  ]) {
    ck.ok(!!r.headers.get(header), `${label} 已下发`, String(r.headers.get(header)));
  }
  ck.ok(r.headers.get('cache-control')?.includes('no-store'), '版本接口不被缓存');
  await r.arrayBuffer().catch(() => {});

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
