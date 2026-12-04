/* 第336轮：收藏的多标签页竞态保护（写前重读） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第336轮 收藏多标签页安全');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function toggleFavorite(');
  const seg = app.slice(s, s + 1800);
  // 写前重读
  ck.ok(/favorites = loadArrJSON\("mf_favorites"\) \|\| \[\]/.test(seg), '写前重读 localStorage');
  // 写失败回滚
  ck.ok(/if \(!saveJSON\("mf_favorites", favorites\)\)/.test(seg), '检查写入结果');
  const rollbackSeg = seg.slice(seg.indexOf('if (!saveJSON'), seg.indexOf('if (!saveJSON') + 300);
  ck.ok(/favorites = loadArrJSON\("mf_favorites"\) \|\| \[\]/.test(rollbackSeg), '写失败回滚内存');
  ck.ok(/toast\("收藏失败/.test(seg), '写失败告知用户');
  // 界面同步
  ck.ok(/if \(currentView === "favorites"\) renderFavorites\(\)/.test(seg), '收藏页同步刷新');
  ck.ok(/updateFavBtn\(\)/.test(seg), '收藏按钮同步');
  // 本地歌不进在线收藏
  ck.ok(/if \(song && song\._local\) return toast/.test(seg), '本地歌不进在线收藏');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
