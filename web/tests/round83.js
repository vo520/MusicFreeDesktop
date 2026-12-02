/* 第83轮：顶部前进/后退对齐桌面端 Header Navigator */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第83轮 前进后退');
  ck.ok(/id="navBackBtn"/.test(HTML) && /id="navForwardBtn"/.test(HTML), '前进/后退按钮存在');
  ck.ok(/function pushNavHistory\(/.test(APP), '视图历史栈存在');
  ck.ok(/function navGo\(/.test(APP), '前进后退跳转函数存在');
  ck.ok(/navHistoryStack\.length = navHistoryIndex \+ 1/.test(APP), '新跳转截断前进方向历史');
  ck.ok(/\.navigator-btn:disabled/.test(CSS), '禁用态有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}))`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 初始状态：没有历史，两个按钮都禁用
    ck.ok(await cdp.evaluate(`document.querySelector('#navBackBtn').disabled`), '初始后退按钮禁用');
    ck.ok(await cdp.evaluate(`document.querySelector('#navForwardBtn').disabled`), '初始前进按钮禁用');

    // 2. 依次切换视图
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="favorites"]').click()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#navBackBtn').disabled`) === false, '切换视图后后退可用');
    ck.ok(await cdp.evaluate(`document.querySelector('#navForwardBtn').disabled`) === true, '最新位置前进不可用');

    // 3. 后退
    await cdp.evaluate(`document.querySelector('#navBackBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`currentView`) === 'favorites', '后退回到上一个视图');
    ck.ok(await cdp.evaluate(`document.querySelector('.nav-item[data-view="favorites"]').classList.contains('active')`), '后退后导航高亮同步');
    ck.ok(await cdp.evaluate(`document.querySelector('#navForwardBtn').disabled`) === false, '后退后前进可用');

    // 4. 前进
    await cdp.evaluate(`document.querySelector('#navForwardBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`currentView`) === 'settings', '前进回到后一个视图');

    // 5. 后退后再点新的视图：前进方向的历史必须被截断
    await cdp.evaluate(`document.querySelector('#navBackBtn').click()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="recent"]').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#navForwardBtn').disabled`) === true, '新跳转后前进方向历史被截断');
    ck.ok(await cdp.evaluate(`currentView`) === 'recent', '新跳转生效');

    // 6. 同一视图重复点击不产生新历史
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="recent"]').click()`);
    await sleep(150);
    await cdp.evaluate(`document.querySelector('#navBackBtn').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`currentView`) === 'favorites', '重复点击同一视图不新增历史');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
