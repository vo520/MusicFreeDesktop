/* round508: 换源后播放条/当前歌曲状态必须与「实际在播的音频」一致
   - 切到候选源（翻唱/现场版）后，播放条收藏态要跟着新歌走
   - 切回原音源后，currentSong / playlist / 播放条标题要还原成原歌
     （否则用户听着原音源的试听片段，点 ♥ 收藏的却是候选版的歌） */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round508 alt-source state sync');

  const setup = await cdp.evaluate(`(() => {
    // 只测状态机：不真正加载音频、不打歌词接口
    setAudioSource = () => true;
    loadLyric = () => {};
    autoSourceMode = false;
    window.__toasts = [];
    favorites = [{ platform: 'p1', id: 'A', title: 'A', artist: 'x', album: '', duration: 0 }];
    saveJSON('mf_favorites', favorites);
    const A = { platform: 'p1', id: 'A', title: 'A', artist: 'x', album: '', artwork: '' };
    setCurrentList([A]);
    currentIndex = 0; currentRowIndex = 0; currentSong = playlist[0];
    // 模拟 playIndex 已经把播放条刷成 A 的状态（本测试只关心换源后的同步）
    document.getElementById('trackTitleText').textContent = 'A';
    document.getElementById('trackArtist').textContent = 'x — p1';
    document.getElementById('trackPlatform').textContent = 'p1';
    updateFavBtn();
    originalSource = { url: 'https://example.com/a.mp3', headers: {} };
    altSources = [{ url: 'https://example.com/b.mp3', headers: {}, platform: 'p2',
      song: { platform: 'p2', id: 'B', title: 'B', artist: 'y', album: '', artwork: '' } }];
    altIndex = -1;
    return {
      favBefore: document.getElementById('favBtn').getAttribute('aria-pressed'),
      titleBefore: document.getElementById('trackTitleText').textContent,
    };
  })()`);
  ck.ok(setup.favBefore === 'true', `原歌已收藏，播放条初态为已收藏（aria-pressed=${setup.favBefore}）`);
  ck.ok(setup.titleBefore === 'A', `播放条初态标题为 A（实际 ${setup.titleBefore}）`);

  // 1) 切到候选：currentSong 变成 B，播放条收藏态必须变成「未收藏」
  const toAlt = await cdp.evaluate(`(() => {
    switchAltSource(0);
    return {
      curId: currentSong && currentSong.id,
      playlistId: playlist[0] && playlist[0].id,
      favAfter: document.getElementById('favBtn').getAttribute('aria-pressed'),
      title: document.getElementById('trackTitleText').textContent,
      origSong: typeof originalSongBeforeAlt === 'undefined'
        ? '(未实现)' : (originalSongBeforeAlt && originalSongBeforeAlt.id),
    };
  })()`);
  ck.ok(toAlt.curId === 'B', `切到候选后 currentSong 为 B（实际 ${toAlt.curId}）`);
  ck.ok(toAlt.playlistId === 'B', `切到候选后队列当前行替换为 B（实际 ${toAlt.playlistId}）`);
  ck.ok(toAlt.favAfter === 'false', `切到候选后播放条显示未收藏（B 未收藏，实际 aria-pressed=${toAlt.favAfter}）`);
  ck.ok(toAlt.origSong === 'A', `记录切源前的原歌 A（实际 ${toAlt.origSong}）`);

  // 2) 切回原音源：歌曲身份必须还原成 A，否则收藏/最近播放会记成候选版
  const backToOrig = await cdp.evaluate(`(() => {
    switchAltSource(-1);
    return {
      curId: currentSong && currentSong.id,
      playlistId: playlist[0] && playlist[0].id,
      favAfter: document.getElementById('favBtn').getAttribute('aria-pressed'),
      title: document.getElementById('trackTitleText').textContent,
      artist: document.getElementById('trackArtist').textContent,
      platform: document.getElementById('trackPlatform').textContent,
      activeAlt: window.activeAlt === undefined ? (typeof activeAlt === 'undefined' ? 'na' : activeAlt) : activeAlt,
      altIndex,
      origSong: typeof originalSongBeforeAlt === 'undefined'
        ? '(未实现)' : (originalSongBeforeAlt && originalSongBeforeAlt.id),
    };
  })()`);
  ck.ok(backToOrig.curId === 'A', `切回原音源后 currentSong 还原为 A（实际 ${backToOrig.curId}）`);
  ck.ok(backToOrig.playlistId === 'A', `切回原音源后队列当前行还原为 A（实际 ${backToOrig.playlistId}）`);
  ck.ok(backToOrig.title === 'A', `切回原音源后播放条标题为 A（实际 ${backToOrig.title}）`);
  ck.ok(/p1/.test(backToOrig.artist) && /p1/.test(backToOrig.platform),
    `切回原音源后歌手/平台显示原音源 p1（实际 ${backToOrig.artist} / ${backToOrig.platform}）`);
  ck.ok(backToOrig.favAfter === 'true', `切回原音源后播放条恢复已收藏（A 已收藏，实际 aria-pressed=${backToOrig.favAfter}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
