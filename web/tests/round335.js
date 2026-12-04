/* 第335轮：favKey 的所有消费点都保持一致（去重/收藏/历史） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第335轮 favKey 消费点');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 收藏
  ck.ok(/favorites\.some\(\(f\) => favKey\(f\) === key\)/.test(app), '收藏判定用 favKey');
  ck.ok(/favorites\.filter\(\(f\) => favKey\(f\) !== key\)/.test(app), '取消收藏用 favKey');
  // 最近播放去重
  ck.ok(/recentPlays.*favKey/s.test(app), '最近播放用 favKey');
  // 搜索结果去重
  ck.ok(/freshPagedItems/.test(app), '有分页去重函数');
  const fp = app.slice(app.indexOf('function freshPagedItems('), app.indexOf('function freshPagedItems(') + 1200);
  ck.ok(/favKey/.test(fp), '分页去重用 favKey');
  // 歌单去重
  const as = app.slice(app.indexOf('function addSongsToSheet('), app.indexOf('function addSongsToSheet(') + 800);
  ck.ok(/new Set\(sheet\.songs\.map\(favKey\)\)/.test(as), '歌单去重用 favKey');
  // 收藏页渲染
  ck.ok(/favorites\.some\(\(f\) => favKey\(f\) ===/.test(app), '收藏页判定用 favKey');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
