/* 第187轮：列表接口的错误响应不得被浏览器/CDN长缓存 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第187轮 响应缓存语义');
  const cases = [
    ['/api/toplist?platform=__nope__&id=x', '404 音源不存在'],
    ['/api/sheet?platform=__nope__&id=x', '404 歌单音源不存在'],
    ['/api/toplists?platform=__nope__', '404 榜单音源不存在'],
    ['/api/toplist?platform=Z%C2%B7%E7%BD%91%E6%98%93%E4%BA%91', '400 缺 id'],
  ];
  for (const [url, label] of cases) {
    const r = await fetch(BASE + url);
    const cc = String(r.headers.get('cache-control') || '');
    ck.ok(r.status >= 400 && cc.includes('no-store') && !cc.includes('max-age'), label + ' 不缓存', r.status + ' ' + cc);
    await r.arrayBuffer().catch(() => {});
  }
  const ok = await fetch(BASE + '/api/plugins');
  ck.ok(ok.status === 200 && String(ok.headers.get('cache-control') || '').includes('max-age=600'), '成功列表仍可缓存');
  await ok.arrayBuffer().catch(() => {});

  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = src.match(/res\.json = \(data\) => \{[\s\S]{0,400}?_allFailed[\s\S]{0,200}?no-store/);
  ck.ok(!!m, '_allFailed 也走 no-store', '未找到分流逻辑');

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
