/* 第249轮：下载记录的 rid 唯一标识与精确删除 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第249轮 记录唯一标识');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 入队时生成 rid
  const s = app.indexOf('function enqueueDownloads(');
  const seg = app.slice(s, s + 1400);
  ck.ok(/rid: `dl\$\{/.test(seg), '记录带 rid');
  ck.ok(/Math\.random\(\)/.test(seg), 'rid 含随机成分');
  // 行渲染输出 data-rid
  ck.ok(/data-rid="\$\{esc\(d\.rid \|\| ""\)\}"/.test(app), '行上有 data-rid');
  ck.ok(/data-remove="\$\{esc\(d\.rid \|\| d\.key \|\| ""\)\}"/.test(app), '删除按钮优先用 rid');
  // 删除逻辑按 rid 精确匹配
  const ds = app.indexOf('const raw = rm.dataset.remove || "";');
  const dseg = app.slice(ds, ds + 700);
  ck.ok(/findIndex\(\(d\) => d\.rid && d\.rid === raw\)/.test(dseg), '按 rid 精确查找');
  ck.ok(/!d\.rid && \(d\.key \|\| ""\) === raw/.test(dseg), '旧记录退回按 key 删');
  ck.ok(!/Number\.isInteger\(idx\) && downloads\[idx\]/.test(dseg), '不再把 key 当索引猜');
  // 队列项按 rid 移除
  ck.ok(/downloadQueue\.findIndex\(\(q\) => q\.rid === removed\.rid\)/.test(dseg), '删记录时同步移除队列项');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
