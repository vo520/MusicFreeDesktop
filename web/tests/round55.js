/* 第55轮：歌单/本地音乐/下载交互对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第55轮 歌单/本地音乐/下载');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 新建空歌单
    const beforeSheets = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length`);
    await cdp.evaluate(`document.querySelector('#sheetCreateBtn').click()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`getComputedStyle(document.querySelector('#sheetPicker')).display`)) !== 'none', '新建歌单弹窗打开');
    const sheetName = '测试歌单' + Date.now().toString().slice(-5);
    await cdp.evaluate(`(() => { document.querySelector('#pickerNewName').value=${JSON.stringify(sheetName)}; document.querySelector('#pickerCreate').click(); })()`);
    await sleep(300);
    const afterSheets = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').length`);
    ck.ok(afterSheets === beforeSheets + 1, '新建歌单写入 localStorage', `${beforeSheets} -> ${afterSheets}`);
    ck.ok(await cdp.evaluate(`[...document.querySelectorAll('#sheetList .tree-item')].some(x=>x.textContent.includes(${JSON.stringify(sheetName)}))`), '新歌单出现在侧栏树');

    // 2. 搜索 → 收藏 → 加入歌单
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row .row-fav').click()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_favorites')||'[]').length`)) > 0, '收藏写入 localStorage');

    // 3. 右键菜单完整
    const row = await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200})); return true; })()`);
    await sleep(250);
    const actions = await cdp.evaluate(`[...document.querySelectorAll('#ctxMenu .ctx-item')].map(x=>x.dataset.action).join(',')`);
    ck.ok(row && /next/.test(actions) && /sheet/.test(actions) && /fav/.test(actions) && /detail/.test(actions) && /download/.test(actions), '右键菜单核心动作齐全', actions);

    // 4. 加入歌单：点 sheet 动作 → 选刚建的歌单
    await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      p.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    })()`);
    await sleep(250);
    await cdp.evaluate(`(() => {
      const items=[...document.querySelectorAll('#ctxSubMenu .ctx-item')];
      const t=items.find(x=>/新建歌单/.test(x.textContent)); if(t) t.click();
    })()`);
    await sleep(300);
    const picked = await cdp.evaluate(`(() => { const items=[...document.querySelectorAll('#pickerList [data-sheet]')]; const t=items.find(x=>x.textContent.includes(${JSON.stringify(sheetName)})); if(!t)return false; t.click(); return true; })()`);
    await sleep(300);
    ck.ok(picked, '歌曲加入指定歌单');
    const sheetSongs = await cdp.evaluate(`(() => { const s=JSON.parse(localStorage.getItem('mf_sheets')||'[]').find(x=>x.title.includes(${JSON.stringify(sheetName)})); return s ? s.songs.length : -1; })()`);
    ck.ok(sheetSongs > 0, '歌单内歌曲数增加', String(sheetSongs));

    // 5. 打开歌单视图
    await cdp.evaluate(`(() => { const t=[...document.querySelectorAll('#sheetList .tree-item')].find(x=>x.textContent.includes(${JSON.stringify(sheetName)})); if(t)t.click(); })()`);
    await sleep(350);
    ck.ok((await cdp.evaluate(`location.hash`)) === '#sheet' && (await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`)) > 0, '歌单视图打开且有歌曲');

    // 6. 删除歌单（歌单视图工具栏的删除按钮）
    ck.ok(await cdp.evaluate(`!!document.querySelector('#sheetDelete')`), '歌单视图有删除按钮');
    await cdp.evaluate(`document.querySelector('#sheetDelete').click()`);
    await sleep(200);
    const confirm = await cdp.evaluate(`(() => { const b=[...document.querySelectorAll('#modalActions button')].find(x=>x.textContent.trim()==='删除'); if(b){b.click();return true} return false; })()`);
    await sleep(300);
    ck.ok(confirm, '删除歌单有确认框');
    const afterDel = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').some(x=>x.title.includes(${JSON.stringify(sheetName)}))`);
    ck.ok(!afterDel, '删除歌单生效');

    // 7. 本地音乐三视图
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="local"]').click()`);
    await sleep(500);
    const tabs = await cdp.evaluate(`[...document.querySelectorAll('#content .local-view-tab')].map(x=>x.dataset.mode).join(',')`);
    ck.ok(tabs === 'list,artist,album', '本地音乐三视图齐全', tabs);
    await cdp.evaluate(`(() => { const t=[...document.querySelectorAll('#content .local-view-tab')].find(x=>x.dataset.mode==='artist'); if(t)t.click(); })()`);
    await sleep(250);
    ck.ok((await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_local_view')||'null')`)) === 'artist', '本地视图切换持久化');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .local-view-tab.active')?.dataset.mode === 'artist'`), '本地视图 tab 高亮同步');

    // 8. 下载管理页
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="download"]').click()`);
    await sleep(500);
    ck.ok(await cdp.evaluate(`document.querySelector('#viewTitle').textContent === '下载管理' && document.querySelector('#content').textContent.trim().length > 0`), '下载管理页渲染');

    // 9. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|403|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
