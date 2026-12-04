/* 第377轮：推荐分类栏（TagPanel）的交互（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第377轮 推荐分类栏回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function recommendTagBarHtml(');
  const seg = app.slice(s, s + 2000);
  ck.ok(/role="menu"/.test(seg), '面板 role=menu');
  ck.ok(/role="menuitem"/.test(seg), '选项 role=menuitem');
  ck.ok(/aria-haspopup="true"/.test(seg), '触发按钮有 aria-haspopup');
  ck.ok(/aria-expanded="false"/.test(seg), '触发按钮有 aria-expanded');
  ck.ok(/hidden>/.test(seg), '面板默认隐藏');
  ck.ok(/data-g="\$\{gi\}" data-t="\$\{ti\}"/.test(seg), '选项带分组与序号');
  // 绑定交互
  const b = app.slice(app.indexOf('function bindRecommendTagBar('), app.indexOf('function bindRecommendTagBar(') + 1800);
  ck.ok(/panel\.removeAttribute\("hidden"\)/.test(b), '打开时移除 hidden');
  ck.ok(/panel\.setAttribute\("hidden", ""\)/.test(b), '关闭时设 hidden');
  ck.ok(/currentBtn\.setAttribute\("aria-expanded", String\(open\)\)/.test(b), '同步 aria-expanded');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
