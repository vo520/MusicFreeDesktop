/* 第174轮：源站参数校验语义（400 缺参 / 404 音源不存在） */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

async function probe(path, options) {
  const r = await fetch(BASE + path, options);
  let body = null;
  try { body = await r.json(); } catch {}
  return { status: r.status, body };
}

(async () => {
  const ck = new Checks('第174轮 源站参数语义');
  const getCases = [
    ['/api/toplist', 400, '榜单详情缺 platform'],
    // 缺 id 要用真实音源测：音源不存在时先返回 404 是更根本的语义
    [`/api/toplist?platform=${encodeURIComponent('Z·网易云')}`, 400, '榜单详情缺 id'],
    ['/api/toplist?platform=__nope__&id=x', 404, '榜单详情音源不存在'],
    ['/api/sheet?platform=__nope__&id=x', 404, '歌单详情音源不存在'],
    ['/api/album?platform=__nope__&id=x', 404, '专辑详情音源不存在'],
    ['/api/artist?platform=__nope__&id=x', 404, '歌手详情音源不存在'],
    ['/api/comment?platform=__nope__&id=x', 404, '评论音源不存在'],
    ['/api/recommend-sheets', 400, '推荐歌单缺 tag'],
  ];
  for (const [path, expected, label] of getCases) {
    const r = await probe(path);
    ck.ok(r.status === expected, label, String(r.status));
    ck.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `${label}：返回人话错误`, JSON.stringify(r.body));
    ck.ok(!/Cannot read|at [A-Za-z]+\.js/.test(JSON.stringify(r.body)), `${label}：无内部堆栈`);
  }

  const post = (body) => ({
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const urlNoPlatform = await probe('/api/url', post({ song: { id: 1 } }));
  ck.ok(urlNoPlatform.status === 400, '播放接口缺 platform 为 400', String(urlNoPlatform.status));
  const urlNoSong = await probe('/api/url', post({ platform: 'Z·网易云' }));
  ck.ok(urlNoSong.status === 400, '播放接口缺 song 为 400', String(urlNoSong.status));
  const lyric = await probe('/api/lyric', post({}));
  ck.ok(lyric.status === 400, '歌词接口缺 platform 为 400', String(lyric.status));

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
