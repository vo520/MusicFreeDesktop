/* 第330轮：收藏记录必须存齐字段（与 recentPlays 对齐） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第330轮 收藏记录字段');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function toggleFavorite(');
  const seg = app.slice(s, s + 1800);
  const push = seg.slice(seg.indexOf('favorites.push('), seg.indexOf('favorites.push(') + 400);
  // 字段齐：platform/id/title/artist/album/artwork/duration
  for (const f of ['platform:', 'id:', 'title:', 'artist:', 'album:', 'artwork:', 'duration:']) {
    ck.ok(push.includes(f), '收藏记录含 ' + f);
  }
  ck.ok(/_songId/.test(push), '收藏记录保留 _songId');
  // 与 recentPlays 的字段集一致
  const rp = app.slice(app.indexOf('recentPlays.unshift('), app.indexOf('recentPlays.unshift(') + 400);
  for (const f of ['platform:', 'id:', 'title:', 'artist:', 'album:', 'artwork:', 'duration:']) {
    ck.ok(rp.includes(f), 'recentPlays 含 ' + f);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
