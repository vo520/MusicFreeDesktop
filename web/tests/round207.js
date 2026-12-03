/* 第207轮：同源 CORS 预检——公网 https Origin 不再被误判跨源 */
'use strict';
const { Checks } = require('./cdp-lib');
const http = require('http');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

// Node 的 fetch 把 Host 列为 forbidden header，无法覆盖；
// 要模拟公网路径（Host=域名）必须用原生 http.request 显式设置。
function preflight(origin, host) {
  return new Promise((resolve, reject) => {
    const u = new URL(BASE);
    const headers = { Origin: origin };
    if (host) headers.Host = host;
    const req = http.request({
      hostname: u.hostname, port: u.port || 80, path: '/api/plugins',
      method: 'OPTIONS', headers,
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  const ck = new Checks('第207轮 同源 CORS 预检');
  // 模拟公网路径：Host 头为域名，Origin 为 https 同域
  ck.ok(await preflight('https://music.ytn520.top', 'music.ytn520.top') === 204, '公网同源 https 预检 204');
  // 本机同源
  ck.ok(await preflight('http://127.0.0.1:8080') === 204, '本机同源 http 预检 204');
  // 协议不同但 host 相同 → 仍算同源（host 判据）
  ck.ok(await preflight('http://music.ytn520.top', 'music.ytn520.top') === 204, '同 host 不同协议仍同源');
  // 真正跨域
  ck.ok(await preflight('https://evil.com', 'music.ytn520.top') === 403, '跨域 Origin 403');
  ck.ok(await preflight('https://evil.com') === 403, '无 Host 匹配时跨域 403');
  // 无 Origin 的预检不放行
  const r = await fetch(`${BASE}/api/plugins`, { method: 'OPTIONS' });
  ck.ok(r.status === 403, '无 Origin 预检 403', String(r.status));
  await r.arrayBuffer().catch(() => {});
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
