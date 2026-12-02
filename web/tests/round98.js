/* 第99轮：音量气泡竖向滑块对齐桌面端 VolumeBtn */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第99轮 音量气泡竖向滑块');
  ck.ok(/id="volumeBubbleRange"/.test(HTML), '气泡内有独立滑块节点');
  ck.ok(/function setVolume\(/.test(APP), '存在统一音量入口 setVolume');
  ck.ok(/writing-mode: vertical-lr/.test(CSS), '气泡滑块为竖向');
  ck.ok(/\.volume-bubble\s*\{[^}]*pointer-events: auto/s.test(CSS), '气泡可交互（不再是 none）');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_remember_volume','true');
      localStorage.setItem('mf_volume', JSON.stringify(0.6));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 悬停图标显示气泡
    await cdp.evaluate(`document.querySelector('#volumeIcon').dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}))`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#volumeBubble')).display`) === 'flex', '悬停显示音量气泡');

    // 2. 气泡滑块与主滑块初值一致
    ck.ok(Math.abs(await cdp.evaluate(`Number(document.querySelector('#volumeBubbleRange').value)`) - 0.6) < 0.02, '气泡滑块初值与音量一致');

    // 3. 拖气泡滑块能改音量，且主滑块同步
    await cdp.evaluate(`(() => { const r=document.querySelector('#volumeBubbleRange'); r.value='0.35';
      r.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(200);
    ck.ok(Math.abs(await cdp.evaluate(`document.querySelector('#audio').volume`) - 0.35) < 0.01, '气泡滑块调节音量生效');
    ck.ok(Math.abs(await cdp.evaluate(`Number(document.querySelector('#volume').value)`) - 0.35) < 0.01, '主滑块同步更新');
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeValue').textContent`) === '35%', '百分比标签同步', await cdp.evaluate(`document.querySelector('#volumeValue').textContent`));

    // 4. 气泡内滑块不应触发静音
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').volume`) > 0, '气泡内调音量不会静音');

    // 5. 气泡本体点击不冒泡到图标（不静音）
    await cdp.evaluate(`document.querySelector('#volumeBubble').click()`);
    await sleep(150);
    ck.ok(Math.abs(await cdp.evaluate(`document.querySelector('#audio').volume`) - 0.35) < 0.01, '点气泡本体不静音');

    // 6. 离开 wrap 关闭气泡
    await cdp.evaluate(`document.querySelector('#volumeWrap').dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}))`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#volumeBubble')).display`) === 'none', '移出后关闭气泡');

    // 7. 静音后气泡滑块同步为 0
    await cdp.evaluate(`document.querySelector('#volumeIcon').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').volume`) === 0, '点击图标静音');
    ck.ok(Math.abs(await cdp.evaluate(`Number(document.querySelector('#volumeBubbleRange').value)`)) < 0.01, '静音后气泡滑块归零');

    // 8. 设置页重置音量走统一入口
    await cdp.evaluate(`(() => { localStorage.removeItem('mf_volume'); })()`);
    const resetOk = await cdp.evaluate(`typeof setVolume === 'function'`);
    ck.ok(resetOk, 'setVolume 全局可用');

    ck.ok(errs.length === 0, '无页面 JS 异常', errs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
