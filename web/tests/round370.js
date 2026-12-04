/* 第370轮：歌单详情的返回按钮要按来源区分 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第370轮 详情返回导航');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderSheetDetailPage(');
  const seg = app.slice(s, s + 2200);
  ck.ok(/currentView === "starredSheet" \? "← 返回我的收藏" : "← 返回推荐"/.test(seg),
    '按来源区分返回文案');
  ck.ok(/currentView === "starredSheet" \? "switchView\('favorites'\)" : "loadRecommendTags\(\)"/.test(seg),
    '按来源区分返回动作');
  // onclick 属性里不能用双引号（会提前闭合属性）
  ck.ok(!/onclick="switchView\("/.test(seg), 'onclick 属性内无双引号');
  ck.ok(/onclick="\$\{backAction\}"/.test(seg), '用 backAction 变量注入');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
