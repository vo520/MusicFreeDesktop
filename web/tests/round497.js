/* round497: 随机播放历史在队列结构变化后的索引归属验证 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round497 shuffle-history');

  const setup = await cdp.evaluate(`(() => {
    const songs = ['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' }));
    setCurrentList(songs);
    repeatMode = 'shuffle';
    playIndex = (i) => { window.__last = i; return i; };
    return { len: playlist.length, mode: repeatMode };
  })()`);
  ck.ok(setup.len === 4 && setup.mode === 'shuffle', '测试前置状态就绪');

  const reordered = await cdp.evaluate(`(() => {
    currentIndex = 0; shuffleHistory = [0]; window.__last = -99;
    reorderQueue(0, 4);
    const after = { order: playlist.map((s) => s.id).join(''), idx: currentIndex, hist: shuffleHistory.slice() };
    manualPrev();
    after.prev = window.__last;
    return after;
  })()`);
  ck.ok(reordered.order === 'BCDA', `重排后顺序正确（${reordered.order}）`);
  ck.ok(reordered.idx === 3, `重排后当前索引跟随（${reordered.idx}）`);
  ck.ok(JSON.stringify(reordered.hist) === '[3]', `重排后历史索引迁移（${JSON.stringify(reordered.hist)}）`);
  ck.ok(reordered.prev === 3, `重排后上一首回到原歌（${reordered.prev}）`);

  const removed = await cdp.evaluate(`(() => {
    setCurrentList(['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' })));
    currentIndex = 2; shuffleHistory = [1]; window.__last = -99;
    removeFromQueue(0);
    const after = { order: playlist.map((s) => s.id).join(''), hist: shuffleHistory.slice() };
    manualPrev();
    after.prev = window.__last;
    return after;
  })()`);
  ck.ok(removed.order === 'BCD', `删除后顺序正确（${removed.order}）`);
  ck.ok(JSON.stringify(removed.hist) === '[0]', `删除后历史索引迁移（${JSON.stringify(removed.hist)}）`);
  ck.ok(removed.prev === 0, `删除后上一首回到原歌（${removed.prev}）`);

  const rerender = await cdp.evaluate(`(() => {
    setCurrentList(['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' })));
    shuffleHistory = [1];
    setCurrentList(['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' })));
    return shuffleHistory.slice();
  })()`);
  ck.ok(JSON.stringify(rerender) === '[1]', `同列表重渲染保留历史（${JSON.stringify(rerender)}）`);

  const replaced = await cdp.evaluate(`(() => {
    shuffleHistory = [2]; window.__last = -99;
    setCurrentList(['X','Y'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' })));
    const after = { hist: shuffleHistory.slice(), idx: currentIndex };
    manualPrev();
    after.prev = window.__last;
    return after;
  })()`);
  ck.ok(JSON.stringify(replaced.hist) === '[]', `换列表后历史清空（${JSON.stringify(replaced.hist)}）`);
  ck.ok(replaced.prev === 0, `换列表后上一首落在合法索引（${replaced.prev}）`);

  const batch = await cdp.evaluate(`(() => {
    setCurrentList(['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' })));
    shuffleHistory = [0, 1, 3]; currentIndex = 3;
    queueSelection = new Set([1, 2]);
    document.querySelector('#queueBatchRemove').click();
    const after = { order: playlist.map((s) => s.id).join(''), hist: shuffleHistory.slice(), idx: currentIndex };
    manualPrev();
    after.prev = window.__last;
    return after;
  })()`);
  ck.ok(batch.order === 'AD', `批量删除后顺序正确（${batch.order}）`);
  ck.ok(JSON.stringify(batch.hist) === '[0,1]', `批量删除后历史迁移（${JSON.stringify(batch.hist)}）`);
  ck.ok(batch.prev === 1, `批量删除后上一首回到原歌（${batch.prev}）`);

  const sorted = await cdp.evaluate(`(() => {
    setCurrentList(['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' })));
    shuffleHistory = [1]; currentIndex = 1; window.__last = -99;
    const content = document.querySelector('#content');
    content.innerHTML = '<div class="song-list"></div>';
    const list = content.querySelector('.song-list');
    ['C','A','D','B'].forEach((id) => {
      const row = document.createElement('div');
      row.className = 'song-row';
      row._song = { id, title: id, artist: 'x', platform: 'p' };
      list.appendChild(row);
    });
    renumberAfterSort(list);
    const after = { order: playlist.map((s) => s.id).join(''), hist: shuffleHistory.slice() };
    manualPrev();
    after.prev = window.__last;
    return after;
  })()`);
  ck.ok(sorted.order === 'CADB', `排序后队列顺序同步（${sorted.order}）`);
  ck.ok(JSON.stringify(sorted.hist) === '[3]', `排序后历史按歌曲迁移（${JSON.stringify(sorted.hist)}）`);
  ck.ok(sorted.prev === 3, `排序后上一首回到原歌（${sorted.prev}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
