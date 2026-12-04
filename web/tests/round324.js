/* 第324轮：加载更多的三态底部（加载中/已到底/失败重试） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第324轮 底部三态');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function bottomLoadingState(');
  const seg = app.slice(s, s + 1600);
  ck.ok(/st\.error/.test(seg), '失败态有处理');
  ck.ok(/重试/.test(seg), '失败态有重试按钮');
  ck.ok(/st\.loading/.test(seg), '加载中态有处理');
  ck.ok(/已到底/.test(seg), '到底态有文案');
  ck.ok(/load-more-btn/.test(seg), '还有更多时显示按钮');
  ck.ok(/onclick="loadMoreSearch\(\)"/.test(seg), '按钮绑定加载更多');
  // 三态互斥：失败优先，其次加载中
  ck.ok(seg.indexOf('st.error') < seg.indexOf('st.loading'), '失败态优先于加载中');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
