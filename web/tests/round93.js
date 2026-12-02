/* 第93轮：空状态组件统一对齐桌面端 Empty */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第93轮 空态统一');
  ck.ok(/function emptyHtml\(/.test(APP), '统一空态组件存在');
  ck.ok(/function emptyInline\(/.test(APP), '列表内小空态存在');
  ck.ok(/class="empty-title"/.test(APP), '空态有标题元素');
  ck.ok(/role="status"/.test(APP), '空态有 status 语义（读屏可读）');
  ck.ok(/min-height: 300px/.test(CSS), '空态最小高度对齐桌面端');
  ck.ok(/\.empty-inline/.test(CSS), '小空态有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 收藏页空态
    await cdp.evaluate(`(() => { localStorage.setItem('mf_favorites','[]'); favorites = []; renderFavorites(); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-state')`), '收藏页空态使用统一组件');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-title')`), '空态有标题元素');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .empty-state').getAttribute('role')`) === 'status', '空态有 status 语义');
    const h = await cdp.evaluate(`document.querySelector('#content .empty-state').getBoundingClientRect().height`);
    ck.ok(h >= 300, '空态最小高度 300px', String(h));

    // 2. 最近播放空态
    await cdp.evaluate(`(() => { localStorage.setItem('mf_recent_plays','[]'); recentPlays = []; renderRecent(); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-state')`), '最近播放空态统一');

    // 3. 下载页空态用小空态（不是整页）
    await cdp.evaluate(`(() => { localStorage.setItem('mf_downloads','[]'); downloads = []; renderDownloads(); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-inline')`), '下载页列表内用小空态');
    ck.ok(await cdp.evaluate(`!document.querySelector('#content .empty-state')`), '下载页列表内不占用整页空态');

    // 4. 快捷键无匹配
    await cdp.evaluate(`(() => {
      switchView('shortcuts', {silent:true});
      const inp = document.querySelector('#shortcutSearch');
      inp.value = 'zzzz不存在';
      inp.dispatchEvent(new Event('input', {bubbles:true}));
    })()`);
    await sleep(250);
    const sc = await cdp.evaluate(`!!document.querySelector('#content .empty-state')`);
    ck.ok(sc, '快捷键无匹配显示统一空态');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
