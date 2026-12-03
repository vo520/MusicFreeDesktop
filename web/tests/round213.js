/* 第213轮：静态目录不越权暴露源码与配置文件 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第213轮 静态目录越权防护');
  const bad = [
    '/server.js', '/../server.js', '/..%2fserver.js', '/package.json',
    '/../package.json', '/.env', '/../.env', '/../tests/cdp-lib.js',
    '/../.git/config', '/public/../server.js', '/%2e%2e/server.js',
  ];
  for (const url of bad) {
    const r = await fetch(BASE + url);
    const body = await r.text().catch(() => '');
    ck.ok(r.status === 404 || r.status === 403, url + ' → ' + r.status, r.status);
    ck.ok(!body.includes('app.listen') && !body.includes('require('), url + ' 未泄露源码');
    // 限流是每 IP 每秒 40 次；本脚本连续打 12+ 个 URL，容易被限流误伤。
    // 放慢节奏，避免把「编排问题」误判成「越权防护失效」。
    await new Promise((r2) => setTimeout(r2, 40));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
