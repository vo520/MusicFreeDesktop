/* 第153轮：播放地址与换源接口的契约 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

async function post(path, body) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, text, data };
}

(async () => {
  const ck = new Checks('第153轮 播放地址接口契约');

  // 1) 未知音源 → 404 + 人话
  const bad = await post('/api/url', { platform: 'NotExist', song: { id: '1' } });
  ck.ok(bad.status === 404, '未知音源返回 404', `${bad.status} ${bad.text.slice(0, 80)}`);
  ck.ok(/不支持|不存在/.test(bad.data?.error || ''), '404 有可读文案', bad.text.slice(0, 120));

  // 2) 缺 platform → 400
  const noPlat = await post('/api/url', { song: { id: '1' } });
  ck.ok(noPlat.status === 400, '缺 platform 返回 400', `${noPlat.status} ${noPlat.text.slice(0, 80)}`);

  // 3) 缺 song → 400
  const noSong = await post('/api/url', { platform: 'Z·网易云' });
  ck.ok(noSong.status === 400, '缺 song 返回 400', `${noSong.status} ${noSong.text.slice(0, 80)}`);

  // 4) 成功时必须带 url，且 isTrial 是布尔
  const ok = await post('/api/url', {
    platform: '猫耳FM',
    song: { id: '1298493', title: '晴天', artist: '林郁亦辰', platform: '猫耳FM', duration: 131 },
    quality: 'standard',
  });
  ck.ok(ok.status === 200, '有效请求返回 200', `${ok.status} ${ok.text.slice(0, 100)}`);
  ck.ok(typeof ok.data?.url === 'string' && ok.data.url.length > 0, '响应含 url', ok.text.slice(0, 150));
  ck.ok(typeof ok.data?.isTrial === 'boolean', 'isTrial 是布尔', ok.text.slice(0, 150));

  // 5) 换源：候选必须带 platform（前端切音质要用）
  const alt = await post('/api/url-alt', { title: '晴天', artist: '林郁亦辰', platform: '猫耳FM', quality: 'standard' });
  ck.ok(alt.status === 200, '换源接口返回 200', `${alt.status} ${alt.text.slice(0, 80)}`);
  ck.ok(Array.isArray(alt.data?.data), '换源返回数组', alt.text.slice(0, 100));
  const badCand = (alt.data?.data || []).filter((c) => !c.song || !c.song.platform);
  ck.ok(badCand.length === 0, '每个候选的 song 都带 platform', JSON.stringify(badCand).slice(0, 150));

  // 6) 换源缺 title → 400（请求不合法），data 仍是空数组
  const altNoTitle = await post('/api/url-alt', { artist: 'x' });
  ck.ok(altNoTitle.status === 400, '换源缺 title 返回 400', `${altNoTitle.status} ${altNoTitle.text.slice(0, 80)}`);
  ck.ok(Array.isArray(altNoTitle.data?.data) && altNoTitle.data.data.length === 0, '换源缺 title 仍给空数组', altNoTitle.text.slice(0, 100));
  ck.ok(/缺少参数/.test(altNoTitle.data?.error || ''), '换源缺 title 有中文提示', altNoTitle.text.slice(0, 100));

  // 7) 歌词接口：缺 song 不能 500
  const lyric = await post('/api/lyric', { platform: '猫耳FM' });
  ck.ok(lyric.status === 200 || lyric.status === 400, '歌词缺 song 返回 200/400（不 500）', `${lyric.status} ${lyric.text.slice(0, 80)}`);
  ck.ok(typeof lyric.data?.lyric === 'string' || typeof lyric.data?.error === 'string', '歌词响应有 lyric 或 error', lyric.text.slice(0, 100));

  // 8) 非法 JSON 请求体 → 400 且带 error
  const badJson = await fetch(BASE + '/api/url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops',
  });
  const bjText = await badJson.text();
  ck.ok(badJson.status === 400, '非法 JSON 返回 400', String(badJson.status));
  ck.ok(/请求格式错误/.test(bjText), '非法 JSON 有中文提示', bjText.slice(0, 100));

  // 9) 请求体过大 → 400 且有提示
  const huge = await fetch(BASE + '/api/url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'x', song: { big: 'a'.repeat(300 * 1024) } }),
  });
  const hText = await huge.text();
  ck.ok(huge.status === 400, '超限请求体返回 400', String(huge.status));
  ck.ok(/请求体过大/.test(hText), '超限请求体有中文提示', hText.slice(0, 100));

  process.exit(ck.report() ? 0 : 1);
})();
