/* 第328轮：媒体类型搜索（专辑/歌手/歌单）也能自动加载 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第328轮 媒体类型分页');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const r = app.indexOf('function renderSearchResult(');
  const seg = app.slice(r, r + 9000);
  // 媒体分支也要绑定观察器
  const mediaIdx = seg.indexOf('st.type && st.type !== "music"');
  ck.ok(mediaIdx > 0, '有媒体类型分支');
  const mediaSeg = seg.slice(mediaIdx, mediaIdx + 3000);
  ck.ok(/bindAutoLoadMore\(\)/.test(mediaSeg), '媒体分支也绑定观察器');
  // 媒体分支的底部也要有加载更多按钮
  ck.ok(/bottomLoadingState/.test(mediaSeg), '媒体分支也有底部状态');
  // 窗口音乐项
  ck.ok(/window\.__mediaItems/.test(app), '媒体结果独立索引');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
