/* 第221轮：歌词接口的错误语义——上游故障与「没歌词」可区分 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第221轮 歌词错误语义');
  // 缺 platform → 400
  const bad = await fetch(BASE + '/api/lyric', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ song: { id: 'x' } }),
  });
  const bd = await bad.json();
  ck.ok(bad.status === 400 && bd.error, '缺 platform → 400 且有 error', bad.status + ' ' + JSON.stringify(bd));
  ck.ok(bd.lyric === '', '400 时 lyric 为空串');

  // 缺 song → 400
  const noSong = await fetch(BASE + '/api/lyric', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'Z·网易云' }),
  });
  ck.ok(noSong.status === 400, '缺 song → 400', String(noSong.status));
  await noSong.json();

  // 音源不存在 → 404
  const noPf = await fetch(BASE + '/api/lyric', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: '__nope__', song: { id: 'x' } }),
  });
  ck.ok(noPf.status === 404, '音源不存在 → 404', String(noPf.status));
  await noPf.json();

  // 不支持的音源 → 200 + 空歌词（正常「没歌词」语义，不带 error）
  const unsupported = await fetch(BASE + '/api/lyric', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'Z·哔哩哔哩', song: { id: 'x' } }),
  });
  const ud = await unsupported.json();
  ck.ok(unsupported.status === 200 && ud.lyric === '', '不支持歌词的音源 → 200 + 空歌词');
  ck.ok(!ud.error, '「本来就没歌词」不带 error 字段', JSON.stringify(ud));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
