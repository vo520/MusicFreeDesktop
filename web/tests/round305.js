/* 第305轮：播放条 loading 态不会因为超时而永久残留（实测） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const { openPage, sleep, resetState, collectErrors } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第305轮 超时后 loading 收敛');
  const { cdp } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(600);
    // 打桩 api：模拟超时（返回带 status=504 的错误）
    await cdp.evaluate(`(() => {
      currentIndex = 0;
      playlist = [{title:'超时测试',artist:'甲',platform:'test',id:'1'}];
      window.api = async function(url) {
        if (String(url).includes('/api/url')) {
          const e = new Error('请求超时，请稍后重试');
          e.status = 504; e.timeout = true;
          throw e;
        }
        return {};
      };
    })()`);
    await cdp.evaluate(`playIndex(0)`);
    await sleep(600);
    const st = await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`);
    ck.ok(st !== 'loading', '超时后不再停在 loading 态', String(st));
    ck.ok(st === 'error' || st === 'none' || st === 'paused', '落到可辨识的终态', String(st));
    const badge = await cdp.evaluate(`document.querySelector('#trialBadge').textContent`);
    ck.ok(/失败/.test(badge), '徽标显示失败', badge);
  } finally {
    const real = errs.filter((e) => !/favicon|ERR_/.test(String(e)));
    ck.ok(real.length === 0, '无未预期的 JS 错误', real.slice(0, 2).join(' | '));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
