/* 第278轮：两个独立窗口的 HTML 资源引用走无缓存通道（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第278轮 独立窗口资源通道');
  const base = path.join(__dirname, '..', 'public');
  const dl = fs.readFileSync(path.join(base, 'desktop-lyric.html'), 'utf8');
  const mini = fs.readFileSync(path.join(base, 'mini-window.html'), 'utf8');
  const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');

  // 桌面歌词窗
  ck.ok(dl.includes('/api/static/lyricjs'), '桌面歌词 JS 走无缓存通道');
  ck.ok(dl.includes('/api/static/lyriccss'), '桌面歌词 CSS 走无缓存通道');
  ck.ok(!/(src|href)="desktop-lyric\.(js|css)"/.test(dl), '桌面歌词无相对路径引用');
  // 迷你窗
  ck.ok(mini.includes('/api/static/mini"'), '迷你 JS 走无缓存通道');
  ck.ok(mini.includes('/api/static/minicss'), '迷你 CSS 走无缓存通道');
  ck.ok(!/(src|href)="mini-window\.(js|css)"/.test(mini), '迷你无相对路径引用');
  // 服务端映射齐全
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = src.slice(src.indexOf('const NEVER_CACHED_FILES'));
  for (const k of ['lyricjs', 'lyriccss', 'mini', 'minicss']) {
    ck.ok(m.includes(k + ':'), '服务端映射含 ' + k);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
