/* 第82轮：倍速气泡与快捷切换对齐桌面端 SpeedBtn */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第82轮 倍速交互');
  ck.ok(/const COMMON_SPEEDS = \[1, 1\.25, 1\.5, 2\]/.test(APP), '常用倍速档齐全');
  ck.ok(/function cycleSpeed\(/.test(APP), '存在倍速档切换函数');
  ck.ok(/function renderSpeedPresets\(/.test(APP), '快捷档按钮渲染存在');
  ck.ok(/id="speedWrap"/.test(HTML) && /id="speedPresets"/.test(HTML), '倍速容器与快捷档节点存在');
  ck.ok(/\.speed-preset/.test(CSS), '快捷档有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`localStorage.setItem('mf_playback_rate', JSON.stringify(1))`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    ck.ok(await cdp.evaluate(`document.querySelector('#speedBtn').textContent`) === '1.00x', '倍速按钮显示当前倍速');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#speedPresets .speed-preset').length`) === 4, '四个常用倍速档');
    ck.ok(await cdp.evaluate(`document.querySelector('#speedPresets .speed-preset.active')?.textContent`) === '1x', '当前档位高亮');

    // 1. 点击按钮切换到下一档
    await cdp.evaluate(`document.querySelector('#speedBtn').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').playbackRate`) === 1.25, '点击切换到 1.25x');
    ck.ok(await cdp.evaluate(`document.querySelector('#speedBtn').textContent`) === '1.25x', '按钮文案同步');
    ck.ok(await cdp.evaluate(`document.querySelector('#speedPresets .speed-preset.active')?.textContent`) === '1.25x', '快捷档高亮跟随');

    // 2. 再点继续切换
    await cdp.evaluate(`document.querySelector('#speedBtn').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').playbackRate`) === 1.5, '继续切换到 1.5x');

    // 3. 快捷档直接点击
    await cdp.evaluate(`document.querySelector('#speedPresets .speed-preset[data-speed="2"]').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').playbackRate`) === 2, '点击快捷档设为 2x');

    // 4. 滑块仍可精调
    await cdp.evaluate(`(() => { const r=document.querySelector('#speedRange'); r.value='0.75'; r.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').playbackRate`) === 0.75, '滑块精调生效');
    ck.ok(await cdp.evaluate(`document.querySelector('#speedBtn').classList.contains('on')`), '非 1x 时按钮高亮');

    // 5. 悬停显示气泡
    const rect = JSON.parse(await cdp.evaluate(`JSON.stringify((()=>{const r=document.querySelector('#speedBtn').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})())`));
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#speedBubble').style.display`) === 'flex', '悬停显示倍速气泡');
    ck.ok(await cdp.evaluate(`document.querySelector('#speedValue').textContent`) === '0.75x', '气泡内显示当前倍速');

    // 6. 重置回常速
    await cdp.evaluate(`document.querySelector('#speedReset').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').playbackRate`) === 1, '重置回 1x');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
