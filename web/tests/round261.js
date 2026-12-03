/* 第261轮：队列批量移除的正确性（从后往前删） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第261轮 批量移除');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('$("queueBatchRemove").onclick');
  const seg = app.slice(s, s + 900);
  ck.ok(/sort\(\(a, b\) => b - a\)/.test(seg), '索引降序排列（从后往前删）');
  ck.ok(/idx\.forEach\(\(i\) => playlist\.splice\(i, 1\)\)/.test(seg), '逐个删除');
  ck.ok(/currentRemoved/.test(seg), '判断当前歌是否被删');
  ck.ok(/removedBefore/.test(seg), '统计当前歌之前被删的数量');
  ck.ok(/currentIndex -= removedBefore/.test(seg), '当前歌索引修正');
  ck.ok(/clearQueueSelection\(\)/.test(seg), '删除后清空选区');
  ck.ok(/renderQueue\(\)/.test(seg), '删除后重渲染');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
