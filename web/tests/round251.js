/* 第251轮：下载页的状态渲染与队列状态一致 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第251轮 下载状态语义');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 状态集合与文案
  ck.ok(/function downloadIsPending\(d\)/.test(app), '有 pending 判定');
  const p = app.slice(app.indexOf('function downloadIsPending'), app.indexOf('function downloadIsPending') + 300);
  for (const st of ['pending', 'waiting', 'downloading', 'error']) {
    ck.ok(p.includes(st), 'pending 判定含 ' + st);
  }
  // 状态文案
  const st = app.slice(app.indexOf('const stateText = (d) =>'), app.indexOf('const stateText = (d) =>') + 400);
  for (const w of ['已下载', '失败', '下载中', '等待中']) {
    ck.ok(st.includes(w), '文案含 ' + w);
  }
  // 行内下载标记三态
  ck.ok(/done\s+→\s*✓\s*已下载/.test(app), '已下载标记');
  ck.ok(/pending\s+→\s*⧗/.test(app), '进行中标记');
  ck.ok(/none\s+→\s*⬇/.test(app), '可下载标记');
  // 只看 status=done 算已下载
  ck.ok(/d\.status === "done"/.test(app), '仅 done 计为已下载');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
