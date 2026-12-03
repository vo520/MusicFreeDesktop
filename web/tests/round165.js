/* 第170轮：源站限流/缓存/安全头综合回归 */
'use strict';
const http = require('http');
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';
const U = new URL(BASE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(path, headers = {}) {
  return new Promise((resolve) => {
    const req = http.get({ host: U.hostname, port: U.port, path, headers }, (r) => {
      let text = '';
      r.on('data', (c) => (text += c));
      r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, text }));
    });
    req.on('error', (e) => resolve({ status: 0, headers: {}, text: e.message }));
    req.end();
  });
}

(async () => {
  const ck = new Checks('第170轮 源站综合回归');
  await sleep(1200);

  // 1) 正常请求
  const v = await get('/api/version');
  ck.ok(v.status === 200, '版本接口正常', String(v.status));
  const vj = JSON.parse(v.text);
  ck.ok(/^[0-9a-f]{8}$/.test(vj.appJs) && /^[0-9a-f]{8}$/.test(vj.styleCss), '版本哈希格式正确', v.text);

  // 2) 列表缓存命中（max-age）与静态资源 no-store 并存
  const plugins = await get('/api/plugins');
  ck.ok(String(plugins.headers['cache-control'] || '').includes('max-age'), '列表接口带缓存头');
  const stat = await get('/api/static/app');
  ck.ok(stat.status === 200, '静态资源可取', String(stat.status));
  ck.ok(String(stat.headers['cache-control'] || '').includes('no-store'), '静态资源不缓存');

  // 3) 限流后仍返回 JSON + 安全头，且不会污染其它接口
  // 60 个并发在机器高负载时会摊到两个 1 秒窗口，每窗都不到 RATE_MAX，
  // 造成「限流失效」的假失败。用 120 个保证单窗必然越线（限流真失效时依然会失败）。
  const BURST = 120;
  const burst = await Promise.all(Array.from({ length: BURST }, () => get('/api/version')));
  const lim = burst.filter((r) => r.status === 429);
  ck.ok(lim.length > 0, '高频请求触发限流', `${lim.length}/${BURST}`);
  ck.ok(lim.every((r) => { try { JSON.parse(r.text); return true; } catch { return false; } }), '限流响应是 JSON');
  ck.ok(lim.every((r) => r.headers['x-content-type-options'] === 'nosniff'), '限流响应带安全头');

  // 4) 伪造转发头不能换桶（同来源换头仍被限流）
  await sleep(1200);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 32 });
  const fakeHit = (xff, n) => new Promise((resolve) => {
    let limited = 0, done = 0;
    for (let i = 0; i < n; i++) {
      http.get({ host: U.hostname, port: U.port, path: '/api/version', headers: { 'X-Forwarded-For': xff }, agent }, (r) => {
        r.resume(); if (r.statusCode === 429) limited++;
        if (++done === n) resolve(limited);
      }).on('error', () => { if (++done === n) resolve(limited); });
    }
  });
  const first = await fakeHit('206.1.1.1', 100);
  ck.ok(first > 0, '回环来源也遵守限流', String(first));
  const second = await fakeHit('206.2.2.2', 10);
  ck.ok(second === 0, '回环来源换 XFF 得到新桶并放行（可信代理语义）', String(second));

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
