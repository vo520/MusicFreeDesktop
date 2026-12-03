/* 第308轮：注释与搜索请求走 api()（有超时） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第308轮 评论与搜索超时');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/api\(`\/api\/comment/.test(app), '评论走 api()');
  ck.ok(/api\(`\/api\/search/.test(app), '搜索走 api()');
  // 评论加载的异常路径要收敛（loading 态结束）
  const s = app.indexOf('async function loadComments(');
  const seg = app.slice(s, s + 4000);
  ck.ok(/st\.loading = false/.test(seg) || /commentState\.loading = false/.test(seg), '评论 loading 会结束');
  ck.ok(/commentState !== st/.test(seg), '过期响应不落盘');
  ck.ok(/catch/.test(seg), '评论有异常处理');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
