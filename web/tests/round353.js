/* 第353轮：实测——陈旧音源被清理且搜索不发请求 */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState, waitFor } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第353轮 陈旧条目实测');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    // 预置：手动模式 + 三个已卸载的源
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_auto_sources','false');
      localStorage.setItem('mf_source_choice', JSON.stringify(['已卸载A','已卸载B','已卸载C']));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(800);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 15000);
    await sleep(700);
    const r = JSON.parse(await cdp.evaluate(`JSON.stringify({
      count: enabledSources.size,
      names: [...enabledSources],
      stored: localStorage.getItem('mf_source_choice'),
      label: (document.querySelector('#toggleAllSources')||{}).textContent || null,
    })`));
    ck.ok(r.count === 0, '陈旧条目被清空', String(r.count));
    ck.ok(r.stored === '[]', '清理结果已落盘', String(r.stored));
    ck.ok(r.label === '全选', '0 个启用时按钮显示「全选」', String(r.label));
    // 点搜索不应发请求
    const r2 = JSON.parse(await cdp.evaluate(`(async () => {
      const input = document.querySelector('#searchInput');
      input.value = '晴天';
      let searched = false;
      const orig = window.api;
      window.api = async function(u){ if (String(u).includes('/api/search')) searched = true; return orig.apply(this, arguments); };
      document.querySelector('#searchBtn').click();
      await new Promise(r=>setTimeout(r,600));
      return JSON.stringify({ searched, view: currentView });
    })()`));
    ck.ok(!r2.searched, '没有发出搜索请求', JSON.stringify(r2));
    ck.ok(r2.view === 'plugins', '跳到音源管理页引导用户', r2.view);
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
