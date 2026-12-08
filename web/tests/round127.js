/* 第131轮：队列重排/批量删除后的索引一致性 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第131轮 队列索引一致性');
  const re = APP.slice(APP.indexOf('function reorderQueue('), APP.indexOf('function reorderQueue(') + 1400);
  // 重排统一走 remapSelectionStates（同时迁移队列选区、行选区、锚点与随机历史）：
  // 断言「调了统一入口」比盯某个局部变量名稳。
  ck.ok(/remapSelectionStates\(/.test(re), '重排时迁移多选索引');
  const batch = APP.slice(APP.indexOf('$("queueBatchRemove").onclick'), APP.indexOf('$("queueBatchRemove").onclick') + 1200);
  ck.ok(/currentRemoved|queueSelection\.has\(currentIndex\)/.test(batch), '批量删除识别当前播歌是否被删');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await cdp.evaluate(`(() => {
      playlist = ['A','B','C','D','E'].map((t,i) => ({ title:t, artist:'歌手'+i, id:'id'+i, platform:'Z·网易云' }));
      window.__songs = playlist;
      currentIndex = 2; currentSong = playlist[2];
      clearQueueSelection();
      renderQueue(); toggleQueuePanel(true);
    })()`);
    await sleep(150);

    // 队列的普通点击是「播放该歌」，不是「选中」——
    // 所以队列的 Shift 连选锚点只能靠 Ctrl 点选建立（列表侧则由普通点击建立）。
    // Ctrl 点第 3、4 行 → 选中 2,3，锚点在最后一次 Ctrl 的行（index 3）。
    await cdp.evaluate(`(() => {
      const rows = document.querySelectorAll('#queueList .queue-row');
      rows[2].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
      rows[3].dispatchEvent(new MouseEvent('click', { ctrlKey:true, bubbles:true }));
    })()`);
    await sleep(80);
    ck.ok(await cdp.evaluate(`[...queueSelection].sort((a,b)=>a-b).join(',')`) === '2,3', 'Ctrl 多选第 3、4 行');
    ck.ok(await cdp.evaluate(`lastQueueSelected`) === 3, 'Ctrl 点选建立连选锚点');

    // 把第 1 首拖到末尾：C/D 的索引应从 2/3 变成 1/2，选中项仍是那两首
    await cdp.evaluate(`reorderQueue(0, 5)`);
    await sleep(100);
    const order = await cdp.evaluate(`playlist.map(s=>s.title).join('')`);
    ck.ok(order === 'BCDEA', '重排后顺序正确', order);
    const selTitles = await cdp.evaluate(`selectedQueueSongs().map(s=>s.title).join('')`);
    ck.ok(selTitles === 'CD', '重排后多选仍指向原来的歌', selTitles);
    ck.ok(await cdp.evaluate(`lastQueueSelected`) === 2, '重排后 Shift 连选锚点同步迁移');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.selected').length`) === 2, '重排后高亮行数正确');

    // 批量删除包含当前播歌：currentIndex 应与单条移除一致（-1，不打断播放）
    await cdp.evaluate(`(() => {
      playlist = ['A','B','C','D','E'].map((t,i) => ({ title:t, id:'id'+i }));
      window.__songs = playlist; currentSong = playlist[2];
      queueSelection = new Set([1,2,3]); currentIndex = 2; renderQueue();
      document.querySelector('#queueBatchRemove').click();
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`playlist.map(s=>s.title).join('')`) === 'AE', '批量删除移除正确条目');
    ck.ok(await cdp.evaluate(`currentIndex`) === -1, '删除当前播歌后不高亮错位项');
    ck.ok(await cdp.evaluate(`queueSelection.size`) === 0, '批量删除后清空选择');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#queueList .queue-row.playing').length`) === 0, '批量删除后无残留播放高亮');

    // 批量删除当前播歌之前的项：currentIndex 必须跟着左移
    await cdp.evaluate(`(() => {
      playlist = ['A','B','C','D','E'].map((t,i) => ({ title:t, id:'id'+i }));
      window.__songs = playlist; currentIndex = 2; currentSong = playlist[2];
      queueSelection = new Set([0,1]); renderQueue();
      document.querySelector('#queueBatchRemove').click();
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`playlist.map(s=>s.title).join('')`) === 'CDE', '第二批删除正确');
    ck.ok(await cdp.evaluate(`currentIndex`) === 0, '删除前面的歌后当前索引左移', String(await cdp.evaluate(`currentIndex`)));
    ck.ok(await cdp.evaluate(`document.querySelector('#queueList .queue-row.playing').dataset.i`) === '0', '播放高亮落在当前歌');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
