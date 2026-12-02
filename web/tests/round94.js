/* 第94轮：放歌方式（单击/双击）对齐桌面端 MusicList */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第94轮 放歌方式');
  ck.ok(/const PLAY_TRIGGER_MODES = \["single", "double"\]/.test(APP), '放歌方式有白名单');
  ck.ok(/function playSongFromRow\(/.test(APP), '播放逻辑抽成共用函数');
  ck.ok(/addEventListener\("dblclick"/.test(APP), '双击事件已绑定');
  ck.ok(/id="setPlayTrigger"/.test(APP), '设置项存在');
  ck.ok(/mf_play_trigger/.test(APP), '偏好持久化');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.setItem('mf_play_trigger', JSON.stringify('single'));
      localStorage.setItem('mf_click_mode', JSON.stringify('replace'));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 打桩：只验证播放入口，不真的解析音源
    await cdp.evaluate(`(() => {
      window.__plays = [];
      window.playIndex = function(i, opt) { window.__plays.push({ i, opt }); };
      window.__songs = ['A','B','C'].map(t=>({title:t,artist:'x',platform:'test',id:t}));
      document.querySelector('#content').innerHTML = '<div class="song-list">' +
        window.__songs.map((s,i)=>songRow(s,i)).join('') + '</div>';
      bindSongRows();
    })()`);

    // 1. 单击模式：单击即播
    ck.ok(await cdp.evaluate(`playTriggerMode`) === 'single', '默认单击播放');
    await cdp.evaluate(`document.querySelectorAll('#content .song-row')[1].click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__plays.length`) === 1, '单击触发播放');
    ck.ok(await cdp.evaluate(`window.__plays[0].i`) === 1, '播放的是被点的那一行');

    // 2. 切到双击模式
    await cdp.evaluate(`(() => {
      renderSettings();
      const pt = document.querySelector('#setPlayTrigger');
      pt.value = 'double'; pt.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_play_trigger'))`) === 'double', '设置已持久化');

    await cdp.evaluate(`(() => {
      window.__plays = [];
      window.__songs = ['A','B','C'].map(t=>({title:t,artist:'x',platform:'test',id:t}));
      document.querySelector('#content').innerHTML = '<div class="song-list">' +
        window.__songs.map((s,i)=>songRow(s,i)).join('') + '</div>';
      bindSongRows();
    })()`);

    // 3. 双击模式：单击只选中，不播放
    await cdp.evaluate(`document.querySelectorAll('#content .song-row')[1].click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__plays.length`) === 0, '双击模式下单击不播放');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row')[1].classList.contains('selected')`), '单击只标记选中');

    // 4. 双击播放
    await cdp.evaluate(`document.querySelectorAll('#content .song-row')[2].dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__plays.length`) === 1, '双击触发播放');
    ck.ok(await cdp.evaluate(`window.__plays[0].i`) === 2, '播放的是被双击的那一行');

    // 5. 刷新后保持
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`playTriggerMode`) === 'double', '刷新后放歌方式保持');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
