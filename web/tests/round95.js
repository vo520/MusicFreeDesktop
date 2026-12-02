/* 第95轮：统一加载状态对齐桌面端 Loading */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第95轮 加载态');
  ck.ok(/function loadingHtml\(/.test(APP), '统一加载态组件存在');
  ck.ok(/class="spinner-container"/.test(APP), '三条柱动画结构存在');
  ck.ok(/aria-live="polite"/.test(APP), '加载态有 live region（读屏可播报）');
  ck.ok(/min-height: 300px/.test(CSS), '加载态最小高度对齐桌面端');
  ck.ok(/@keyframes mf-bars/.test(CSS) && /@keyframes mf-dots/.test(CSS), '柱动画与省略号动画存在');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 统一加载态结构
    await cdp.evaluate(`loading('加载推荐分类...')`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .loading-state')`), '渲染统一加载态');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .spinner-container div').length`) === 3, '三条柱动画');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .loading-state').getAttribute('aria-live')`) === 'polite', 'live region 正确');
    const lh = await cdp.evaluate(`document.querySelector('#content .loading-state').getBoundingClientRect().height`);
    ck.ok(lh >= 300, '加载态最小高度 300px', String(lh));

    // 2. 歌词面板也用同一套（打桩 api 让它停在加载态，避免请求返回后被覆盖）
    await cdp.evaluate(`(() => {
      window.__origApi = window.api;
      window.api = async function(url) {
        if (String(url).includes('/api/lyric')) { await new Promise(r=>setTimeout(r,3000)); return { lyric: '' }; }
        return window.__origApi(url);
      };
      loadLyric({title:'x',artist:'y',platform:'test',id:'1'}, undefined);
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#lyricContent .loading-state')`), '歌词面板用统一加载态');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#lyricContent .spinner-container')`), '歌词面板有柱动画');

    // 3. 切视图时不残留旧内容：加载态期间 content 里只有加载组件
    await cdp.evaluate(`(() => {
      document.querySelector('#content').innerHTML = '<div class="song-list"><div class="song-row">旧内容</div></div>';
      loading('加载中...');
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 0, '进入加载态清掉旧内容');

    // 4. 文案可见
    await cdp.evaluate(`loading('正在搜索...')`);
    await sleep(100);
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .loading-text').textContent`)).includes('正在搜索'), '加载文案可见');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
