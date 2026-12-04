/* 第322轮：实测——结果不足一屏时自动加载更多必须触发 */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState, waitFor } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第322轮 不足一屏自动加载');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_history', JSON.stringify(['晴天']));
      localStorage.setItem('mf_auto_load_more','true');
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 打桩：每页 2 首，共 3 页
    await cdp.evaluate(`(() => {
      window.__apiCalls = 0;
      const orig = window.api;
      window.api = async function(url) {
        if (String(url).includes('/api/search')) {
          window.__apiCalls++;
          const page = Number((String(url).match(/page=(\\d+)/)||[])[1]||1);
          return { data: [{ platform:'测试源', isEnd: page >= 3, data: Array.from({length:2},(_,i)=>({id:'p'+page+'_'+i,title:'第'+page+'页'+i,artist:'x',platform:'测试源'})) }], allEnd: page >= 3 };
        }
        return orig.apply(this, arguments);
      };
    })()`);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await sleep(2500);
    const info = JSON.parse(await cdp.evaluate(`JSON.stringify({
      calls: window.__apiCalls,
      rows: document.querySelectorAll('#content .song-row').length,
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    })`));
    // 核心断言：没有用户滚动，自动加载就应该把 3 页都拉完
    ck.ok(info.calls >= 2, '不足一屏时自动加载被触发', JSON.stringify(info));
    ck.ok(info.rows >= 4, '多页结果被自动加载', String(info.rows));
    ck.ok(info.calls <= 4, '不会无限加载', String(info.calls));
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
