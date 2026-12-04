/* 第376轮：服务端榜单探测的并发闸门与缓存（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第376轮 榜单探测回归');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  // 并发闸门
  ck.ok(/const PROBE_CONCURRENCY = \d+/.test(src), '有并发上限常量');
  ck.ok(/function runProbeSlot\(/.test(src), '有闸门函数');
  ck.ok(/if \(probeActive < PROBE_CONCURRENCY\) run\(\)/.test(src), '按上限放行');
  ck.ok(/probeQueue\.push\(run\)/.test(src), '超限排队');
  ck.ok(/probeActive--/.test(src), 'finally 释放槽位');
  // inflight 复用 + 缓存
  const p = src.slice(src.indexOf('function probeTopList('), src.indexOf('function probeTopList(') + 2200);
  ck.ok(/topListProbing\.get\(key\)/.test(p), '同榜单复用 inflight');
  ck.ok(/topListProbing\.set\(key, task\)/.test(p), '登记 inflight');
  ck.ok(/task\.then\(clear, clear\)/.test(p), '成功失败都清 inflight');
  ck.ok(/5 \* 60 \* 1000/.test(p), '探测结果缓存 5 分钟');
  ck.ok(/withTimeout\(plugin\.instance\.getTopListDetail\(sheet, 1\), 8000\)/.test(p), '探测有超时');
  ck.ok(/cacheGeneration === probeGen/.test(p), '代次守卫');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
