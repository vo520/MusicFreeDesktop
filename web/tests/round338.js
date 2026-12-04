/* 第338轮：最近播放的记录与去重（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第338轮 最近播放回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('recentPlays.unshift(');
  const seg = app.slice(s - 900, s + 900);
  ck.ok(/recentPlays = loadArrJSON\("mf_recent_plays"\) \|\| \[\]/.test(seg), '写前重读');
  ck.ok(/recentPlays\.unshift\(\{/.test(seg), '新播放插到最前');
  ck.ok(/if \(recentPlays\.length > RECENT_MAX\)/.test(seg), '有数量上限');
  ck.ok(/if \(!saveJSON\("mf_recent_plays", recentPlays\)\)/.test(seg), '检查写入');
  // 注意：seg 前面还有收藏页的 if (!saveJSON("mf_favorites"...)，
  // 必须从 recentPlays.unshift 之后开始找，否则会截到别的分支。
  const after = seg.slice(seg.indexOf('recentPlays.unshift('));
  const rollbackSeg = after.slice(after.indexOf('if (!saveJSON'), after.indexOf('if (!saveJSON') + 400);
  ck.ok(/recentPlays = loadArrJSON\("mf_recent_plays"\) \|\| \[\]/.test(rollbackSeg), '写失败回滚');
  // 去重：同一首歌连续播不应重复出现
  ck.ok(/recentPlays = recentPlays\.filter\(\(r\) => favKey\(r\) !== key\)/.test(app), '同歌去重');
  // 上限常量
  ck.ok(/const RECENT_MAX = \d+/.test(app), 'RECENT_MAX 常量');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
