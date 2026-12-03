/* 第151轮：源站接口的参数校验与错误语义 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

async function j(path, opts) {
  const r = await fetch(BASE + path, opts);
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, text, data, headers: r.headers };
}

(async () => {
  const ck = new Checks('第151轮 源站参数与错误语义');

  // 1) 未知音源：应明确 404 + 人话，而不是 200 空数组
  const badPlatform = await j('/api/toplist?platform=NotExist&id=1');
  ck.ok(badPlatform.status === 404, '未知音源的榜单详情返回 404', `${badPlatform.status} ${badPlatform.text.slice(0, 80)}`);
  ck.ok(!!badPlatform.data && !!badPlatform.data.error, '404 响应带 error 文案', badPlatform.text.slice(0, 120));

  // 2) 缺 id：应明确报错而不是 200 空数组
  const noId = await j('/api/toplist?platform=Z·网易云');
  ck.ok(noId.status === 400, '缺 id 返回 400', `${noId.status} ${noId.text.slice(0, 80)}`);
  ck.ok(!!noId.data && !!noId.data.error, '400 响应带 error 文案', noId.text.slice(0, 120));

  // 3) 专辑/歌手同样语义
  const album = await j('/api/album?platform=Z·网易云');
  ck.ok(album.status === 400, '缺 id 的专辑返回 400', `${album.status} ${album.text.slice(0, 80)}`);
  const artist = await j('/api/artist?platform=Z·网易云');
  ck.ok(artist.status === 400, '缺 id 的歌手返回 400', `${artist.status} ${artist.text.slice(0, 80)}`);

  // 4) 未知接口：404 + JSON
  const nf = await j('/api/definitely-not-exist');
  ck.ok(nf.status === 404, '未知接口返回 404', String(nf.status));
  ck.ok(!!nf.data && !!nf.data.error, '未知接口返回 JSON error', nf.text.slice(0, 100));

  // 5) 搜索缺 keyword：应返回空结果而不是报错（前端会先渲染）
  const noKw = await j('/api/search');
  ck.ok(noKw.status === 200, '搜索缺 keyword 返回 200', String(noKw.status));
  ck.ok(Array.isArray(noKw.data?.data), '搜索缺 keyword 返回空数组', noKw.text.slice(0, 100));

  // 6) 榜单广场缺 platform：应给出可用平台列表而不是空数组
  const toplists = await j('/api/toplists');
  ck.ok(toplists.status === 200, '榜单广场返回 200', String(toplists.status));
  ck.ok(Array.isArray(toplists.data?.data), '榜单广场返回数组', toplists.text.slice(0, 100));

  // 7) 所有 /api 响应都必须是 JSON（前端按 JSON 解析）
  for (const p of ['/api/plugins', '/api/toplists', '/api/version', '/api/latest']) {
    const r = await j(p);
    ck.ok(!!r.data, `${p} 返回合法 JSON`, r.text.slice(0, 80));
  }

  // 8) 404/400 响应必须带 Content-Type: application/json
  ck.ok((badPlatform.headers.get('content-type') || '').includes('application/json'), '404 响应的 Content-Type 是 JSON', badPlatform.headers.get('content-type'));

  // 9) version 接口应包含前端与样式的哈希（版本自检用）
  const ver = await j('/api/version');
  ck.ok(!!ver.data?.appJs && !!ver.data?.styleCss, 'version 含 appJs/styleCss', ver.text.slice(0, 120));

  // 10) 缓存头：列表接口可缓存，入口不可缓存
  const listRes = await j('/api/plugins');
  ck.ok((listRes.headers.get('cache-control') || '').includes('max-age'), '列表接口带 max-age', listRes.headers.get('cache-control'));
  const homeRes = await j('/api/home');
  ck.ok(!(homeRes.headers.get('cache-control') || '').includes('max-age'), '入口页不带 max-age', homeRes.headers.get('cache-control'));

  process.exit(ck.report() ? 0 : 1);
})();
