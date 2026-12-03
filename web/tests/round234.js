/* 第234轮：插件列表接口的响应形状与稳定性 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第234轮 插件接口响应');
  const r = await fetch(BASE + '/api/plugins');
  const d = await r.json();
  ck.ok(r.status === 200, '返回 200', String(r.status));
  ck.ok(Array.isArray(d.plugins), 'plugins 是数组');
  ck.ok(d.plugins.length > 0, '插件列表非空', String(d.plugins.length));
  const p = d.plugins[0];
  ck.ok(typeof p.name === "string" && p.name.length > 0, '插件有名字');
  ck.ok(typeof p.hash === "string" && p.hash.length === 64, '插件有 sha256 内容哈希', String(p.hash).slice(0, 12));
  ck.ok(Array.isArray(p.methods), 'methods 是数组');
  // 两次请求结果一致（缓存不产生漂移）
  const r2 = await fetch(BASE + '/api/plugins?_t=' + Date.now());
  const d2 = await r2.json();
  ck.ok(JSON.stringify(d.plugins) === JSON.stringify(d2.plugins), '两次请求结果一致');
  ck.ok(String(r.headers.get('cache-control') || '').includes('max-age=600'), '成功列表仍可缓存');
  await r2.arrayBuffer().catch(() => {});
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
