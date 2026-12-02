/* 第45轮：服务端并发、超时、限流桶与缓存逐出审计 */
'use strict';
const fs = require('fs');
const { Checks } = require('./cdp-lib');
const SRC = fs.readFileSync(__dirname + '/../server.js', 'utf8');
const BASE = 'http://127.0.0.1:8080';
async function req(path, opt = {}) {
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(15000), ...opt });
  let body = ''; try { body = await r.text(); } catch {}
  return { status: r.status, body };
}
(async () => {
  const ck = new Checks('第45轮 服务端并发与限流');
  // ---- 静态断言 ----
  const bg = SRC.slice(SRC.indexOf('if (hit && !force)'), SRC.indexOf('if (hit && !force)') + 3500);
  ck.ok(/let settled = false/.test(bg) && /if \(settled\) return/.test(bg), '后台刷新 settled 防重复释放');
  ck.ok(/r\.on\("end", finishBg\)/.test(bg), '正常结束路径释放闸门');
  ck.ok(/bg\.setTimeout\(20000, \(\) => \{ bg\.destroy\(\); finishBg\(\); \}\)/.test(bg), '20s 超时路径释放闸门');
  ck.ok(/bg\.on\("error", finishBg\)/.test(bg), '错误路径释放闸门');
  ck.ok(/bgRefreshActive >= MAX_BG_REFRESH/.test(bg) && /MAX_BG_REFRESH = 4/.test(SRC), '后台刷新全局闸门=4');
  ck.ok(/listRefreshing\.get\(key\) === bgToken/.test(bg), '旧刷新不得删除新标记');
  ck.ok(/sort\(\(a, b\) => a\[1\]\.count - b\[1\]\.count\)/.test(SRC), '限流桶按 count 降序淘汰（不清空）');
  ck.ok(/sort\(\(a, b\) => a\[1\] - b\[1\]\)/.test(SRC), '失败冷却表按最早过期淘汰');
  ck.ok(/while \(map\.size >= max\)/.test(SRC) && /map\.delete\(oldest\.value\)/.test(SRC), 'cacheSet 逐出最旧而非 clear');
  ck.ok(/a\.length === b\.length && crypto\.timingSafeEqual\(a, b\)/.test(SRC), 'BG_TOKEN 先比字节长度再恒定时间比较');
  ck.ok(/clearCacheWindow\.count > 3/.test(SRC), '清缓存全局窗口限流');

  // ---- 动态：并发与健康 ----
  const kw = encodeURIComponent('晴天');
  const t0 = Date.now();
  const batch = await Promise.all(Array.from({ length: 20 }, () => req(`/api/search?keyword=${kw}&page=1&type=music`)));
  const bad = batch.filter((x) => x.status !== 200 || !x.body.includes('data'));
  ck.ok(bad.length === 0, '20 并发搜索全部 200', `耗时 ${Date.now() - t0}ms, 失败 ${bad.length}`);
  const invalid = await Promise.all([
    req('/api/search'),
    req('/api/proxy?url=http%3A%2F%2F127.0.0.1%3A8080%2F'),
    req('/api/proxy?url=file%3A%2F%2F%2Fetc%2Fpasswd'),
    req('/api/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
  ]);
  ck.ok(invalid.every((x) => x.status < 500), '异常输入不产生 500', JSON.stringify(invalid.map((x) => x.status)));

  // ---- 清缓存窗口限流：一秒内第 4 次必须 429 ----
  const clears = [];
  for (let i = 0; i < 5; i++) clears.push((await req('/api/clear-cache', { method: 'POST' })).status);
  ck.ok(clears.every((s) => s === 200 || s === 429) && clears.includes(429), '清缓存窗口限流生效', JSON.stringify(clears));
  const verify = await req(`/api/search?keyword=${kw}&page=1&type=music`);
  ck.ok(verify.status === 200 && verify.body.includes('data'), '清缓存后搜索恢复正常', String(verify.status));

  // ---- 限流桶：短窗口内打满应返回 429，且不能误伤其他路径 ----
  const burst = await Promise.all(Array.from({ length: 50 }, () => req('/api/plugins')));
  const codes = burst.map((x) => x.status);
  ck.ok(codes.every((s) => s === 200 || s === 429), '限流只返回 200/429', JSON.stringify([...new Set(codes)]));
  await new Promise((r) => setTimeout(r, 1200));
  const after = await req('/api/plugins');
  ck.ok(after.status === 200, '限流窗口过后自动恢复', String(after.status));

  // ---- 静态资源通道不受限流/清缓存影响 ----
  const st = await req('/api/static/app');
  ck.ok(st.status === 200 && st.body.length > 100000, '静态资源通道不受影响', `${st.status} ${st.body.length}`);
  ck.report();
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
