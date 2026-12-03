/* 第211轮：desktop-lyric.html 同样走无缓存通道（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第211轮 桌面歌词窗口资源通道');
  for (const url of [`${BASE}/desktop-lyric.html`, `${BASE}/api/lyric-window`]) {
    const html = await (await fetch(url)).text();
    ck.ok(html.includes('/api/static/lyricjs'), url + ' JS 走无缓存通道');
    ck.ok(html.includes('/api/static/lyriccss'), url + ' CSS 走无缓存通道');
    ck.ok(!/(src|href)="desktop-lyric\.(js|css)"/.test(html), url + ' 无相对路径引用');
  }
  // 首页同样全部改写
  for (const url of [`${BASE}/`, `${BASE}/index.html`, `${BASE}/api/home`]) {
    const html = await (await fetch(url)).text();
    ck.ok(html.includes('/api/static/app"'), url + ' app.js 走无缓存通道');
    ck.ok(html.includes('/api/static/style'), url + ' style.css 走无缓存通道');
    ck.ok(html.includes('/api/static/hls'), url + ' hls.min.js 走无缓存通道');
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
