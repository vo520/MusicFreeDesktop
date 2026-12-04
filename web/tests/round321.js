/* 第321轮：旧的 scroll 触发必须移除（它是内容不足一屏时失效的根因） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第321轮 移除 scroll 触发');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 全局不再有 atBottom 判定
  ck.ok(!/atBottom/.test(app), '已移除 atBottom 判定');
  ck.ok(!/scrollY \+ window\.innerHeight >= document\.documentElement\.scrollHeight/.test(app),
    '已移除 scroll + 阈值判定');
  // scroll 监听只保留位置保存
  const s = app.indexOf('window.addEventListener("scroll"');
  const seg = app.slice(s, s + 1200);
  ck.ok(/nav\.scrollByView/.test(seg), 'scroll 仍用于保存位置');
  ck.ok(!/loadMoreSearch\(\)/.test(seg), 'scroll 不再触发加载更多');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
