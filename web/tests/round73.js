/* 第73轮：歌单树右键菜单对齐桌面端 MySheets / StarredSheets */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第73轮 歌单树右键');
  ck.ok(/function bindTreeContextMenu\(/.test(APP), '侧栏树右键绑定存在');
  ck.ok(/custom:renameSheet/.test(APP) && /custom:deleteSheet/.test(APP), '本地歌单有重命名/删除动作');
  ck.ok(/custom:unstarSheet/.test(APP), '收藏歌单有取消收藏动作');
  ck.ok(/e\.key !== "ContextMenu"/.test(APP), '键盘 Menu 键可达');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_sheets', JSON.stringify([{id:'s_test',title:'测试歌单',songs:[],createdAt:1}]));
      localStorage.setItem('mf_starred_sheets', JSON.stringify([{platform:'test',id:'star1',title:'收藏歌单',at:1}]));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelector('#sheetList .tree-item[data-sheet="s_test"]')`, 12000);
    await waitFor(cdp, `document.querySelector('#starredList .tree-item[data-star="test::star1"]')`, 12000);

    // 1. 本地歌单右键菜单只显示重命名/删除，不混入歌曲操作
    await cdp.evaluate(`(() => {
      const el = document.querySelector('#sheetList .tree-item[data-sheet="s_test"]');
      el.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,clientX:120,clientY:200}));
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxMenu').style.display === 'flex'`), '本地歌单右键打开菜单');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#ctxMenu [data-action="custom:renameSheet"]')`), '菜单含重命名');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#ctxMenu [data-action="custom:deleteSheet"]')`), '菜单含删除歌单');
    ck.ok(await cdp.evaluate(`!document.querySelector('#ctxMenu [data-action="next"]')`), '树菜单不显示歌曲专属项');

    // 2. 重命名生效且不跳页
    await cdp.evaluate(`(() => {
      document.querySelector('#ctxMenu [data-action="custom:renameSheet"]').click();
      document.querySelector('#sheetRenameInput').value = '改名成功';
      document.querySelector('#modalActions .primary').click();
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets'))[0].title`) === '改名成功', '重命名写入 localStorage');
    ck.ok(await cdp.evaluate(`document.querySelector('#sheetList .tree-name').textContent`) === '改名成功', '树节点同步新名称');
    ck.ok(await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').classList.contains('active')`), '侧栏改名不跳走当前页面');

    // 3. 键盘 Menu 键也能打开树菜单
    await cdp.evaluate(`(() => {
      const el = document.querySelector('#sheetList .tree-item[data-sheet="s_test"]');
      el.focus();
      el.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'ContextMenu'}));
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxMenu').style.display === 'flex'`), 'Menu 键打开歌单树菜单');

    // 4. 收藏歌单右键取消收藏
    await cdp.evaluate(`(() => {
      const el = document.querySelector('#starredList .tree-item[data-star="test::star1"]');
      el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:120,clientY:280}));
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#ctxMenu [data-action="custom:unstarSheet"]')`), '收藏歌单菜单含取消收藏');
    await cdp.evaluate(`document.querySelector('#ctxMenu [data-action="custom:unstarSheet"]').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_starred_sheets')||'[]').length`) === 0, '取消收藏后存储为空');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#starredList .tree-empty')`), '树节点回到空态');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
