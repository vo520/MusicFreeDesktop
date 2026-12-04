/* 第41轮：真实浏览器端到端主流程回归 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');

const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第41轮 真实浏览器端到端主流程');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    // 1. 初始化
    const init = await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(init, '音源列表加载完成');
    const srcCount = await cdp.evaluate(`document.querySelectorAll('#sourceList .source-item[role=checkbox]').length`);
    ck.ok(srcCount > 0, '音源复选框渲染', `count=${srcCount}`);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').hasAttribute('playsinline')`), 'audio 带 playsinline');

    // 2. 搜索
    await cdp.evaluate(`(() => { const i = document.querySelector('#searchInput'); i.value = '晴天'; document.querySelector('#searchBtn').click(); return true; })()`);
    const got = await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    ck.ok(got, '搜索结果渲染');
    const rowCount = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`);
    ck.ok(rowCount > 0, '搜索结果非空', `rows=${rowCount}`);
    const types = await cdp.evaluate(`[...document.querySelectorAll('#searchTabs .search-tab')].map(x=>x.dataset.type).join(',')`);
    ck.ok(types === 'music,album,artist,sheet', '搜索四类 tab 齐全', types);
    const navState = await cdp.evaluate(`localStorage.getItem('mf_nav_state') || ''`);
    ck.ok(navState.includes('search'), '导航状态持久化', navState.slice(0, 60));

    // 3. 播放第一行
    const before = await cdp.evaluate(`document.querySelector('#trackTitleText').textContent`);
    await cdp.evaluate(`(() => { const r = document.querySelector('#content .song-row'); if (!r) return false; r.click(); return true; })()`);
    const titleChanged = await waitFor(cdp, `document.querySelector('#trackTitleText').textContent !== ${JSON.stringify(before)}`, 15000);
    ck.ok(titleChanged, '点击歌曲后播放条更新', await cdp.evaluate(`document.querySelector('#trackTitleText').textContent`));
    // 真实上游里猫耳FM 的 HLS 带 DRM，浏览器必然播不了；正确行为是「明确降级 + 给出候选」，
    // 因此这里接受「能播」或「已降级且给出说明」两条路径，绝不接受无限转圈。
    const playState = await waitFor(cdp, `(() => { const a = document.querySelector('#audio');
      const degraded = getComputedStyle(document.querySelector('#trialPanel')).display !== 'none'
        && /失败|DRM|保护|超时/.test(document.querySelector('#trialBadge').textContent + document.querySelector('#trialPanelSub').textContent);
      return (a && (a.readyState >= 2 || a.currentTime > 0 || !a.paused)) || degraded; })()`, 18000);
    const pinfo = await cdp.evaluate(`(() => { const a=document.querySelector('#audio'); return JSON.stringify({
      rs:a.readyState, ct:a.currentTime, paused:a.paused, err:a.error&&a.error.code,
      badge:document.querySelector('#trialBadge').textContent, trial:getComputedStyle(document.querySelector('#trialPanel')).display,
      sub:document.querySelector('#trialPanelSub').textContent.slice(0,60), alts:document.querySelectorAll('#altList .alt-item').length }); })()`);
    ck.ok(playState, '音频就绪或明确降级（非无限转圈）', pinfo);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row.playing').length === 1`), 'playing 高亮唯一');

    // 4. 收藏（真实 localStorage 写入）
    const favBefore = await cdp.evaluate(`JSON.stringify({n:JSON.parse(localStorage.getItem('mf_favorites')||'[]').length, pressed:document.querySelector('#favBtn').getAttribute('aria-pressed')})`);
    await cdp.evaluate(`document.querySelector('#favBtn').click()`);
    await sleep(400);
    const favAfter = await cdp.evaluate(`JSON.stringify({n:JSON.parse(localStorage.getItem('mf_favorites')||'[]').length, pressed:document.querySelector('#favBtn').getAttribute('aria-pressed')})`);
    const f0 = JSON.parse(favBefore), f1 = JSON.parse(favAfter);
    ck.ok(f1.n !== f0.n && f1.pressed !== f0.pressed, '收藏写入 localStorage 且按钮状态翻转', `${favBefore} -> ${favAfter}`);

    // 5. 歌词面板
    // 自动换源失败时产品会主动打开歌词面板展示常驻说明；先归零再测按钮，避免把「已打开」误判成失败。
    await cdp.evaluate(`(() => { if (document.querySelector('#lyricPanel').classList.contains('open')) document.querySelector('#lyricClose').click(); })()`);
    await sleep(250);
    await cdp.evaluate(`document.querySelector('#lyricBtn').click()`);
    await sleep(900);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').classList.contains('open')`), '歌词面板打开');
    await cdp.evaluate(`document.querySelector('#lyricClose').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`!document.querySelector('#lyricPanel').classList.contains('open')`), '歌词面板关闭');

    // 6. 队列面板
    await cdp.evaluate(`document.querySelector('#queueBtn').click()`);
    await sleep(400);
    const qinfo = await cdp.evaluate(`JSON.stringify({open:document.querySelector('#queuePanel').classList.contains('open'), rows:document.querySelectorAll('#queueList .queue-row').length, count:document.querySelector('#queueCount').textContent, html:document.querySelector('#queueList').innerHTML.slice(0,100)})`);
    ck.ok(JSON.parse(qinfo).open && JSON.parse(qinfo).rows > 0, '播放队列有内容', qinfo);
    await cdp.evaluate(`document.querySelector('#queueClose').click()`);

    // 7. 导航切换：推荐 / 最新 / 榜单 / 收藏 / 设置
    for (const view of ['recommend', 'latest', 'toplists', 'favorites', 'settings', 'theme', 'shortcuts']) {
      await cdp.evaluate(`document.querySelector('.nav-item[data-view="${view}"]').click()`);
      await sleep(view === 'recommend' || view === 'latest' || view === 'toplists' ? 1600 : 350);
      const state = await cdp.evaluate(`JSON.stringify({title:document.querySelector('#viewTitle').textContent, html:document.querySelector('#content').innerHTML.length, active:document.querySelector('.nav-item.active')?.dataset.view})`);
      const o = JSON.parse(state);
      ck.ok(o.active === view && o.html > 0, `导航 ${view} 正常`, JSON.stringify(o));
    }

    // 8. 刷新后保留上次页面
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="favorites"]').click()`);
    await sleep(300);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    const restored = await waitFor(cdp, `document.querySelector('.nav-item.active')?.dataset.view === 'favorites'`, 6000);
    ck.ok(restored, '刷新后保留上次页面', await cdp.evaluate(`document.querySelector('.nav-item.active')?.dataset.view`));

    // 9. console 错误（过滤已知无害噪声）
    const realErrs = errs.filter((e) => !/favicon\.ico|CVDisplayLink|net::ERR_BLOCKED_BY_CLIENT|ResizeObserver loop/i.test(e));
    ck.ok(realErrs.length === 0, '无 console 错误', realErrs.slice(0, 5).join(' | '));
  } finally {
    ck.report();
    if (errs.length) console.log('原始错误日志:', errs.slice(0, 10));
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
