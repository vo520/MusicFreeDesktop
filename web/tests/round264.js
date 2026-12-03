/* 第264轮：队列行渲染的 data-i 与 playlist 索引一致 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第264轮 队列行索引契约');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderQueue()');
  const seg = app.slice(s, s + 1200);
  ck.ok(/playlist\.map\(\(s, i\) =>/.test(seg), '按 playlist 索引渲染');
  ck.ok(/data-i="\$\{i\}"/.test(seg), '行带 data-i');
  ck.ok(/i === currentIndex \? " playing"/.test(seg), '当前歌有 playing 态');
  ck.ok(/queueSelection\.has\(i\)/.test(seg), '选中态按索引判定');
  // 点击/移除都按 data-i
  ck.ok(/removeFromQueue\(Number\(rm\.dataset\.remove\)\)/.test(app), '移除按 data-i');
  const cl = app.slice(app.indexOf('$("queueList").onclick'), app.indexOf('$("queueList").onclick') + 900);
  ck.ok(/Number\(row\.dataset\.i\)/.test(cl), '点击按 data-i');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
