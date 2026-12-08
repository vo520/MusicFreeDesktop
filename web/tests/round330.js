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
  // 私有字段（_songId/bvid/cid…）改由 songExtras 统一透传，不再逐个硬编码：
  // 硬编码白名单会漏新插件字段，这里断言「走了统一提取」且 _songId 不在标准字段排除表里。
  ck.ok(/songExtras\(song\)/.test(push), '收藏记录走 songExtras 保留私有字段');
  const stdAt = app.indexOf('const STANDARD_SONG_FIELDS');
  const std = app.slice(stdAt, app.indexOf(']);', stdAt));  // 只取集合字面量，后面的注释会提到 _songId
  ck.ok(!/_songId/.test(std), 'songExtras 不排除 _songId');
  // 与 recentPlays 的字段集一致
  const rp = app.slice(app.indexOf('recentPlays.unshift('), app.indexOf('recentPlays.unshift(') + 400);
  for (const f of ['platform:', 'id:', 'title:', 'artist:', 'album:', 'artwork:', 'duration:']) {
    ck.ok(rp.includes(f), 'recentPlays 含 ' + f);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
