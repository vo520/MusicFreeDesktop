/* 第362轮：评论面板未打开时切歌不触发请求（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第362轮 面板关闭时不多余请求');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 3000);
  // 必须两个条件都满足才重载
  ck.ok(/if \(commentState && commentPanelOpen\(\)\)/.test(seg), '需要 commentState 且面板开着');
  // commentState 为 null 表示从未打开过面板
  ck.ok(/let commentState = null;/.test(app), '初始为 null');
  const c = app.slice(app.indexOf('function closeCommentPanel('), app.indexOf('function closeCommentPanel(') + 400);
  ck.ok(/commentState = null;/.test(c), '关闭时置 null');
  // 关闭后不该再响应切歌
  ck.ok(/closeCommentPanel\(\)/.test(app), '有关闭入口');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
