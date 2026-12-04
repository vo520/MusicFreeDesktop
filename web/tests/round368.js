/* 第368轮：评论的日期格式化（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第368轮 评论日期回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadComments(');
  const seg = app.slice(s, s + 3000);
  // 非法日期要挡住（否则显示 Invalid Date）
  ck.ok(/Number\.isFinite\(Date\.parse\(c\.createAt\)\)/.test(seg), '日期先校验再格式化');
  ck.ok(/toLocaleDateString\("zh-CN"\)/.test(seg), '本地化日期格式');
  ck.ok(!/createAt\)\}/.test(seg) || /Number\.isFinite/.test(seg), '非法日期不直接输出');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
