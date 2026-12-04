/* 第366轮：评论面板的打开与关闭（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第366轮 评论面板开关回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const o = app.indexOf('function openCommentPanel(');
  const oseg = app.slice(o, o + 800);
  ck.ok(/panel\.classList\.add\("open"\)/.test(oseg), '打开加 open 类');
  ck.ok(/commentScrim"\)\.classList\.add\("show"\)/.test(oseg), '显示遮罩');
  ck.ok(/commentState = \{ song, page: 1/.test(oseg), '初始化状态');
  ck.ok(/loadComments\(\)/.test(oseg), '打开即加载');
  const c = app.slice(app.indexOf('function closeCommentPanel('), app.indexOf('function closeCommentPanel(') + 500);
  ck.ok(/panel\.classList\.remove\("open"\)/.test(c), '关闭移除 open 类');
  ck.ok(/scrim\.classList\.remove\("show"\)/.test(c), '关闭隐藏遮罩');
  ck.ok(/commentState = null;/.test(c), '关闭清状态');
  // Esc 能关掉
  const k = app.slice(app.indexOf('// ── 键盘快捷键'));
  ck.ok(/closeCommentPanel\(\)/.test(k), 'Esc 会关闭评论面板');
  // 点遮罩能关
  ck.ok(/commentScrim"\)\.onclick = closeCommentPanel/.test(app), '点遮罩关闭');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
