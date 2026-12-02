/* 临时诊断：nav-item 对比度 */
'use strict';
const { openPage, closeTarget, waitFor } = require('./cdp-lib');
(async () => {
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  try {
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    console.log(await cdp.evaluate(`JSON.stringify({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('mf_theme'),
      nav: [...document.querySelectorAll('.nav-item')].slice(0,4).map(e=>({
        text:e.textContent.trim(), cls:e.className, color:getComputedStyle(e).color,
        bg:getComputedStyle(e).backgroundColor
      }))
    })`));
  } finally { cdp.close(); await closeTarget(target.id); }
})().catch(e => { console.error(e); process.exitCode = 1; });
