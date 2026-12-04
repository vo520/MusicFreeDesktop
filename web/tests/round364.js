/* 第364轮：评论的去重与空页终止（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第364轮 评论去重回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadComments(');
  const seg = app.slice(s, s + 3000);
  // 自己的去重键（不能用 favKey）
  ck.ok(/const ckey = \(c\) =>/.test(seg), '有评论专用去重键');
  ck.ok(/String\(c\?\.id \|\| ""\)/.test(seg), 'id 优先');
  ck.ok(/nickName \|\| ""\}\|\$\{c\?\.createAt/.test(seg), '退化为内容指纹');
  ck.ok(/const seen = new Set\(st\.items\.map\(ckey\)\)/.test(seg), '按已加载项去重');
  ck.ok(/if \(!c \|\| typeof c !== "object" \|\| !c\.comment\) return false;/.test(seg), '过滤无效评论');
  // 空页终止
  ck.ok(/st\.isEnd = r\.isEnd === true \|\| fresh\.length === 0/.test(seg), '空页即到底');
  // 失败时保留已加载的评论
  ck.ok(/showCommentRetry\(e\.message \|\| "未知错误", st\.items\.length > 0\)/.test(seg), '失败保留列表');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
