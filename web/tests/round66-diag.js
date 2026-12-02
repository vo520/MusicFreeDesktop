/* 临时诊断：搜索历史键盘导航状态 */
'use strict';
const { openPage, closeTarget, waitFor, sleep } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
(async () => {
  const { cdp, target } = await openPage(URL);
  try {
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_history', JSON.stringify(['晴天','稻香']));
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value=''; i.blur();
      setTimeout(()=>{ i.focus(); i.dispatchEvent(new FocusEvent('focus',{bubbles:true})); }, 60); })()`);
    await sleep(300);
    console.log('before', await cdp.evaluate(`JSON.stringify({
      active: document.activeElement?.id,
      show: document.querySelector('#searchHistory').classList.contains('show'),
      n: document.querySelectorAll('#searchHistory .history-item').length,
      sel: document.querySelectorAll('#searchHistory .history-item[aria-selected="true"]').length,
      hist: localStorage.getItem('mf_history')
    })`));
    await cdp.send('Input.dispatchKeyEvent', {type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40,nativeVirtualKeyCode:40});
    await cdp.send('Input.dispatchKeyEvent', {type:'keyUp',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40,nativeVirtualKeyCode:40});
    await sleep(200);
    console.log('after', await cdp.evaluate(`JSON.stringify({
      active: document.activeElement?.id,
      show: document.querySelector('#searchHistory').classList.contains('show'),
      n: document.querySelectorAll('#searchHistory .history-item').length,
      sel: document.querySelectorAll('#searchHistory .history-item[aria-selected="true"]').length,
      activeItems: [...document.querySelectorAll('#searchHistory .history-item')].map(x=>x.getAttribute('aria-selected'))
    })`));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
