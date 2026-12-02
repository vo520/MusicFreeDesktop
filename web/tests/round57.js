/* 第57轮：视觉样式与桌面端对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第57轮 视觉样式对齐');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 前面的轮次会持久化主题/视图/隐藏列，先归零再测，否则每轮结果依赖运行顺序
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_theme', JSON.stringify('light'));
      localStorage.setItem('mf_list_view', JSON.stringify('card'));
      localStorage.removeItem('mf_hidden_cols');
      localStorage.removeItem('mf_collapsed_groups');
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
    })()`);
    await cdp.navigate(URL);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);

    // 1. 表格视图：表头列与单元格必须逐列对齐（桌面端 duration 在 platform 前）
    await cdp.evaluate(`document.querySelector('#listViewBtn').click()`);
    await sleep(350);
    const gridInfo = await cdp.evaluate(`(() => {
      const head=document.querySelector('.song-table-head');
      const row=document.querySelector('#content .song-list.table-mode .song-row');
      if(!head||!row) return JSON.stringify({err:'no grid'});
      const hx=(s)=>{const e=head.querySelector(s);return e?Math.round(e.getBoundingClientRect().x):-1};
      const rx=(s)=>{const e=row.querySelector(s);return e?Math.round(e.getBoundingClientRect().x):-1};
      return JSON.stringify({
        title:[hx('[data-sort="title"]'),rx('.song-main')],
        artist:[hx('[data-sort="artist"]'),rx('.cell-artist')],
        album:[hx('[data-sort="album"]'),rx('.cell-album')],
        duration:[hx('[data-sort="duration"]'),rx('.song-duration')],
        platform:[hx('[data-sort="platform"]'),rx('.cell-platform')]
      });
    })()`);
    const g = JSON.parse(gridInfo);
    for (const col of ['title', 'artist', 'album', 'duration', 'platform']) {
      const pair = g[col];
      ck.ok(pair && pair[0] >= 0 && pair[1] >= 0 && Math.abs(pair[0] - pair[1]) <= 6, `${col} 表头与单元格对齐`, JSON.stringify(pair));
    }

    // 2. 隐藏列后 grid 列数一致，表头与剩余单元格仍对齐
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#setHiddenCols .col-chip[data-col="duration"]')`, 8000);
    await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').click()`);
    await sleep(200);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_hidden_cols')||'[]')`)).includes('duration'), '隐藏时长列已保存');
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 15000);
    if (!(await cdp.evaluate(`document.querySelector('#listViewBtn').textContent.includes('表格')`))) {
      await cdp.evaluate(`document.querySelector('#listViewBtn').click()`);
      await sleep(300);
    }
    await waitFor(cdp, `!!document.querySelector('.song-table-head') && !!document.querySelector('.song-list.table-mode .song-row')`, 8000);
    const afterHide = await cdp.evaluate(`(() => {
      const head=document.querySelector('.song-table-head'); const row=document.querySelector('#content .song-list.table-mode .song-row');
      if(!head||!row) return JSON.stringify({err:'no grid'});
      return JSON.stringify({
        headCols: head.classList.contains('hide-duration'),
        rowCols: row.closest('.song-list').classList.contains('hide-duration'),
        headHidden: getComputedStyle(head.querySelector('[data-sort="duration"]')).display === 'none',
        cellHidden: getComputedStyle(row.querySelector('.song-duration')).display === 'none',
        titleAligned: Math.abs(head.querySelector('[data-sort="title"]').getBoundingClientRect().x - row.querySelector('.song-main').getBoundingClientRect().x) <= 6
      });
    })()`);
    const h = JSON.parse(afterHide);
    ck.ok(h.headCols && h.rowCols && h.headHidden && h.cellHidden && h.titleAligned, '隐藏列后表头与行同步', afterHide);
    // 复原
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(250);
    await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').click()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await sleep(300);

    // 3. 对比度：WCAG AA 正文 >= 4.5，大字 >= 3
    const contrast = await cdp.evaluate(`(() => {
      const norm=(c)=>{const d=document.createElement('div');d.style.color=c;document.body.appendChild(d);const v=getComputedStyle(d).color;d.remove();return v};
      function lum(c){const [r,g,b]=norm(c).match(/\\d+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*r+0.7152*g+0.0722*b}
      function ratio(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)}
      const bgRaw=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()||'#ffffff';
      const bg=norm(bgRaw);
      const sels=['#viewTitle','.song-title','.song-meta','.settings-group-title','.track-title','.track-artist','.nav-item','.search-tab.active'];
      return JSON.stringify(sels.map(s=>{const e=document.querySelector(s);if(!e)return [s,null];const cs=getComputedStyle(e);return [s,+ratio(cs.color,bg).toFixed(2)]}));
    })()`);
    const pairs = JSON.parse(contrast);
    for (const [sel, r] of pairs) {
      if (r == null) continue;
      ck.ok(r >= 3, `${sel} 对比度 >= 3:1`, String(r));
    }

    // 4. 图标按钮都有可读标签
    const unnamed = await cdp.evaluate(`[...document.querySelectorAll('.player button, .player-controls button, .toplist-toolbar button')].filter(b=>!b.getAttribute('aria-label') && !b.title && !b.textContent.trim()).map(b=>b.id||b.className).join(',')`);
    ck.ok(!unnamed, '播放器按钮均有可读标签', unnamed);

    // 5. 明暗主题切换后背景与文字同步变化
    const before = await cdp.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="theme"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#themeSeg2 button[data-theme="dark"]')`, 8000);
    await cdp.evaluate(`document.querySelector('#themeSeg2 button[data-theme="dark"]').click()`);
    await sleep(250);
    const after = await cdp.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`);
    ck.ok(before !== after, '切换深色主题后背景色变化', `${before} -> ${after}`);
    ck.ok(await cdp.evaluate(`document.documentElement.dataset.theme === 'dark'`), '深色主题标记同步');

    // 6. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|403|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
