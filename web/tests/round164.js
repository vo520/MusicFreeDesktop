/* 第169轮：内部后台刷新令牌不可伪造，且畸形头不会导致 500 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { Checks } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const U = new URL(process.env.MF_URL || 'http://127.0.0.1:8080');

function hit(header, n) {
  return new Promise((resolve) => {
    let ok = 0, limited = 0, serverError = 0, done = 0;
    const agent = new http.Agent({ keepAlive: true, maxSockets: 32 });
    for (let i = 0; i < n; i++) {
      const headers = header ? { 'x-mf-bg': header } : {};
      http.get({ host: U.hostname, port: U.port, path: '/api/version', headers, agent }, (r) => {
        r.resume();
        if (r.statusCode === 200) ok++;
        else if (r.statusCode === 429) limited++;
        else if (r.statusCode >= 500) serverError++;
        if (++done === n) resolve({ ok, limited, serverError });
      }).on('error', () => { if (++done === n) resolve({ ok, limited, serverError }); });
    }
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const ck = new Checks('第169轮 内部刷新令牌不可伪造');
  const block = SERVER.slice(SERVER.indexOf('const BG_TOKEN'), SERVER.indexOf('const BG_TOKEN') + 1800);
  ck.ok(/randomBytes\(24\)/.test(block), '令牌为 24 字节随机值');
  ck.ok(/timingSafeEqual/.test(block), '使用恒定时间比较');
  ck.ok(/a\.length === b\.length/.test(block), '先比字节长度再比较');

  // 伪造一个长度正确的 token（48 个 hex 字符）不能绕过限流
  await sleep(1200);
  const fake = await hit('a'.repeat(48), 100);
  ck.ok(fake.limited > 0, '伪造令牌仍被限流', JSON.stringify(fake));

  // 多字节头值（48 个 é = 96 字节）不能触发 500
  await sleep(1200);
  const multibyte = await hit('é'.repeat(48), 5);
  ck.ok(multibyte.serverError === 0, '多字节伪造头不触发 500', JSON.stringify(multibyte));

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
