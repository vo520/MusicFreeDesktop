/* 第130轮：移动端侧栏抽屉的焦点陷阱与背景滚动锁 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第130轮 侧栏抽屉焦点与滚动');
  ck.ok(/function openSidebar\(\)[\s\S]{0,600}nav-open/.test(APP), '打开侧栏时给 body 加滚动锁标记');
  ck.ok(/function closeSidebar\(\)[\s\S]{0,600}nav-open/.test(APP), '关闭侧栏时移除滚动锁标记');
  ck.ok(/key !== "Tab"[\s\S]{0,400}sidebar/.test(APP), '侧栏打开时 Tab 焦点被限制在面板内');
  ck.ok(/body\.nav-open \{[^}]*overflow: hidden/.test(CSS), '滚动锁有对应 CSS');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await sleep(180);

    await cdp.evaluate(`document.querySelector('#menuBtn').focus()`);
    await cdp.evaluate(`openSidebar()`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#sidebar').classList.contains('open')`), '侧栏已打开');
    ck.ok(await cdp.evaluate(`document.querySelector('#sidebarScrim').classList.contains('show')`), '遮罩同步显示');
    ck.ok(await cdp.evaluate(`document.body.classList.contains('nav-open')`), 'body 带滚动锁标记');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.body).overflow`) === 'hidden', '背景滚动被锁住');
    ck.ok(await cdp.evaluate(`document.activeElement.closest('#sidebar') !== null`), '焦点进入侧栏');

    // 焦点陷阱：最后一项 Tab 回到第一项
    const focusLoop = await cdp.evaluate(`(() => {
      const f = [...document.querySelectorAll('#sidebar button, #sidebar [tabindex="0"]')].filter(el => el.offsetParent !== null);
      if (f.length < 2) return 'too-few';
      f[f.length - 1].focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key:'Tab', bubbles:true }));
      const wrapped = document.activeElement === f[0];
      f[0].focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key:'Tab', shiftKey:true, bubbles:true }));
      return JSON.stringify({ wrapped, back: document.activeElement === f[f.length-1] });
    })()`);
    const fl = focusLoop === 'too-few' ? { wrapped: false, back: false } : JSON.parse(focusLoop);
    ck.ok(fl.wrapped, 'Tab 从最后一项回到第一项', focusLoop);
    ck.ok(fl.back, 'Shift+Tab 从第一项回到最后一项', focusLoop);

    // Esc 关闭：滚动锁解除、焦点归还
    await cdp.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); })()`);
    await sleep(120);
    ck.ok(!(await cdp.evaluate(`document.body.classList.contains('nav-open')`)), 'Esc 关闭后移除滚动锁');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.body).overflow`) !== 'hidden', 'Esc 关闭后背景可滚动');
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'menuBtn', 'Esc 关闭后焦点归还菜单按钮');

    // 点遮罩关闭
    await cdp.evaluate(`openSidebar()`);
    await sleep(100);
    await cdp.evaluate(`document.querySelector('#sidebarScrim').click()`);
    await sleep(100);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#sidebar').classList.contains('open')`)), '点遮罩关闭侧栏');
    ck.ok(!(await cdp.evaluate(`document.body.classList.contains('nav-open')`)), '点遮罩关闭也解除滚动锁');

    // 切视图自动关闭侧栏（回归）
    await cdp.evaluate(`openSidebar()`);
    await cdp.evaluate(`switchView('favorites')`);
    await sleep(100);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#sidebar').classList.contains('open')`)), '切视图自动关闭侧栏');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
