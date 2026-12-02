/* 第106轮：桌面歌词锁定（对齐桌面端 lyric.lockLyric） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const DLJS = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');

(async () => {
  const ck = new Checks('第106轮 桌面歌词锁定');
  ck.ok(/function desktopLyricLocked\(/.test(APP), '锁定状态读取函数存在');
  ck.ok(/function setDesktopLyricLocked\(/.test(APP), '锁定设置函数存在');
  ck.ok(/id="setLockDesktopLyric"/.test(APP), '设置页有锁定开关');
  ck.ok(/msg\.cfg\.locked/.test(DLJS), '歌词窗接收锁定状态');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);

    // 1. 开关存在且初始为关闭
    ck.ok(await cdp.evaluate(`!!document.querySelector('#setLockDesktopLyric')`), '设置页有锁定开关');
    ck.ok(await cdp.evaluate(`document.querySelector('#setLockDesktopLyric').getAttribute('aria-checked')`) === 'false', '初始未锁定');

    // 2. 打开锁定
    await cdp.evaluate(`document.querySelector('#setLockDesktopLyric').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#setLockDesktopLyric').getAttribute('aria-checked')`) === 'true', '开关切到锁定态');
    ck.ok(await cdp.evaluate(`desktopLyricLocked()`) === true, '锁定状态已生效');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_dl_config')||'{}').locked`) === true, '锁定持久化到 mf_dl_config');

    // 3. 解除锁定
    await cdp.evaluate(`document.querySelector('#setLockDesktopLyric').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`desktopLyricLocked()`) === false, '可解除锁定');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_dl_config')||'{}').locked`) === false, '解除后持久化同步');

    // 4. 刷新后状态恢复
    await cdp.evaluate(`setDesktopLyricLocked(true)`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`desktopLyricLocked()`) === true, '刷新后锁定状态恢复');
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('#setLockDesktopLyric').getAttribute('aria-checked')`) === 'true', '刷新后开关状态显示正确');

    // 5. 坏配置自愈（locked 非布尔）
    await cdp.evaluate(`(() => { localStorage.setItem('mf_dl_config', JSON.stringify({locked:'yes'})); })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`desktopLyricLocked()`) === false, '非布尔 locked 视为未锁定');

    // 6. 坏配置类型（数组）不崩
    await cdp.evaluate(`(() => { localStorage.setItem('mf_dl_config', JSON.stringify([1,2,3])); })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`desktopLyricLocked()`) === false, '数组配置安全回落');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
