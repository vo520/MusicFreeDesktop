/* 第367轮：评论面板的 XSS 防护（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第367轮 评论 XSS 防护');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadComments(');
  const seg = app.slice(s, s + 3000);
  // 评论内容/昵称必须转义
  ck.ok(/esc\(c\.nickName \|\| "匿名用户"\)/.test(seg), '昵称转义');
  ck.ok(/esc\(c\.comment \|\| ""\)/.test(seg), '评论内容转义');
  ck.ok(/escUrl\(proxy\(c\.avatar\)\)/.test(seg), '头像走 escUrl');
  ck.ok(/esc\(String\(c\.like\)\)/.test(seg), '点赞数转义');
  // 头像有 onerror 兜底（不是内联属性，而是 data-art 绑定）
  ck.ok(/art-error/.test(seg), '头像有加载失败兜底类');
  // 空态文案也要转义
  ck.ok(/esc\(r\.error\)/.test(seg), '错误文案转义');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
