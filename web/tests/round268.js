/* 第268轮：API 限流仍然生效（豁免不能误伤 API） */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第268轮 API 限流仍生效');
  // 等一个限流窗口，让计数归零
  await new Promise((r) => setTimeout(r, 1100));
  const results = await Promise.all(Array.from({ length: 80 }, async () => {
    const r = await fetch(BASE + '/api/version');
    await r.arrayBuffer().catch(() => {});
    return r.status;
  }));
  const limited = results.filter((x) => x === 429).length;
  const ok = results.filter((x) => x === 200).length;
  ck.ok(limited > 0, '并发 80 次 API 确实触发限流', `429=${limited} 200=${ok}`);
  ck.ok(ok > 0, '限流窗口内仍放行部分请求', `200=${ok}`);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
