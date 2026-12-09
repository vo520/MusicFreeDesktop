/* round512: 换源后切音质，再切回原音源 —— 歌曲身份与实际音频必须一致
   历史 bug：playIndex 的 keepAlt 分支用候选的新音质 URL 覆盖 originalSource，
   导致「界面还原成原歌 A、音频却播候选 B」（收藏/最近播放记 A、耳朵听 B）。
   连带：候选列表 URL 仍是旧音质，再点同一候选会退回旧音质。 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round512 alt + quality state sync');

  const r = await cdp.evaluate(`(async () => {
    const A = { platform: 'p1', id: 'A', title: 'A', artist: 'x', album: '', artwork: '', duration: 100 };
    const B = { platform: 'p2', id: 'B', title: 'B', artist: 'y', album: '', artwork: '', duration: 200 };
    setCurrentList([A]);
    currentIndex = 0; currentRowIndex = 0; currentSong = A;
    window.__srcs = [];
    setAudioSource = (u) => { window.__srcs.push(u); return true; };
    loadLyric = () => {};
    safePlay = () => {};
    playRetryDone = true;
    autoSourceMode = false;
    window.__toasts = [];
    originalSource = { url: 'https://example.com/a-standard.mp3', headers: {} };
    altSources = [{ url: 'https://example.com/b-standard.mp3', headers: {}, platform: 'p2', song: B }];
    altIndex = -1;
    originalSongBeforeAlt = null;
    activeAlt = null;

    // 1) 切到候选 B
    switchAltSource(0);
    const afterAlt = {
      origUrl: originalSource.url,
      altUrl: altSources[0].url,
      activeAltPlatform: activeAlt && activeAlt.platform,
      origSong: originalSongBeforeAlt && originalSongBeforeAlt.id,
    };

    // 2) 模拟切音质：stub resolveMediaUrl 返回候选的新音质 URL
    const newUrl = 'https://example.com/b-hq.mp3';
    const oldResolve = resolveMediaUrl;
    resolveMediaUrl = async () => ({ url: newUrl, headers: {} });
    $('quality').value = 'higher';
    activeAlt = { platform: 'p2', song: B, index: 0 };
    const keep = activeAlt;
    activeAlt = null;
    await playIndex(0, { song: keep.song, platform: keep.platform, keepAlt: true });
    resolveMediaUrl = oldResolve;
    const afterQuality = {
      origUrl: originalSource.url,
      altUrl: altSources[0] && altSources[0].url,
      activeAltPlatform: activeAlt && activeAlt.platform,
      lastSrc: window.__srcs[window.__srcs.length - 1],
    };

    // 3) 点切回原音源：音频目标必须是原音源 URL
    window.__srcs.length = 0;
    switchAltSource(-1);
    const afterBack = {
      curId: currentSong && currentSong.id,
      targetSrc: window.__srcs[0],
    };

    // 4) 再点回候选：URL 应是切音质后的新音质，不能退回旧音质
    window.__srcs.length = 0;
    switchAltSource(0);
    const afterAltAgain = {
      curId: currentSong && currentSong.id,
      targetSrc: window.__srcs[0],
    };
    return { afterAlt, afterQuality, afterBack, afterAltAgain };
  })()`);

  ck.ok(r.afterAlt.origUrl === 'https://example.com/a-standard.mp3', `切到候选后仍记得原音源 URL（实际 ${r.afterAlt.origUrl}）`);
  ck.ok(r.afterAlt.origSong === 'A', `切到候选时记录原歌 A（实际 ${r.afterAlt.origSong}）`);
  ck.ok(r.afterAlt.activeAltPlatform === 'p2', `切到候选后 activeAlt 指向 p2（实际 ${r.afterAlt.activeAltPlatform}）`);

  ck.ok(r.afterQuality.origUrl === 'https://example.com/a-standard.mp3', `切音质后 originalSource 不被候选 URL 覆盖（实际 ${r.afterQuality.origUrl}）`);
  ck.ok(r.afterQuality.altUrl === 'https://example.com/b-hq.mp3', `切音质后候选 URL 刷新为新音质（实际 ${r.afterQuality.altUrl}）`);
  ck.ok(r.afterQuality.lastSrc === 'https://example.com/b-hq.mp3', `切音质后实际在播候选新音质（实际 ${r.afterQuality.lastSrc}）`);
  ck.ok(r.afterQuality.activeAltPlatform === 'p2', `切音质后 activeAlt 仍指向候选 p2（实际 ${r.afterQuality.activeAltPlatform}）`);

  ck.ok(r.afterBack.curId === 'A', `切回原音源后 currentSong 还原为 A（实际 ${r.afterBack.curId}）`);
  ck.ok(r.afterBack.targetSrc === 'https://example.com/a-standard.mp3', `切回原音源后音频目标是原音源 URL（实际 ${r.afterBack.targetSrc}）`);

  ck.ok(r.afterAltAgain.curId === 'B', `再次切到候选后 currentSong 为 B（实际 ${r.afterAltAgain.curId}）`);
  ck.ok(r.afterAltAgain.targetSrc === 'https://example.com/b-hq.mp3', `再次切到候选后音频是新音质而非旧音质（实际 ${r.afterAltAgain.targetSrc}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
