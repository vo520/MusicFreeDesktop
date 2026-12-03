/* 第114轮：进度条拖拽预览气泡 + 拖拽暂停歌词跟随 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第114轮 进度条拖拽预览');
  ck.ok(/id="progressTip"/.test(HTML), '进度条有气泡节点');
  ck.ok(/function showProgressTip\(/.test(APP), '气泡显示函数存在');
  ck.ok(/function hideProgressTip\(/.test(APP), '气泡隐藏函数存在');
  ck.ok(/\.progress-tip/.test(CSS), '气泡有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 造一个可 seek 的假音轨
    await cdp.evaluate(`(() => {
      const a = document.querySelector('#audio');
      Object.defineProperty(a, 'duration', { value: 200, configurable: true, writable: true });
      Object.defineProperty(a, 'currentTime', { value: 0, configurable: true, writable: true });
    })()`);
    await sleep(200);

    // 1. 默认气泡隐藏
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').hidden`) === true, '默认隐藏气泡');

    // 2. pointerdown → 显示气泡 + 时间
    const rect = await cdp.evaluate(`JSON.stringify(document.querySelector('#progressWrap').getBoundingClientRect())`);
    const r = JSON.parse(rect);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + 1), button: 'left', buttons: 1, clickCount: 1 });
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').hidden`) === false, '按下显示气泡');
    const tipText = await cdp.evaluate(`document.querySelector('#progressTip').textContent`);
    ck.ok(/^1:4[01]$/.test(String(tipText)), '气泡显示目标时间（约 100 秒）', String(tipText));
    ck.ok(await cdp.evaluate(`document.querySelector('#progressWrap').classList.contains('seeking')`) === true, '进入 seeking 态');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#timeInfo').textContent`)).includes('1:4'), '时间显示同步预览');

    // 3. 拖拽时暂停歌词跟随
    ck.ok(await cdp.evaluate(`lyricFollow`) === false, '拖拽暂停歌词跟随');

    // 4. 拖到 3/4 处
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(r.left + r.width * 0.75), y: Math.round(r.top + 1), button: 'left', buttons: 1 });
    await sleep(200);
    const tip2 = await cdp.evaluate(`document.querySelector('#progressTip').textContent`);
    ck.ok(/^2:3[01]$/.test(String(tip2)), '气泡跟随拖拽更新', String(tip2));

    // 5. 松手 → 气泡隐藏 + 真正 seek
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(r.left + r.width * 0.75), y: Math.round(r.top + 1), button: 'left', buttons: 0, clickCount: 1 });
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').hidden`) === true, '松手隐藏气泡');
    ck.ok(await cdp.evaluate(`document.querySelector('#progressWrap').classList.contains('seeking')`) === false, '退出 seeking 态');
    const ct = await cdp.evaluate(`document.querySelector('#audio').currentTime`);
    ck.ok(ct > 140 && ct < 160, '松手后真正 seek 到目标位置', String(ct));

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
