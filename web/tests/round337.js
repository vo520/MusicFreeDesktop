/* 第337轮：歌单与收藏歌单的数据完整性（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第337轮 歌单数据完整性');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 歌单存精简字段（slimSong）
  ck.ok(/function slimSong\(/.test(app), '有 slimSong');
  const ss = app.slice(app.indexOf('function slimSong('), app.indexOf('function slimSong(') + 400);
  for (const f of ['platform:', 'id:', 'title:', 'artist:', 'album:', 'artwork:', 'duration:']) {
    ck.ok(ss.includes(f), 'slimSong 含 ' + f);
  }
  // 歌单存的是精简版，favKey 依赖的字段都在
  ck.ok(/sheet\.songs\.push\(slimSong\(s\)\)/.test(app), '歌单存精简版');
  // 收藏歌单存的是元数据
  ck.ok(/starredSheets\.push\(\{ platform: sheet\.platform, id: sheet\.id/.test(app), '收藏歌单存元数据');
  // 删除歌单
  ck.ok(/function deleteSheetById\(/.test(app), '有删除歌单');
  ck.ok(/localSheets = localSheets\.filter\(\(s\) => s\.id !== id\)/.test(app), '删除歌单按 id');
  ck.ok(/if \(navSheetId === id\) navSheetId = null/.test(app), '删除后清导航引用');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
