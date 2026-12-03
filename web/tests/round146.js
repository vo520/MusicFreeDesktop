/* 第150轮：队列面板与播放条的同步（打开/关闭、当前歌高亮、封面头） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第150轮 队列面板同步');
  ck.ok(/function toggleQueuePanel/.test(APP), '有队列面板开关');
  ck.ok(/renderQueueCover/.test(APP), '队列有封面头');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await sleep(200);

    // 打开队列面板
    await cdp.evaluate(`toggleQueuePanel(true)`);
    await sleep(250);
    const open = await cdp.evaluate(`JSON.stringify((() => {
      const p = document.querySelector('#queuePanel');
      const scrim = document.querySelector('#queueScrim');
      return { open: p.classList.contains('open'), display: p.style.display,
        scrim: scrim ? scrim.classList.contains('show') : null,
        vis: getComputedStyle(p).visibility };
    })())`);
    const o = JSON.parse(open);
    ck.ok(o.open === true, '队列面板打开', open);
    ck.ok(o.vis !== 'hidden', '面板可见', open);

    // 空队列的提示
    ck.ok((await cdp.evaluate(`document.querySelector('#queueList').textContent`)).includes('队列是空的'), '空队列有引导文案');

    // 放入三首歌并播放第一首
    await cdp.evaluate(`(() => {
      playlist = [{title:'甲',id:'a',artist:'x',platform:'p'},{title:'乙',id:'b',artist:'x',platform:'p'},{title:'丙',id:'c',artist:'x',platform:'p'}];
      window.__songs = playlist; currentIndex = 1; currentSong = playlist[1];
      renderQueue();
    })()`);
    await sleep(200);
    const filled = await cdp.evaluate(`JSON.stringify({
      rows: document.querySelectorAll('#queueList .queue-row').length,
      playing: document.querySelectorAll('#queueList .queue-row.playing').length,
      playingIdx: (document.querySelector('#queueList .queue-row.playing')||{}).dataset ? document.querySelector('#queueList .queue-row.playing').dataset.i : null,
      count: (document.querySelector('#queueCount')||{}).textContent,
      coverTitle: (document.querySelector('#queueCoverTitle')||{}).textContent || '',
    })`);
    const f = JSON.parse(filled);
    ck.ok(f.rows === 3, '队列三行', filled);
    ck.ok(f.playing === 1, '只有一行高亮', filled);
    ck.ok(f.playingIdx === '1', '高亮是当前播放项', filled);
    ck.ok(f.count === '3', '队列计数同步', filled);
    ck.ok(f.coverTitle.includes('乙'), '封面头显示当前歌', filled);

    // 切歌后队列高亮跟着变
    await cdp.evaluate(`playIndex(2)`);
    await sleep(300);
    const switched = await cdp.evaluate(`JSON.stringify({
      playingIdx: (document.querySelector('#queueList .queue-row.playing')||{}).dataset ? document.querySelector('#queueList .queue-row.playing').dataset.i : null,
      coverTitle: (document.querySelector('#queueCoverTitle')||{}).textContent || '',
    })`);
    const sw = JSON.parse(switched);
    ck.ok(sw.playingIdx === '2', '切歌后高亮跟随', switched);
    ck.ok(sw.coverTitle.includes('丙'), '封面头跟随切歌', switched);

    // 关闭面板：高亮与计数仍在（状态不丢）
    await cdp.evaluate(`closeQueue()`);
    await sleep(200);
    const closed = await cdp.evaluate(`JSON.stringify({
      open: document.querySelector('#queuePanel').classList.contains('open'),
      count: document.querySelector('#queueCount').textContent,
      queueBtnLabel: (document.querySelector('#queueCount')||{}).textContent,
    })`);
    ck.ok(JSON.parse(closed).open === false, '面板关闭', closed);
    ck.ok(JSON.parse(closed).count === '3', '关闭后队列计数保留', closed);

    // 再打开：高亮仍在正确位置
    await cdp.evaluate(`toggleQueuePanel(true)`);
    await sleep(250);
    const reopened = await cdp.evaluate(`JSON.stringify({
      playingIdx: (document.querySelector('#queueList .queue-row.playing')||{}).dataset ? document.querySelector('#queueList .queue-row.playing').dataset.i : null,
      rows: document.querySelectorAll('#queueList .queue-row').length,
    })`);
    ck.ok(JSON.parse(reopened).playingIdx === '2', '重开后高亮仍在当前歌', reopened);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
