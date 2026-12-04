/* 第148轮：表格排序的方向切换与多列表头的一致性 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第148轮 表格排序');
  const ss = APP.slice(APP.indexOf('function sortSongRows('), APP.indexOf('function sortSongRows(') + 2600);
  ck.ok(/_sortState/.test(ss), '排序状态挂在列表对象上');
  ck.ok(/st\.dir === 1 \? -1 : st\.dir === -1 \? 0 : 1/.test(ss), '再次点击同一列翻转方向');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`localStorage.setItem('mf_favorites', JSON.stringify([
      { title:'丙', artist:'歌手丙', id:'c3', platform:'P', duration:300, album:'专辑丙' },
      { title:'甲', artist:'歌手甲', id:'a1', platform:'P', duration:100, album:'专辑甲' },
      { title:'乙', artist:'歌手乙', id:'b2', platform:'P', duration:200, album:'专辑乙' },
    ]))`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await cdp.evaluate(`switchView('favorites')`);
    await sleep(250);
    await cdp.evaluate(`(() => { if (listViewMode !== 'table') toggleListView(); })()`);
    await sleep(350);

    const titles = () => cdp.evaluate(`[...document.querySelectorAll('.song-list.table-mode .song-row')].map(r => r.querySelector('.song-title').textContent).join('')`);
    const click = (col) => cdp.evaluate(`(() => { const th = document.querySelector('.th[data-sort="${col}"]'); if (!th) return 'NO_TH'; th.click(); return 'ok'; })()`);

    // 首次点击 → 升序。注意：中文按拼音序（localeCompare zh-CN），
    // 「丙(bǐng) 甲(jiǎ) 乙(yǐ)」才是正确的升序，不是「甲乙丙」。
    await click('title');
    await sleep(200);
    ck.ok(await titles() === '丙甲乙', '按标题拼音升序', await titles());
    ck.ok(await cdp.evaluate(`document.querySelector('.th[data-sort="title"] i').textContent`) === '↑', '升序箭头');

    // 再次点击 → 降序
    await click('title');
    await sleep(200);
    ck.ok(await titles() === '乙甲丙', '再次点击变降序', await titles());
    ck.ok(await cdp.evaluate(`document.querySelector('.th[data-sort="title"] i').textContent`) === '↓', '降序箭头');

    // 第三次 → 恢复原顺序
    await click('title');
    await sleep(200);
    const restored = await titles();
    ck.ok(restored.length === 3, '第三次点击回到原顺序（行数不变）', restored);
    ck.ok(await cdp.evaluate(`document.querySelector('.th[data-sort="title"] i').textContent`) === '⇅', '恢复态箭头', await cdp.evaluate(`document.querySelector('.th[data-sort="title"] i').textContent`));

    // 换一列排序：旧列的箭头要复位
    await click('title');
    await sleep(180);
    await click('duration');
    await sleep(200);
    const icons = await cdp.evaluate(`JSON.stringify([...document.querySelectorAll('.th[data-sort]')].map(th => ({ c:th.dataset.sort, i:th.querySelector('i').textContent })))`);
    const ic = JSON.parse(icons);
    const dur = ic.find((x) => x.c === 'duration');
    const ttl = ic.find((x) => x.c === 'title');
    ck.ok(dur && dur.i === '↑', '新列显示排序方向', icons);
    ck.ok(ttl && ttl.i === '⇅', '旧列箭头复位', icons);

    // 排序后行索引必须连续（data-i 不能重复或跳号）
    const idxs = await cdp.evaluate(`JSON.stringify([...document.querySelectorAll('.song-list.table-mode .song-row')].map(r => r.dataset.i))`);
    const arr = JSON.parse(idxs);
    ck.ok(arr.join(',') === '0,1,2', '排序后 data-i 连续', idxs);

    // 排序后点行仍能播对的歌（索引与内容一致）
    const clickRow = await cdp.evaluate(`(() => {
      const row = document.querySelectorAll('.song-list.table-mode .song-row')[0];
      const t = row.querySelector('.song-title').textContent;
      row.click();
      return t;
    })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`currentSong ? currentSong.title : ''`) === clickRow, '排序后点第一行播放的是该行歌曲', `${clickRow} vs ${await cdp.evaluate(`currentSong ? currentSong.title : ''`)}`);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
