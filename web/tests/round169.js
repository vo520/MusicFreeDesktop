/* 第169轮：代理重定向时按当前目标 host 重算防盗链头 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第169轮 代理重定向防盗链');
  const start = SERVER.indexOf('app.get("/api/proxy"');
  const block = SERVER.slice(start, SERVER.indexOf('// 静态资源', start));
  ck.ok(/refererFor\(urlObj\.hostname\)/.test(block), '每一跳都按当前 host 计算 Referer');
  ck.ok(/const headers = \{ "User-Agent": ua \}/.test(block), '请求头在 doRequest 内按跳构造');
  ck.ok((block.match(/const headers =/g) || []).length === 1, '不存在入口处固定 headers 的旧写法');
  ck.ok(!/let safeReferer/.test(block), '旧的单次 safeReferer 变量已移除');
  ck.ok(/STRIP_REFERER_HOSTS/.test(block) && /HOST_REFERER/.test(block), '两类防盗链规则仍保留');

  // 行为回归：安全边界不能因为重构而改变
  const cases = [
    ['url=javascript%3Aalert(1)', 400, '伪协议被 400 拒绝'],
    ['url=https%3A%2F%2F127.0.0.1%3A8080%2Fapi%2Fversion', 403, '内网地址被 403 拒绝'],
    ['url=https%3A%2F%2Fexample.com%2Fa.png', 403, '非白名单域名被 403 拒绝'],
  ];
  for (const [qs, expected, label] of cases) {
    const r = await fetch(`${BASE}/api/proxy?${qs}`, { redirect: 'manual' });
    ck.ok(r.status === expected, label, String(r.status));
    await r.arrayBuffer().catch(() => {});
  }

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
