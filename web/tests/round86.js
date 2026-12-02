/* 第86轮：Tab 组件键盘导航对齐 ARIA tabs 模式 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

const KEYS = { left: { key:'ArrowLeft', code:'ArrowLeft', vk:37 }, right: { key:'ArrowRight', code:'ArrowRight', vk:39 },
  home: { key:'Home', code:'Home', vk:36 }, end: { key:'End', code:'End', vk:35 } };

async function press(cdp, name) {
  const k = KEYS[name];
  await cdp.send('Input.dispatchKeyEvent', { type:'keyDown', key:k.key, code:k.code, windowsVirtualKeyCode:k.vk, nativeVirtualKeyCode:k.vk });
  await cdp.send('Input.dispatchKeyEvent', { type:'keyUp', key:k.key, code:k.code, windowsVirtualKeyCode:k.vk, nativeVirtualKeyCode:k.vk });
}

(async () => {
  const ck = new Checks('第86轮 Tab 键盘导航');
  ck.ok(/function bindTablistKeys\(/.test(APP), '通用 tablist 键盘绑定存在');
  ck.ok(/b\.tabIndex = on \? 0 : -1/.test(APP), 'roving tabindex 已实现');
  ck.ok(/e\.key === "Home"/.test(APP) && /e\.key === "End"/.test(APP), 'Home/End 支持');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_case_sensitive', JSON.stringify(false));
      // 归零本地音乐视图：残留的偏好会让首个 tab 不是选中态，断言就会误判
      localStorage.setItem('mf_local_view', JSON.stringify('list'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await waitFor(cdp, `document.querySelector('#searchTabs').style.display !== 'none'`, 8000);

    // 1. roving tabindex：只有当前 tab 是 0
    const tabIdx = await cdp.evaluate(`[...document.querySelectorAll('#searchTabs .search-tab')].map(x=>x.tabIndex)`);
    ck.ok(JSON.stringify(tabIdx) === '[0,-1,-1,-1]', '初始只有第一个 tab 在 Tab 序列', JSON.stringify(tabIdx));

    // 2. → 切到下一个并聚焦
    await cdp.evaluate(`document.querySelector('#searchTabs .search-tab').focus()`);
    await press(cdp, 'right');
    await sleep(200);
    ck.ok(await cdp.evaluate(`searchType`) === 'album', '→ 切换到专辑');
    ck.ok(await cdp.evaluate(`document.activeElement?.dataset?.type`) === 'album', '焦点跟随到新 tab');
    ck.ok(await cdp.evaluate(`document.querySelector('#searchTabs .search-tab[data-type="album"]').getAttribute('aria-selected')`) === 'true', 'aria-selected 同步');
    ck.ok(await cdp.evaluate(`document.querySelector('#searchTabs .search-tab[data-type="album"]').tabIndex`) === 0, '新 tab 进入 Tab 序列');
    ck.ok(await cdp.evaluate(`document.querySelector('#searchTabs .search-tab[data-type="music"]').tabIndex`) === -1, '旧 tab 退出 Tab 序列');

    // 3. ← 回到上一个
    await press(cdp, 'left');
    await sleep(200);
    ck.ok(await cdp.evaluate(`searchType`) === 'music', '← 切回歌曲');

    // 4. End / Home
    await press(cdp, 'end');
    await sleep(200);
    ck.ok(await cdp.evaluate(`searchType`) === 'sheet', 'End 跳到最后一个 tab');
    await press(cdp, 'home');
    await sleep(200);
    ck.ok(await cdp.evaluate(`searchType`) === 'music', 'Home 跳到第一个 tab');

    // 5. 本地音乐视图 tab 也支持方向键
    await cdp.evaluate(`(() => {
      switchView('local', {silent:true});
      localTracks = [{id:'t1',title:'测试曲',artist:'测试员'}];
      renderLocalMusic();
    })()`);
    await sleep(400);
    const hasLocalTabs = await cdp.evaluate(`document.querySelectorAll('#content .local-view-tab').length`);
    ck.ok(hasLocalTabs === 3, '本地音乐有三个视图 tab', String(hasLocalTabs));
    if (hasLocalTabs === 3) {
      const lIdx = await cdp.evaluate(`[...document.querySelectorAll('#content .local-view-tab')].map(x=>x.tabIndex)`);
      ck.ok(JSON.stringify(lIdx) === '[0,-1,-1]', '本地视图 tab 也用 roving tabindex', JSON.stringify(lIdx));
      await cdp.evaluate(`document.querySelector('#content .local-view-tab').focus()`);
      await press(cdp, 'right');
      await sleep(200);
      ck.ok(await cdp.evaluate(`localViewMode`) === 'artist', '本地视图方向键切换生效');
      ck.ok(await cdp.evaluate(`document.querySelector('#content .local-view-tab[data-mode="artist"]').getAttribute('aria-selected')`) === 'true', '本地视图 aria-selected 同步');
    }

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
