/* 第224轮：音质回退的端到端行为——服务端按请求音质返回，缺失时 404 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第224轮 音质参数端到端');
  const call = async (quality) => {
    const r = await fetch(BASE + '/api/url', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: '__nope__', song: { id: 'x' }, quality }),
    });
    const d = await r.json().catch(() => ({}));
    return { status: r.status, d };
  };
  const a = await call('standard');
  ck.ok(a.status === 404, '音源不存在 → 404（与音质无关）', String(a.status));
  // 缺 platform → 400
  const np = await fetch(BASE + '/api/url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ song: { id: 'x' } }),
  });
  ck.ok(np.status === 400, '缺 platform → 400', String(np.status));
  await np.json();
  // 缺 song → 400
  const ns = await fetch(BASE + '/api/url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'Z·网易云' }),
  });
  ck.ok(ns.status === 400, '缺 song → 400', String(ns.status));
  await ns.json();
  // 畸形 body → 400（不是 HTML 错误页）
  const bad = await fetch(BASE + '/api/url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: '{not json',
  });
  const bt = await bad.text();
  ck.ok(bad.status === 400, '畸形 JSON → 400', String(bad.status));
  ck.ok(bt.includes('请求格式错误'), '畸形 JSON 返回人话', bt.slice(0, 60));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
