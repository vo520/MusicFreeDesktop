/* 第71轮：列表多选与批量操作对齐桌面端 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第71轮 列表多选');
  // 静态断言：多选逻辑与批量菜单必须在源码里，不能只靠一次浏览器渲染偶然通过
  ck.ok(/function updateRowSelection\(/.test(APP), '存在多选状态更新函数');
  ck.ok(/function showBatchContextMenu\(/.test(APP), '存在批量右键菜单');
  ck.ok(/batch:next/.test(APP) && /batch:sheet/.test(APP), '批量菜单含下一首播放/添加到歌单');
  ck.ok(/Ctrl\+A|control.*KeyA|toLowerCase\(\)\s*===\s*"a"/i.test(APP), '存在 Ctrl/⌘+A 全选绑定');
  ck.ok(/\.song-row\.selected/.test(CSS), '选中态有独立样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_history', JSON.stringify(['晴天']));
      localStorage.removeItem('mf_collapsed_groups');
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row:not(.download-row)').length >= 3`, 25000);

    const clickRow = (i, mods = {}) => cdp.evaluate(`(() => {
      const row = document.querySelectorAll('#content .song-row:not(.download-row)')[${i}];
      if (!row) return false;
      row.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true,
        ctrlKey:${!!mods.ctrl}, metaKey:${!!mods.meta}, shiftKey:${!!mods.shift}}));
      return true;
    })()`);
    const selectedCount = () => cdp.evaluate(`document.querySelectorAll('#content .song-row.selected').length`);

    // 1. Ctrl 点选 + Shift 连选
    // 桌面端语义（第139-150轮已对齐，round135 覆盖）：Ctrl 分支**不移动** Shift 连选锚点。
    // 首次操作时没有锚点（lastSelectedRow = -1），Shift 连选退化为「只选当前行」。
    ck.ok(await clickRow(0, { ctrl: true }), 'Ctrl 点击第 1 行');
    await sleep(100);
    const c1 = await selectedCount();
    ck.ok(c1 === 1, 'Ctrl 点选一行后选中数为 1', String(c1));
    ck.ok(await clickRow(2, { shift: true }), 'Shift 点击第 3 行');
    await sleep(100);
    const c2 = await selectedCount();
    ck.ok(c2 === 1, '无锚点时 Shift 只选当前行（Ctrl 不移动锚点）', String(c2));
    const aria = await cdp.evaluate(`[...document.querySelectorAll('#content .song-row')].slice(0,3).map(x=>x.getAttribute('aria-selected'))`);
    ck.ok(aria.filter((x) => x === 'true').length === 1, '仅当前行 aria-selected=true', JSON.stringify(aria));

    // 1b. 普通点击建立锚点后，Ctrl 追加 + Shift 连选：区间从锚点算
    await clickRow(0, {});
    await sleep(100);
    await clickRow(2, { ctrl: true });
    await sleep(100);
    const anchored = await selectedCount();
    ck.ok(anchored === 2, '普通点击选中 + Ctrl 追加共 2 行', String(anchored));
    ck.ok(await clickRow(3, { shift: true }), 'Shift 点击第 4 行');
    await sleep(100);
    const c2b = await selectedCount();
    ck.ok(c2b === 4, '有锚点时 Shift 连选 0..3 共 4 行', String(c2b));

    // 2. Ctrl 再次点击取消一行
    await clickRow(1, { ctrl: true });
    await sleep(100);
    const c3 = await selectedCount();
    ck.ok(c3 === 3, 'Ctrl 再次点击取消一行', String(c3));

    // 3. Ctrl+A 全选，且不抢输入框的 Ctrl+A
    await cdp.evaluate(`(() => {
      const row = document.querySelector('#content .song-row');
      row.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, cancelable:true, key:'a', ctrlKey:true}));
    })()`);
    await sleep(150);
    const total = await cdp.evaluate(`(window.__songs||[]).length`);
    const c4 = await selectedCount();
    ck.ok(c4 === total && total >= 3, 'Ctrl+A 选中当前列表全部歌曲', `${c4}/${total}`);
    const inputSel = await cdp.evaluate(`(() => {
      const i = document.querySelector('#searchInput'); i.focus();
      const ev = new KeyboardEvent('keydown', {bubbles:true, cancelable:true, key:'a', ctrlKey:true});
      i.dispatchEvent(ev);
      return ev.defaultPrevented;
    })()`);
    ck.ok(inputSel === false, '输入框内 Ctrl+A 不被列表全选拦截');

    // 4. 多选右键显示批量菜单，批量下一首播放按选中数入队
    const q0 = await cdp.evaluate(`Number(document.querySelector('#queueCount')?.textContent || 0)`);
    await cdp.evaluate(`(() => {
      const row = document.querySelector('#content .song-row');
      row.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, clientX:200, clientY:200}));
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxMenu').style.display === 'flex'`), '多选右键打开菜单');
    ck.ok(await cdp.evaluate(`/已选中\\s+\\d+\\s+首歌曲/.test(document.querySelector('#ctxMenu .ctx-title')?.textContent||'')`), '菜单标题显示批量数量');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#ctxMenu [data-action="batch:next"]')`), '批量菜单含「下一首播放」');
    await cdp.evaluate(`document.querySelector('#ctxMenu [data-action="batch:next"]').click()`);
    await sleep(200);
    const q1 = await cdp.evaluate(`Number(document.querySelector('#queueCount')?.textContent || 0)`);
    ck.ok(q1 - q0 === c4, '批量下一首播放把全部选中项加入队列', `${q0} -> ${q1}, selected=${c4}`);

    // 5. 批量菜单「取消选择」清空选中态
    await cdp.evaluate(`(() => {
      const row = document.querySelector('#content .song-row');
      row.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, clientX:200, clientY:200}));
      document.querySelector('#ctxMenu [data-action="batch:clear"]').click();
    })()`);
    await sleep(100);
    ck.ok(await selectedCount() === 0, '取消选择清空选中态');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
