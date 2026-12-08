/* round507: 插件私有字段必须跟着歌曲一起持久化（收藏/最近播放/本地歌单） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round507 private fields persistence');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // ── 静态：三条持久化路径都要走统一的私有字段提取 ─────────────
  ck.ok(/function songExtras\(/.test(app), '有统一的私有字段提取函数');
  const slim = app.slice(app.indexOf('function slimSong('), app.indexOf('function slimSong(') + 400);
  ck.ok(/songExtras\(/.test(slim), 'slimSong 带上私有字段');
  const fav = app.slice(app.indexOf('function favSongs('), app.indexOf('function favSongs(') + 500);
  ck.ok(/songExtras\(/.test(fav), 'favSongs 带上私有字段');
  const recent = app.slice(app.indexOf('function recordRecentPlay('), app.indexOf('function recordRecentPlay(') + 900);
  ck.ok(/songExtras\(/.test(recent), 'recordRecentPlay 带上私有字段');
  const favToggle = app.slice(app.indexOf('function toggleFavorite('), app.indexOf('function toggleFavorite(') + 1200);
  ck.ok(/songExtras\(/.test(favToggle), 'toggleFavorite 写入时带上私有字段');

  // ── 行为：精简与持久化不再丢字段 ──────────────────────────
  const r = await cdp.evaluate(`(() => {
    const ia = { platform:'Internet Archive', id:'item1', title:'t', artist:'a', album:'', artwork:'', duration:100,
      fileName:'x.mp3', fileDir:'/0/items/item1', servers:['dn1.us.archive.org'] };
    const bili = { platform:'Z·哔哩哔哩', id:'BV1xx', title:'t', artist:'a', album:'', artwork:'', duration:100,
      bvid:'BV1xx', cid:'999' };
    const wy = { platform:'Z·网易云', id:'123', title:'t', artist:'a', album:'', artwork:'', duration:100, _songId:'123' };
    const localSong = { platform:'本地音乐', id:'k1', title:'t', artist:'a', album:'', artwork:'', duration:0, _local:true };

    const slimIa = slimSong(ia);
    const slimBili = slimSong(bili);
    const slimWy = slimSong(wy);
    const slimLocal = slimSong(localSong);

    // 收藏写入路径
    localStorage.removeItem('mf_favorites');
    favorites = [];
    toggleFavorite(bili);
    const favRaw = JSON.parse(localStorage.getItem('mf_favorites') || '[]');

    // 最近播放写入路径
    localStorage.removeItem('mf_recent_plays');
    recentPlays = [];
    const prevSong = currentSong;
    currentSong = ia;
    recordRecentPlay();
    currentSong = prevSong;
    const recentRaw = JSON.parse(localStorage.getItem('mf_recent_plays') || '[]');

    // 收藏页还原
    favorites = favRaw;
    const favSongsOut = favSongs();

    return {
      slimIa, slimBili, slimWy, slimLocal,
      favRaw, recentRaw, favSongsOut,
    };
  })()`);

  ck.ok(r.slimIa.fileName === 'x.mp3' && r.slimIa.fileDir === '/0/items/item1' && Array.isArray(r.slimIa.servers),
    `IA 私有字段被保留（实际 ${JSON.stringify(r.slimIa)}）`);
  ck.ok(r.slimBili.bvid === 'BV1xx' && r.slimBili.cid === '999',
    `B 站私有字段被保留（实际 ${JSON.stringify(r.slimBili)}）`);
  ck.ok(r.slimWy._songId === '123', `网易云 _songId 被保留（实际 ${JSON.stringify(r.slimWy)}）`);
  ck.ok(r.slimLocal._local === undefined, '本地音乐标记不混进歌单（歌单里没有 Blob 可播）');

  ck.ok(r.favRaw[0] && r.favRaw[0].bvid === 'BV1xx' && r.favRaw[0].cid === '999',
    `收藏写入保留私有字段（实际 ${JSON.stringify(r.favRaw[0])}）`);
  ck.ok(r.recentRaw[0] && r.recentRaw[0].fileName === 'x.mp3',
    `最近播放写入保留私有字段（实际 ${JSON.stringify(r.recentRaw[0])}）`);
  ck.ok(r.favSongsOut[0] && r.favSongsOut[0].bvid === 'BV1xx',
    `收藏页还原保留私有字段（实际 ${JSON.stringify(r.favSongsOut[0])}）`);

  // ── 危害验证：丢掉私有字段后服务端拼出的地址是坏的 ────────────
  const url = await cdp.evaluate(`(async () => {
    const ia = { platform:'Internet Archive', id:'item1', title:'t', artist:'a', album:'', artwork:'', duration:100,
      fileName:'x.mp3', fileDir:'/0/items/item1', servers:['dn1.us.archive.org'] };
    const slim = slimSong(ia);
    const r = await fetch('/api/url', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ platform:'Internet Archive', song: slim, quality:'standard' }) });
    const j = await r.json();
    return { url: j.url || '', error: j.error || '' };
  })()`);
  ck.ok(url.url && !/undefined/.test(url.url),
    `精简后的歌曲仍能解析出可用地址（实际 ${url.url || url.error}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
