/* 第144轮：侧栏树项的键盘导航与焦点管理 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第144轮 侧栏树键盘');
  const tree = APP.slice(APP.indexOf('for (const [boxId, handler] of [["sheetList"'), APP.indexOf('for (const [boxId, handler] of [["sheetList"') + 1600);
  ck.ok(/ArrowDown|ArrowUp/.test(tree), '树项支持上下键导航');
  ck.ok(/stopPropagation/.test(tree), '树上方向键不让位给全局切歌');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`localStorage.setItem('mf_sheets', JSON.stringify([
      { id:'s1', title:'歌单一', songs:[] },
      { id:'s2', title:'歌单二', songs:[] },
      { id:'s3', title:'歌单三', songs:[] },
    ]))`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await cdp.evaluate(`switchView('search')`);
    await sleep(300);

    // headless 视口 ≤800px 时侧栏是隐藏抽屉，树项 visibility:hidden 拿不到焦点。
    // 真实窄屏用户也要先开侧栏，所以这里显式打开。
    await cdp.evaluate(`openSidebar()`);
    await sleep(250);

    const n = await cdp.evaluate(`document.querySelectorAll('#sheetList .tree-item').length`);
    ck.ok(n === 3, '三个歌单树项', String(n));

    // 树项有 tabindex 与 role
    const attrs = await cdp.evaluate(`JSON.stringify([...document.querySelectorAll('#sheetList .tree-item')].map(i => ({ ti:i.tabIndex, role:i.getAttribute('role'), sheet:i.dataset.sheet })))`);
    ck.ok(JSON.parse(attrs).every((i) => i.ti === 0 && i.role === 'button'), '树项可聚焦且语义正确', attrs);

    // ↓ 移动
    const moved = await cdp.evaluate(`(() => {
      const items = [...document.querySelectorAll('#sheetList .tree-item')];
      items[0].focus();
      items[0].dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true }));
      const a = document.activeElement;
      return JSON.stringify({ sheet: a && a.dataset ? a.dataset.sheet : null, same: a === items[0] });
    })()`);
    ck.ok(JSON.parse(moved).sheet === 's2', '↓ 移动到下一个歌单', moved);

    // Enter 打开
    await cdp.evaluate(`(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', bubbles:true })); })()`);
    await sleep(250);
    const opened = await cdp.evaluate(`JSON.stringify({ view: currentView, navSheetId, title: document.querySelector('#viewTitle').textContent })`);
    const o = JSON.parse(opened);
    ck.ok(o.view === 'sheet' && o.navSheetId === 's2', 'Enter 打开对应歌单', opened);
    ck.ok(o.title === '歌单二', '标题同步', opened);

    // 打开后 hash 要同步（分享链接）
    ck.ok(await cdp.evaluate(`location.hash`) === '#sheet', '歌单页 hash 同步', await cdp.evaluate(`location.hash`));

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
