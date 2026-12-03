/* 第209轮：静态直访不再标 immutable 长缓存 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第209轮 直访静态资源缓存头');
  for (const f of ['app.js', 'ver.js', 'style.css', 'hls.min.js', 'mini-window.js', 'desktop-lyric.js']) {
    const r = await fetch(`${BASE}/${f}`);
    const cc = String(r.headers.get('cache-control') || '');
    ck.ok(!cc.includes('immutable'), f + ' 不标 immutable', cc);
    ck.ok(!cc.includes('31536000'), f + ' 不是一年缓存', cc);
    await r.arrayBuffer().catch(() => {});
    await new Promise((r2) => setTimeout(r2, 40));
  }
  // /api/static/* 通道仍必须 no-store
  for (const k of ['app', 'ver', 'style', 'mini', 'minicss', 'lyricjs', 'lyriccss', 'hls']) {
    const r = await fetch(`${BASE}/api/static/${k}`);
    const cc = String(r.headers.get('cache-control') || '');
    ck.ok(cc.includes('no-store'), '/api/static/' + k + ' 仍 no-store', cc);
    await r.arrayBuffer().catch(() => {});
    await new Promise((r2) => setTimeout(r2, 40));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
