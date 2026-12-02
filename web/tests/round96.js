/* 第96轮：收藏图标语义对齐桌面端 MusicFavorite */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第96轮 收藏图标');
  ck.ok(/\.row-fav\.faved, \.fav-btn\.faved \{ color: #d92d20/.test(CSS), '已收藏是红色（对齐桌面端）');
  ck.ok(/row-fav.*aria-pressed/.test(APP), '行内收藏有 aria-pressed');
  ck.ok(/e\.target\.closest && e\.target\.closest\("\.row-fav"\)/.test(APP), '双击时排除收藏键');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_favorites', JSON.stringify([]));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    await cdp.evaluate(`(() => {
      window.__songs = ['A','B'].map(t=>({title:t,artist:'x',platform:'test',id:t}));
      document.querySelector('#content').innerHTML = '<div class="song-list">' +
        window.__songs.map((s,i)=>songRow(s,i)).join('') + '</div>';
      bindSongRows();
    })()`);

    // 1. 未收藏：空心 ♡、aria-pressed=false、灰色
    const un = await cdp.evaluate(`JSON.stringify({
      text: document.querySelector('#content .row-fav').textContent,
      pressed: document.querySelector('#content .row-fav').getAttribute('aria-pressed'),
      color: getComputedStyle(document.querySelector('#content .row-fav')).color
    })`);
    const u = JSON.parse(un);
    ck.ok(u.text === '♡', '未收藏是空心心形', un);
    ck.ok(u.pressed === 'false', '未收藏 aria-pressed=false', un);

    // 2. 点收藏 → 实心、aria-pressed=true、红色
    await cdp.evaluate(`document.querySelector('#content .row-fav').click()`);
    await sleep(250);
    const fav = await cdp.evaluate(`JSON.stringify({
      text: document.querySelector('#content .row-fav').textContent,
      pressed: document.querySelector('#content .row-fav').getAttribute('aria-pressed'),
      color: getComputedStyle(document.querySelector('#content .row-fav')).color,
      label: document.querySelector('#content .row-fav').getAttribute('aria-label')
    })`);
    const f = JSON.parse(fav);
    ck.ok(f.text === '♥', '已收藏是实心心形', fav);
    ck.ok(f.pressed === 'true', '已收藏 aria-pressed=true', fav);
    ck.ok(/rgb\(217, 45, 32\)/.test(f.color), '已收藏是红色', fav);
    ck.ok(String(f.label).includes('取消收藏'), 'aria-label 变为取消收藏', fav);

    // 3. 持久化
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_favorites')||'[]').length`) === 1, '收藏已持久化');

    // 4. 双击收藏键不触发播放
    await cdp.evaluate(`(() => {
      window.__plays = 0;
      window.playIndex = function() { window.__plays++; };
      document.querySelector('#content .row-fav').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`window.__plays`) === 0, '双击收藏键不触发播放');

    // 5. 取消收藏恢复空心
    await cdp.evaluate(`document.querySelector('#content .row-fav').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .row-fav').textContent`) === '♡', '取消收藏后恢复空心');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .row-fav').getAttribute('aria-pressed')`) === 'false', '取消后 aria-pressed=false');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
