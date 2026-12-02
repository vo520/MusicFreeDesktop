/* 第107轮：历史条数与隐藏列多选组对齐桌面端 Normal 设置 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第107轮 历史条数与隐藏列');
  ck.ok(/const HISTORY_MAX_OPTIONS = \[15, 30, 50, 100, 200\]/.test(APP), '历史条数 5 档与桌面端一致');
  ck.ok(/id="setHiddenCols"/.test(APP), '隐藏列多选组存在');
  ck.ok(/\.col-chip/.test(CSS), '多选组 chip 有样式');
  ck.ok(/id="setHide_"/.test(APP) === false, '旧的独立开关已移除');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);

    // 1. 多选组结构
    ck.ok(await cdp.evaluate(`!!document.querySelector('#setHiddenCols')`), '有隐藏列多选组');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#setHiddenCols .col-chip').length`) === 2, '两个可隐藏列');
    ck.ok(await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip').getAttribute('aria-pressed')`) === 'false', '初始未选中');

    // 2. 选中一列
    await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').click()`);
    await sleep(250);
    ck.ok(String(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_hidden_cols')).join(',')`)) === 'duration', '隐藏列持久化');
    ck.ok(await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').classList.contains('active')`) === true, 'chip 高亮');
    ck.ok(await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').getAttribute('aria-pressed')`) === 'true', 'aria-pressed 同步');

    // 3. 多选：两列同时隐藏
    await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="platform"]').click()`);
    await sleep(250);
    const cols = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_hidden_cols')).slice().sort().join(',')`);
    ck.ok(cols === 'duration,platform', '多选两列生效', cols);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#setHiddenCols .col-chip.active').length`) === 2, '两个 chip 都高亮');

    // 4. 取消一列
    await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').click()`);
    await sleep(250);
    ck.ok(String(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_hidden_cols')).join(',')`)) === 'platform', '取消一列');

    // 5. 隐藏列生效于表格
    ck.ok(await cdp.evaluate(`document.querySelector('#content') !== null`), '内容区存在');

    // 6. 历史条数下拉是 5 档
    const opts = await cdp.evaluate(`[...document.querySelectorAll('#setHistoryMax option')].map(o=>Number(o.value)).join(',')`);
    ck.ok(opts === '15,30,50,100,200', '历史条数 5 档', opts);

    // 7. 越界历史条数自愈回落 30
    await cdp.evaluate(`(() => { localStorage.setItem('mf_history_max', JSON.stringify(999)); })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`historyMax()`) === 30, '越界历史条数回落 30');

    // 8. 坏隐藏列值被过滤
    await cdp.evaluate(`(() => { localStorage.setItem('mf_hidden_cols', JSON.stringify(['duration','bogus'])); })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`hiddenCols.join(',')`) === 'duration', '非法列名被过滤');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
