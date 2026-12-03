/* 第276轮：桌面歌词窗的 renderKey 必须包含实际渲染内容（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第276轮 歌词窗渲染键');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const s = dl.indexOf('function render()');
  const seg = dl.slice(s, s + 1200);
  ck.ok(/const key = \[/.test(seg), '构造 renderKey');
  for (const f of ['state.title', 'state.artist', 'i', 'state.playing', 'current', 'previous', 'next']) {
    ck.ok(seg.includes(f), 'renderKey 含 ' + f);
  }
  ck.ok(/if \(key === renderKey\) return;/.test(seg), '无变化不重绘');
  // 脏元素过滤
  ck.ok(/state\.lines\.filter\(\(l\) => l && typeof l\.content === "string"\)/.test(seg), '过滤非对象行');
  ck.ok(/Array\.isArray\(state\.lines\)/.test(seg), 'lines 必须是数组');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
