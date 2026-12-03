/* 第226轮：歌词失败态不影响已有歌词显示 —— 有歌词时即使带 error 也正常显示 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第226轮 歌词显示优先级');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadLyric');
  const seg = app.slice(s, s + 3000);
  // 失败分支的条件必须是「没有歌词 且 有 error」，不能是「有 error」
  ck.ok(/if \(!r\.lyric && r\.error\)/.test(seg), '仅在无歌词时才进失败分支');
  // 解析调用在失败分支之前（先渲染歌词）
  const parsePos = seg.indexOf('parseLyric(r.lyric || "")');
  const failPos = seg.indexOf('showLyricEmpty("failed")');
  ck.ok(parsePos > 0 && failPos > 0 && parsePos < failPos, '先解析歌词再判失败');
  // 关联歌词回退路径未被破坏
  ck.ok(/if \(!r\.lyric && linked\)/.test(seg), '关联歌词回退仍在');
  ck.ok(/usedLinked = false/.test(seg), '回退后不误标来源');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
