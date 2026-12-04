/* 第139轮：卡片/表格视图切换在各页面的重建与一致性 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第139轮 列表视图切换');
  const rr = APP.slice(APP.indexOf('function rerenderCurrentList('), APP.indexOf('function rerenderCurrentList(') + 1300);
  ck.ok(/currentView === "album"/.test(rr), '专辑详情也参与视图切换重建');
  ck.ok(/currentView === "artist"/.test(rr), '歌手详情也参与视图切换重建');
  ck.ok(/currentView === "toplists"/.test(rr), '榜单详情也参与视图切换重建');
  ck.ok(/currentView === "artist"/.test(rr), '歌手详情分支存在');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);

    // 造一批数据并进入收藏页（纯本地，容易复现）
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_favorites', JSON.stringify([
        { title:'甲', artist:'歌手甲', id:'a1', platform:'Z·网易云', duration:210 },
        { title:'乙', artist:'歌手乙', id:'b2', platform:'Z·网易云', duration:180 },
      ]));
      return true;
    })()`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await cdp.evaluate(`switchView('favorites')`);
    await sleep(200);

    const state = () => cdp.evaluate(`JSON.stringify((() => {
      const lists = [...document.querySelectorAll('.song-list')];
      const first = lists[0];
      return {
        mode: listViewMode,
        count: lists.length,
        tableMode: first ? first.classList.contains('table-mode') : null,
        heads: document.querySelectorAll('.th').length,
        headInList: first ? !!first.querySelector('.th') : null,
        rows: document.querySelectorAll('.song-row').length,
      };
    })())`);

    // 切到表格
    await cdp.evaluate(`toggleListView()`);
    await sleep(200);
    let s = JSON.parse(await state());
    ck.ok(s.mode === 'table', '切换为表格视图', JSON.stringify(s));
    ck.ok(s.tableMode === true, '列表带 table-mode 类');
    ck.ok(s.heads > 0, '表头已注入');
    ck.ok(s.headInList === false, '表头在列表之外（与表头顺序约定一致）');

    // 表头排序可用
    const sorted = await cdp.evaluate(`(() => {
      const th = document.querySelector('.th[data-sort="title"]');
      if (!th) return 'NO_TH';
      th.click();
      const rows = [...document.querySelectorAll('.song-row')].map(r => r.querySelector('.song-title') ? r.querySelector('.song-title').textContent : '');
      return JSON.stringify({ rows, icon: th.querySelector('i') ? th.querySelector('i').textContent : '' });
    })()`);
    const so = JSON.parse(sorted);
    ck.ok(so.rows.length === 2 && so.rows[0] === '甲' && so.rows[1] === '乙', '按标题升序排序生效', sorted);
    ck.ok(so.icon === '↑', '排序箭头更新', sorted);

    // 切回卡片：表头必须移除，模式类必须去掉
    await cdp.evaluate(`toggleListView()`);
    await sleep(200);
    s = JSON.parse(await state());
    ck.ok(s.mode === 'card', '切回卡片视图', JSON.stringify(s));
    ck.ok(s.tableMode === false, 'table-mode 类已移除');
    ck.ok(s.heads === 0, '表头已移除');

    // 专辑/歌手/榜单详情页切换视图也要重建（这些页不在 rerenderCurrentList 分支里）
    for (const [view, setup] of [
      ['album', `albumPaging = { item:{platform:'p',id:'1',title:'测试专辑'}, page:1, isEnd:true, songs:[{title:'甲',id:'a',platform:'p'}] }; currentView='album'; renderAlbumDetail({title:'测试专辑'}, albumPaging.songs, albumPaging);`],
      ['artist', `(() => { currentView='artist'; window.__mediaType=null; document.querySelector('#content').innerHTML = '<div class="song-list"><div class="song-row" data-i="0"><div class="song-title">甲</div></div></div>'; applyListView(); })();`],
      ['toplists', `toplistPaging = { list:{title:'测试榜'}, platform:'p', page:1, isEnd:true, songs:[{title:'甲',id:'a',platform:'p'}] }; currentView='toplists'; renderToplistDetail(toplistPaging.list, toplistPaging.platform, toplistPaging.songs, toplistPaging);`],
    ]) {
      await cdp.evaluate(`(() => { listViewMode='card'; ${setup} })()`);
      await sleep(120);
      await cdp.evaluate(`toggleListView()`);
      await sleep(200);
      const hs = await cdp.evaluate(`document.querySelectorAll('.th').length`);
      ck.ok(hs > 0, `${view} 页切到表格时也注入表头`, String(hs));
      await cdp.evaluate(`toggleListView()`);
      await sleep(150);
    }

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
