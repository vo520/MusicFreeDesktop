/* 第81轮：音量静音与气泡交互对齐桌面端 VolumeBtn */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第81轮 音量交互');
  ck.ok(/function toggleMute\(/.test(APP), '存在静音切换函数');
  ck.ok(/volumeBeforeMute/.test(APP), '记住静音前的音量用于恢复');
  ck.ok(/id="volumeBubble"/.test(HTML), '音量气泡节点存在');
  ck.ok(/<button class="volume-icon" id="volumeIcon"/.test(HTML), '音量图标是可点击按钮');
  ck.ok(/\.volume-bubble/.test(CSS), '音量气泡有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    // 桌面视口：headless 默认 800x600 会命中移动端媒体查询（音量气泡在窄屏是隐藏的）
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_remember_volume','true');
      localStorage.setItem('mf_volume', JSON.stringify(0.6));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    ck.ok(await cdp.evaluate(`document.querySelector('#audio').volume`) === 0.6, '刷新后恢复上次音量');
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeIcon').textContent`) === '🔊', '音量图标随音量显示');

    // 1. 点击图标静音
    await cdp.evaluate(`document.querySelector('#volumeIcon').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').volume`) === 0, '点击图标静音');
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeIcon').textContent`) === '🔇', '静音后图标变化');
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeIcon').getAttribute('aria-label')`) === '取消静音', '静音后 aria-label 变为取消静音');

    // 2. 再点一次恢复静音前的音量（不是固定 100%）
    await cdp.evaluate(`document.querySelector('#volumeIcon').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').volume`) === 0.6, '再次点击恢复静音前音量');
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeIcon').getAttribute('aria-label')`) === '静音', '恢复后 aria-label 变回静音');

    // 3. 悬停显示音量气泡并显示百分比
    const rect = JSON.parse(await cdp.evaluate(`JSON.stringify((()=>{const r=document.querySelector('#volumeIcon').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})())`));
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
    await sleep(200);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#volumeBubble')).display`) !== 'none', '悬停显示音量气泡');
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeValue').textContent`) === '60%', '气泡内显示当前音量百分比');

    // 4. 移开鼠标隐藏气泡
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#volumeBubble').style.display`) === 'none', '移开鼠标隐藏气泡');

    // 5. 拖动滑块后，静音恢复值同步更新
    await cdp.evaluate(`(() => { const v=document.querySelector('#volume'); v.value='0.3'; v.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(150);
    await cdp.evaluate(`document.querySelector('#volumeIcon').click()`);
    await sleep(120);
    await cdp.evaluate(`document.querySelector('#volumeIcon').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#audio').volume`) === 0.3, '拖动滑块后静音恢复值同步更新');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
