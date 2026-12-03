/* 第200轮：latest/all-toplists 区分「抛异常失败」与「正常无内容」 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第200轮 失败计数判据');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  for (const route of ['app.get("/api/latest"', 'app.get("/api/all-toplists"']) {
    const s = src.indexOf(route);
    const next = src.indexOf('app.get(', s + 10);
    const seg = src.slice(s, next > 0 ? next : s + 4000);
    ck.ok(/let failCount = 0/.test(seg), route + ' 有独立失败计数');
    ck.ok(/failCount\+\+/.test(seg), route + ' 的 catch 递增失败计数');
    ck.ok(/failCount === targets\.length/.test(seg), route + ' 判据为全部 capable 源都失败');
    ck.ok(/targets\.length > 0/.test(seg), route + ' 空源列表不误判');
  }

  // 判据语义：failCount < targets.length 时（部分失败/正常空）不得标 _allFailed
  ck.ok(/catch/.test(src) && /_allFailed/.test(src), '异常路径与标记共存');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
