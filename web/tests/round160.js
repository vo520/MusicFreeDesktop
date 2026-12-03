/* 第164轮：安全响应头覆盖所有响应路径（成功/错误/限流/代理） */
'use strict';
const http = require('http');
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';
const U = new URL(BASE);

function raw(path, method = 'GET', headers = {}, body = null) {
  return new Promise((resolve) => {
    const req = http.request({ host: U.hostname, port: U.port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', (e) => resolve({ status: 0, headers: {}, text: e.message }));
    if (body) req.write(body);
    req.end();
  });
}
function checkHeaders(ck, r, label) {
  ck.ok(r.headers['x-content-type-options'] === 'nosniff', `${label} nosniff`, String(r.headers['x-content-type-options']));
  ck.ok(!!r.headers['referrer-policy'], `${label} Referrer-Policy`, String(r.headers['referrer-policy']));
  ck.ok(!!r.headers['x-frame-options'], `${label} X-Frame-Options`, String(r.headers['x-frame-options']));
  ck.ok(!!r.headers['permissions-policy'], `${label} Permissions-Policy`, String(r.headers['permissions-policy']));
}

(async () => {
  const ck = new Checks('第164轮 安全头覆盖范围');
  checkHeaders(ck, await raw('/api/version'), '成功响应');
  checkHeaders(ck, await raw('/api/nonexistent'), '404 错误');
  checkHeaders(ck, await raw('/api/toplist?platform=NotExist&id=1'), '业务错误');

  // 限流 429：先打满桶，再检查头
  await Promise.all(Array.from({ length: 60 }, () => raw('/api/version')));
  const limited = await raw('/api/version');
  ck.ok(limited.status === 429, '构造出限流响应', String(limited.status));
  if (limited.status === 429) checkHeaders(ck, limited, '429 限流');

  // OPTIONS 预检（403 路径）
  const opts = await raw('/api/version', 'OPTIONS', { Origin: 'https://evil.example' });
  ck.ok(opts.status === 403, '跨源预检被拒', String(opts.status));
  checkHeaders(ck, opts, 'OPTIONS 拒绝');

  // 代理错误路径（白名单外的域名）—— 等限流窗口归零，避免 429 掩盖真实状态码
  await new Promise((r) => setTimeout(r, 1300));
  const proxy = await raw('/api/proxy?url=' + encodeURIComponent('http://192.168.1.1/x.png'));
  ck.ok(proxy.status === 502 || proxy.status === 403, '内网代理被拒', String(proxy.status));
  checkHeaders(ck, proxy, '代理错误');

  process.exit(ck.report() ? 0 : 1);
})();
