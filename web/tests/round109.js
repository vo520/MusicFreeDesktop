/* 第111轮：搜索历史单条删除（对齐桌面端 removeSearchHistory） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第111轮 搜索历史单条删除');
  ck.ok(/class="history-del"/.test(APP), '历史项有删除按钮');
  // 现在写前重读存储再过滤（多标签页场景下内存副本可能是旧的），
  // 断言「只按这个 key 过滤」而不是盯内存变量的赋值形式。
  ck.ok(/loadArrJSON\("mf_history"\)\.filter\(\(x\) => x !== k\)/.test(APP), '单条删除只移除该条');
  ck.ok(/\.history-del/.test(CSS), '删除按钮有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_history', JSON.stringify(['晴天','稻香','七里香']));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 历史渲染出 3 条，各带删除按钮
    await cdp.evaluate(`renderSearchHistory()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`) === 3, '渲染 3 条历史');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-del').length`) === 3, '每条都有删除按钮');

    // 2. 删除按钮默认隐藏，hover 显示
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#searchHistory .history-del')).opacity`) === '0', '删除按钮默认隐藏');

    // 3. 删中间那条
    await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-del')[1].click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`) === 2, '删除后剩 2 条');
    const kept = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_history')).join(',')`);
    ck.ok(kept === '晴天,七里香', '只删了中间那条', kept);

    // 4. 删除不触发搜索
    ck.ok(await cdp.evaluate(`document.querySelector('#searchInput').value`) === '', '删除不触发搜索');

    // 5. 删到空 → 面板内容清空
    await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-del')[0].click()`);
    await sleep(250);
    await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-del')[0].click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#searchHistory .history-item').length`) === 0, '删空后无历史项');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_history')).length`) === 0, '存储同步清空');

    // 6. 点历史项文本仍然走搜索
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_history', JSON.stringify(['夜曲']));
      searchHistory = ['夜曲'];
      renderSearchHistory();
    })()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('#searchHistory .history-item .history-text').click()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`document.querySelector('#searchInput').value`) === '夜曲', '点文本填入关键词');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
