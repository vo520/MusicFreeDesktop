/* 第88轮：播放按钮状态机对齐桌面端 PlayerState */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第88轮 播放状态机');
  ck.ok(/let playerState = "none"/.test(APP), '播放器状态变量存在');
  ck.ok(/audio\.onwaiting/.test(APP) && /audio\.onplaying/.test(APP), '缓冲事件已监听');
  ck.ok(/playerState === "error"/.test(APP), '失败态可识别');
  ck.ok(/data-state/.test(APP), '状态同步到 DOM 属性');
  ck.ok(/\[data-state="buffering"\]/.test(CSS), '缓冲态有独立样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 初始：无音频
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`) === 'none', '初始状态为 none');
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`) === '播放', '初始 aria-label 为播放');

    // 2. 解析中
    await cdp.evaluate(`setPlayLoading(true)`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`) === 'loading', '解析中状态');
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`) === '正在解析音源', '解析中 aria-label');
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').classList.contains('loading')`), '解析中有 loading 类');

    // 3. 播放中
    await cdp.evaluate(`(() => {
      setPlayLoading(false);
      // 覆盖 paused 只读属性：headless 里没有真实音频，audio.paused 恒为 true
      Object.defineProperty(audio, 'paused', { configurable: true, get: () => false });
      playerState = 'playing'; syncPlayBtn();
    })()`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').textContent`) === '⏸', '播放中图标为暂停');
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`) === '暂停', '播放中 aria-label');
    ck.ok(await cdp.evaluate(`!document.querySelector('#playBtn').classList.contains('loading')`), '播放中移除 loading 类');

    // 4. 缓冲中
    await cdp.evaluate(`audio.dispatchEvent(new Event('waiting'))`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`) === 'buffering', 'waiting 事件切到缓冲态');
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`) === '缓冲中', '缓冲态 aria-label');

    // 5. 缓冲结束回到播放
    await cdp.evaluate(`audio.dispatchEvent(new Event('playing'))`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`) === 'playing', 'playing 事件回到播放态');

    // 6. 失败态
    await cdp.evaluate(`showPlayError('模拟失败')`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`) === 'error', '失败态');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('aria-label')`)).includes('重试'), '失败态 aria-label 提示重试');

    // 7. 失败态点击 = 重试当前歌（打桩 api，避免真实 404 噪音）
    await cdp.evaluate(`(() => {
      currentIndex = 0;
      // 有歌可播时播放键才是可点的（resetPlayerUI 在无歌时会 disable，
      // 对 disabled 按钮 click() 是空操作，测出来会一直停在失败态）。
      currentSong = {title:'测试',artist:'甲',platform:'test',id:'1'};
      playlist = [currentSong];
      document.querySelector('#playBtn').disabled = false;
      window.__urlCalls = 0;
      window.api = async function(url) {
        if (String(url).includes('/api/url')) { window.__urlCalls++; await new Promise(r=>setTimeout(r,600)); return { error: '仍未取到' }; }
        return {};
      };
      // 用合法的极小 WAV data URI 当占位：
      // 之前写 https://example.test/a.mp3，域名解析必然失败 → audio 先抛 error，
      // 状态机被拉回 error 态，测的就不是「点击重试」而是「音频加载失败」了。
      audio.setAttribute('src', 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=');
      document.querySelector('#playBtn').click();
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#playBtn').getAttribute('data-state')`) === 'loading', '失败态点击切回解析中状态');
    ck.ok(await cdp.evaluate(`playRetryDone`) === false, '失败态重试会重新解析（重试标志复位）');
    ck.ok(await cdp.evaluate(`window.__urlCalls`) === 1, '失败态点击触发重新解析请求');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
