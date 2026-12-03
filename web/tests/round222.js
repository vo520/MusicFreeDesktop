/* 第222轮：前端歌词失败态——有 error 且无歌词时显示 failed 而非 empty */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第222轮 歌词失败态区分');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadLyric');
  const seg = app.slice(s, s + 2500);
  ck.ok(/if \(!r\.lyric && r\.error\)/.test(seg), '判断「无歌词且有 error」');
  ck.ok(/showLyricEmpty\("failed"\)/.test(seg), '该分支显示 failed 态');
  ck.ok(/parseLyric\(r\.lyric \|\| ""\)/.test(seg), '仍先解析歌词');
  // 空态文案三态齐全
  const es = app.slice(app.indexOf('function lyricEmptyState'), app.indexOf('function lyricEmptyState') + 700);
  for (const r of ['nosong', 'failed', 'empty']) {
    ck.ok(es.includes(r + ':'), '空态含 ' + r + ' 文案');
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
