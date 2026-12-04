/* 第124轮：桌面歌词锁定态与跨窗口消息边界 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, text, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.css'), 'utf8');

(async () => {
  const ck = new Checks('第124轮 桌面歌词锁定与消息');
  ck.ok(/\$\("dlSetting"\)\.onclick = \(\) => \{[\s\S]{0,200}cfg\.locked/.test(JS), '锁定时设置按钮被拦截');
  ck.ok(/\.dl-wrap\.locked \.dl-resize \{[^}]*opacity: 0[^}]*pointer-events: none/.test(CSS), '锁定态隐藏缩放把手');
  ck.ok(/lines\.filter\(\(l\) => l && typeof l\.content === "string"\)/.test(JS), '歌词行元素形状校验');

  const { cdp, target } = await openPage(`${URL}api/lyric-window?from=cdp-round124`);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`localStorage.setItem('mf_dl_config', JSON.stringify({ size: 48, font: '', color: '#ffffff', stroke: '#000000', strokeWidth: 3, locked: true }))`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await sleep(200);

    ck.ok(await cdp.evaluate(`document.querySelector('#dlLock').textContent.includes('🔒')`), '加载配置后显示锁定图标');
    ck.ok(await cdp.evaluate(`document.querySelector('#dlWrap').classList.contains('locked')`), '锁定态样式类生效');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#dlSetting').disabled`), '锁定时设置按钮禁用');
    ck.ok(await cdp.evaluate(`(() => { const s = getComputedStyle(document.querySelector('#dlResize')); return s.opacity === '0' && s.pointerEvents === 'none'; })()`), '锁定时缩放把手不可见不可点');

    // 锁定态点设置不能打开面板
    await cdp.evaluate(`document.querySelector('#dlSetting').click()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#dlSettings').style.display`) === 'none', '锁定时点设置仍不显示面板');

    // 锁定态拖缩放把手不能改窗口尺寸
    await cdp.evaluate(`(() => {
      window.__resizes = 0; window.resizeTo = () => { window.__resizes++; };
      const h = document.querySelector('#dlResize');
      h.setPointerCapture = () => {};
      h.dispatchEvent(new PointerEvent('pointerdown', { clientX: 10, clientY: 10, pointerId: 1, bubbles: true }));
      h.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 100, pointerId: 1, bubbles: true }));
      h.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
    })()`);
    ck.ok(await cdp.evaluate(`window.__resizes`) === 0, '锁定时拖动不调整窗口');

    // 解锁后设置与缩放恢复
    await cdp.evaluate(`document.querySelector('#dlLock').click()`);
    await sleep(100);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#dlSetting').disabled`)), '解锁后设置按钮恢复');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#dlResize')).display`) !== 'none', '解锁后缩放把手可见');
    // 解锁时 applyCfg 会把「被锁定藏起」的面板恢复显示（hiddenByLock 标记），
    // 所以此时面板可能已经是 flex。语义上要验证的是「解锁后面板可用」，
    // 而不是「点一次按钮后一定是 flex」—— 再点一次会把已显示的面板关掉。
    const disp = await cdp.evaluate(`document.querySelector('#dlSettings').style.display`);
    ck.ok(disp === 'flex' || disp === '', '解锁后设置面板可见（未隐藏）', disp);
    // 显式走一遍「点设置按钮」的路径：先确保关闭，再点开
    await cdp.evaluate(`(() => {
      const box = document.querySelector('#dlSettings');
      if (box.style.display !== 'none') box.style.display = 'none';
    })()`);
    await cdp.evaluate(`document.querySelector('#dlSetting').click()`);
    ck.ok(await cdp.evaluate(`document.querySelector('#dlSettings').style.display`) === 'flex', '解锁后可打开设置面板');

    // 跨窗口消息：忽略不属于自己主窗口的状态
    const before = await text(cdp, '#dlCurrent');
    await cdp.evaluate(`(() => {
      const ch = new BroadcastChannel('musicfree-desktop-lyric');
      ch.postMessage({ type: 'state', from: 'other-main-window', title: '别的窗口的歌', lines: [], active: -1, playing: false });
    })()`);
    await sleep(150);
    ck.ok(await text(cdp, '#dlCurrent') === before, '忽略其他主窗口的状态广播');

    // 脏歌词行 [null] 不能让渲染抛异常
    await cdp.evaluate(`(() => {
      const ch = new BroadcastChannel('musicfree-desktop-lyric');
      ch.postMessage({ type: 'state', from: 'cdp-round124', title: '脏歌词测试', lines: [null, { content: '正常一行' }], active: 0, playing: true });
    })()`);
    await sleep(150);
    ck.ok((await text(cdp, '#dlCurrent')).includes('脏歌词测试') || (await text(cdp, '#dlCurrent')).includes('正常一行'), '脏歌词行不阻断渲染');
    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
