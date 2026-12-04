/* 第372轮：内联 onclick 属性不得含双引号（会截断属性） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第372轮 onclick 引号安全');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 扫所有 onclick="..." 属性：属性值内部不能再出现未转义的双引号
  const bad = [];
  const re = /onclick="([^"]*)"/g;
  let m;
  while ((m = re.exec(app)) !== null) {
    const v = m[1];
    // 属性值里出现 &quot; 或 \" 是转义后的双引号（HTML 实体或 JS 字符串）——
    // 但 onclick 内是 HTML 属性上下文，&quot; 会被浏览器解成真双引号，仍会截断 JS 字符串
    if (/&quot;/.test(v)) bad.push(m[0].slice(0, 60));
  }
  ck.ok(bad.length === 0, 'onclick 属性里没有 &quot;（会被解成引号截断）', bad.join(' | '));
  // 断言确实覆盖到内容（防止正则空转）
  ck.ok((app.match(/onclick="/g) || []).length > 5, '确实有多处 onclick',
    String((app.match(/onclick="/g) || []).length));
  // 本次修复处必须用单引号
  ck.ok(/switchView\('favorites'\)/.test(app), '收藏返回用单引号参数');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
