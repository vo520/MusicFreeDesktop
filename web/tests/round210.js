/* 第210轮：mini-window.html 两条访问路径资源引用一致 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第210轮 迷你窗口资源通道');
  const direct = await (await fetch(`${BASE}/mini-window.html`)).text();
  const viaApi = await (await fetch(`${BASE}/api/mini-window`)).text();
  for (const [label, html] of [['直访', direct], ['/api/mini-window', viaApi]]) {
    ck.ok(html.includes('/api/static/mini"'), label + ' JS 走无缓存通道');
    ck.ok(html.includes('/api/static/minicss'), label + ' CSS 走无缓存通道');
    ck.ok(!/(src|href)="mini-window\.(js|css)"/.test(html), label + ' 无相对路径引用');
  }
  ck.ok(direct === viaApi, '两条路径内容一致');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
