/* 第103轮：歌词跟随开关显式化 + 回到当前歌词按钮 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第103轮 歌词跟随与定位');
  ck.ok(/id="lyricFollowBtn"/.test(HTML), '跟随开关按钮存在');
  ck.ok(/function syncLyricFollowBtn\(/.test(APP), '跟随状态同步函数存在');
  ck.ok(/\.lyric-tool\.off/.test(CSS), '暂停态有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 初始跟随态
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricFollowBtn').getAttribute('aria-pressed')`) === 'true', '初始为跟随态');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricFollowBtn').classList.contains('off')`) === false, '跟随态没有 off 标记');

    // 2. 注入歌词并打开面板
    await cdp.evaluate(`(() => {
      const text = '[00:00.00]第一行\\n[00:05.00]第二行\\n[00:10.00]第三行\\n[00:15.00]第四行\\n[00:20.00]第五行';
      parseLyric(text);
      openLyric();
    })()`);
    await sleep(350);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#lyricContent .lyric-line').length`) === 5, '歌词渲染 5 行');

    // 3. 手动滚动 → 暂停跟随 + 出现「回到当前歌词」
    await cdp.evaluate(`(() => {
      document.querySelector('#lyricContent').dispatchEvent(new WheelEvent('wheel',{bubbles:true}));
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`lyricFollow`) === false, '手动滚动暂停跟随');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricFollowBtn').getAttribute('aria-pressed')`) === 'false', '按钮状态变为暂停');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricFollowBtn').classList.contains('off')`) === true, '暂停态有 off 标记');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLocate')).display`) !== 'none', '「回到当前歌词」按钮出现');

    // 4. 点「回到当前歌词」恢复跟随
    await cdp.evaluate(`document.querySelector('#lyricLocate').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`lyricFollow`) === true, '点定位按钮恢复跟随');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLocate')).display`) === 'none', '定位按钮隐藏');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricFollowBtn').getAttribute('aria-pressed')`) === 'true', '按钮恢复跟随态');

    // 5. 跟随开关按钮可手动切换
    await cdp.evaluate(`document.querySelector('#lyricFollowBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`lyricFollow`) === false, '点开关暂停跟随');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricLocate')).display`) !== 'none', '暂停时定位按钮出现');
    await cdp.evaluate(`document.querySelector('#lyricFollowBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`lyricFollow`) === true, '再点开关恢复跟随');

    // 6. 换歌后自动恢复跟随
    await cdp.evaluate(`pauseLyricFollow()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`lyricFollow`) === false, '先暂停跟随');
    await cdp.evaluate(`parseLyric('[00:00.00]新歌第一行\\n[00:05.00]新歌第二行')`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`lyricFollow`) === true, '换歌后恢复跟随');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricFollowBtn').getAttribute('aria-pressed')`) === 'true', '换歌后按钮状态同步');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
