/* 第116轮：空状态差异提示 + 独立的新建歌单入口 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第116轮 空状态差异与新建歌单入口');
  ck.ok(/function promptNewSheet\(/.test(APP), '新建歌单入口函数存在');
  ck.ok(/id="newSheetBtn"/.test(APP), '收藏页有新建歌单按钮');
  ck.ok(APP.includes('$("sheetCreateBtn").onclick = promptNewSheet'), '侧栏新建统一走同一入口');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 无歌单无收藏 → 空态区分「还没有歌单」
    await cdp.evaluate(`(() => { localSheets = []; favorites = []; renderSheetTree(); renderFavorites(); })()`);
    await sleep(300);
    const t1 = await cdp.evaluate(`document.querySelector('#content .empty-title')?.textContent`);
    ck.ok(t1 === '还没有歌单', '无歌单时提示「还没有歌单」', String(t1));
    ck.ok(await cdp.evaluate(`!!document.querySelector('#newSheetBtn')`) === true, '空态也有新建歌单按钮');

    // 2. 点新建歌单 → 打开 picker
    await cdp.evaluate(`document.querySelector('#newSheetBtn').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#sheetPicker')).display`) === 'flex', '打开新建歌单弹窗');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#pickerSub').textContent`)).includes('创建'), '弹窗标题正确');

    // 3. 输入名字创建
    await cdp.evaluate(`(() => {
      document.querySelector('#pickerNewName').value = '测试歌单';
      document.querySelector('#pickerCreate').click();
    })()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_sheets')||'[]').some(s=>s.title==='测试歌单')`) === true, '歌单创建成功');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#sheetPicker')).display`) === 'none', '创建后弹窗关闭');

    // 4. 有歌单但无收藏 → 空态改为「还没有收藏」
    await cdp.evaluate(`(() => { favorites = []; renderFavorites(); })()`);
    await sleep(300);
    const t2 = await cdp.evaluate(`document.querySelector('#content .empty-title')?.textContent`);
    ck.ok(t2 === '还没有收藏', '有歌单无收藏时提示「还没有收藏」', String(t2));
    ck.ok(await cdp.evaluate(`document.querySelector('#clearFavsBtn').style.display`) === 'none', '无收藏时隐藏清空按钮');

    // 5. 有收藏时正常渲染 + 两个按钮都在
    await cdp.evaluate(`(() => {
      favorites = [{ platform:'test', id:'f1', title:'收藏歌', artist:'甲' }];
      saveJSON('mf_favorites', favorites);
      renderFavorites();
    })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 1, '有收藏时渲染歌曲行');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#newSheetBtn')`) === true, '有收藏时也有新建歌单按钮');
    ck.ok(await cdp.evaluate(`document.querySelector('#clearFavsBtn').style.display`) !== 'none', '有收藏时显示清空按钮');

    // 6. 侧栏树也显示新建指引（先把歌单清空回到空态）
    await cdp.evaluate(`(() => { localSheets = []; persistSheets(); renderSheetTree(); })()`);
    await sleep(250);
    ck.ok(String(await cdp.evaluate(`document.querySelector('#sheetList').textContent`)).includes('新建'), '侧栏空态给出新建指引');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
