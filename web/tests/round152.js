/* 第156轮：源站缓存的清理、限流与代次 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

async function post(path) {
  const r = await fetch(BASE + path, { method: 'POST' });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, text, data };
}
async function get(path) {
  const r = await fetch(BASE + path);
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, text, data };
}

(async () => {
  const ck = new Checks('第156轮 缓存清理与限流');

  // 1) 清缓存成功
  const c1 = await post('/api/clear-cache');
  ck.ok(c1.status === 200, '清缓存返回 200', `${c1.status} ${c1.text.slice(0, 80)}`);
  ck.ok(c1.data?.ok === true, '清缓存返回 ok', c1.text.slice(0, 100));
  ck.ok(typeof c1.data?.cleared === 'number', '返回清理条数', c1.text.slice(0, 100));

  // 2) 频繁清缓存被限流（每窗口 3 次）
  let got429 = false;
  for (let i = 0; i < 5; i++) {
    const r = await post('/api/clear-cache');
    if (r.status === 429) { got429 = true; ck.ok(/频繁/.test(r.data?.error || ''), '限流提示是人话', r.text.slice(0, 100)); break; }
  }
  ck.ok(got429, '频繁清缓存被限流');

  // 3) 限流响应带 status 语义
  const limit = await post('/api/clear-cache');
  ck.ok(limit.status === 429, '限流状态码是 429', String(limit.status));

  // 4) 清缓存后接口仍正常（缓存重建而非损坏）
  const p = await get('/api/plugins');
  ck.ok(p.status === 200 && Array.isArray(p.data?.plugins), '清缓存后插件接口正常', p.text.slice(0, 80));

  // 5) 搜索接口清缓存后仍可用
  const s = await get('/api/search?keyword=test&page=1');
  ck.ok(s.status === 200, '清缓存后搜索接口 200', `${s.status} ${s.text.slice(0, 60)}`);

  // 6) 缓存头：/api/clear-cache 必须 no-store
  const r = await fetch(BASE + '/api/clear-cache', { method: 'POST' });
  ck.ok((r.headers.get('cache-control') || '').includes('no-store'), '清缓存响应 no-store', r.headers.get('cache-control'));

  // 7) 版本接口不受清缓存影响
  const v = await get('/api/version');
  ck.ok(v.status === 200 && !!v.data?.appJs, '版本接口正常', v.text.slice(0, 80));

  process.exit(ck.report() ? 0 : 1);
})();
