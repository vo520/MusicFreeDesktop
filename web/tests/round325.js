/* 第325轮：加载更多的竞态守卫（过期结果不能污染当前视图） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第325轮 翻页竞态守卫');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadMoreSearch(');
  const seg = app.slice(s, s + 3000);
  // 三重守卫
  ck.ok(/const seq = searchSeq/.test(seg), '捕获搜索序号');
  ck.ok(/const vt = viewToken\(\)/.test(seg), '捕获视图 token');
  ck.ok(/seq !== searchSeq \|\| searchMoreState !== st \|\| isViewStale\(vt\)/.test(seg), '三重守卫');
  // loading 守卫
  ck.ok(/if \(!st \|\| st\.loading\) return;/.test(seg), '并发守卫');
  ck.ok(/st\.loading = true/.test(seg), '进入时置 loading');
  ck.ok(/finally[\s\S]{0,120}st\.loading = false/.test(seg), 'finally 必解锁');
  // 去重
  ck.ok(/const seen = new Set\(old\.data\.map\(favKey\)\)/.test(seg), '跨页去重');
  ck.ok(/seen\.add\(k\)/.test(seg), '页内去重也写回 seen');
  // 结束条件
  ck.ok(/st\.allEnd = r\.allEnd === true \|\| freshCount === 0/.test(seg), '空页即到底');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
