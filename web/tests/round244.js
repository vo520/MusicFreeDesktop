/* 第244轮：点击取歌路径与 data-i 的契约 —— data-i 是播放索引 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第244轮 data-i 契约');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 点击播放用 (window.__songs || [])[+row.dataset.i]
  ck.ok(/\(window\.__songs \|\| \[\]\)\[\+row\.dataset\.i\]/.test(app), '点击播放按 data-i 取歌');
  ck.ok(/\(window\.__songs \|\| \[\]\)\[\+dlBtn\.dataset\.dl\]/.test(app), '下载按钮按索引取歌');
  // songRow 生成的 data-i 与渲染顺序一致
  ck.ok(/data-i="\$\{i\}"/.test(app), 'songRow 输出 data-i');
  // setCurrentList 过滤脏数据后再作为权威来源
  const s = app.indexOf('function setCurrentList');
  const seg = app.slice(s, s + 700);
  ck.ok(/filter\(\(s\) => s && typeof s === "object"\)/.test(seg), '过滤 null/非对象');
  ck.ok(/window\.__songs = playlist/.test(seg), 'setCurrentList 同步 window.__songs');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
