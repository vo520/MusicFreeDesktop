/* 第201轮：错误响应 Cache-Control 回归——失败/缺参一律 no-store，成功仍可缓存 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第201轮 缓存头回归');
  const bad = [
    ['/api/toplist?platform=__nope__&id=x', '404'],
    ['/api/sheet?platform=__nope__&id=x', '404'],
    ['/api/toplists?platform=__nope__', '404'],
  ];
  // 只有列在缓存头中间件正则里的接口才声明 no-store；其余接口本就不缓存，无缓存头是正常的。
  for (const [url, tag] of bad) {
    const r = await fetch(BASE + url);
    const cc = String(r.headers.get('cache-control') || '');
    ck.ok(r.status >= 400 && cc.includes('no-store') && !cc.includes('max-age'), tag + ' no-store', r.status + ' ' + cc);
    await r.arrayBuffer().catch(() => {});
  }
  for (const [url, tag] of [
    ['/api/comment?platform=__nope__&id=x', '404'],
    ['/api/album?platform=__nope__&id=x', '404'],
    ['/api/artist?platform=__nope__&id=x', '404'],
  ]) {
    const r = await fetch(BASE + url);
    const cc = String(r.headers.get('cache-control') || '');
    ck.ok(r.status === 404 && !cc.includes('max-age'), tag + ' 不声明长缓存', r.status + ' ' + cc);
    await r.arrayBuffer().catch(() => {});
  }
  for (const url of ['/api/plugins', '/api/recommend-tags', '/api/latest']) {
    const r = await fetch(BASE + url);
    const cc = String(r.headers.get('cache-control') || '');
    ck.ok(cc.includes('max-age=600'), '成功 ' + url + ' 可缓存', cc);
    await r.arrayBuffer().catch(() => {});
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
