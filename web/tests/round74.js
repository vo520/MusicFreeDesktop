/* 第74轮：点击歌曲列表行为对齐桌面端 clickMusicList */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第74轮 列表点击行为');
  ck.ok(/mf_click_mode/.test(APP), '设置键存在');
  ck.ok(/CLICK_MODES/.test(APP), '行为取值有白名单');
  ck.ok(/BACKUP_KEYS[\s\S]*?"mf_click_mode"/.test(APP), '设置进入备份白名单');
  ck.ok(/function playSongFromRow\(/.test(APP), '播放入口抽成共用函数');
  ck.ok(/addToQueue\(song, true\)/.test(APP), 'normal 模式静默追加');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.evaluate(`localStorage.setItem('mf_click_mode', JSON.stringify('replace'))`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    const setupRows = () => cdp.evaluate(`(() => {
      // 替换播放函数，避免真去解析音源；只验证队列与点击行为
      window.__lastPlayIndex = -1;
      window.playIndex = function(i) { window.__lastPlayIndex = i; };
      const songs = ['A','B','C','D','E'].map(t => ({title:t,artist:'测试'+t,platform:'test',id:t,duration:100}));
      window.__songs = songs;
      document.querySelector('#content').innerHTML = '<div class="song-list">' + songs.map((s,i)=>songRow(s,i)).join('') + '</div>';
      bindSongRows();
    })()`);

    // 1. replace（Web 原有默认）：点击把整个列表设为队列
    await cdp.evaluate(`setCurrentList(['X','Y'].map(t=>({title:t,artist:'旧',platform:'test',id:t})))`);
    await setupRows();
    await cdp.evaluate(`document.querySelectorAll('#content .song-row')[2].click()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`playlist.map(s=>s.title).join(',')`) === 'A,B,C,D,E', 'replace 模式用整个列表替换队列');
    ck.ok(await cdp.evaluate(`window.__lastPlayIndex`) === 2, 'replace 模式播放被点击行');

    // 2. 设置 UI 切到 normal，并持久化
    await cdp.evaluate(`(() => {
      renderSettings();
      const cm = document.querySelector('#setClickMode');
      cm.value = 'normal'; cm.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_click_mode'))`) === 'normal', 'normal 设置已持久化');
    ck.ok(await cdp.evaluate(`document.querySelector('#setClickMode').value`) === 'normal', '设置控件回显 normal');

    // 3. normal：保留已有队列，仅追加被点击的歌并播放它
    await cdp.evaluate(`(() => {
      playlist = ['X','Y'].map(t=>({title:t,artist:'旧',platform:'test',id:t}));
    })()`);
    await setupRows();
    await cdp.evaluate(`document.querySelectorAll('#content .song-row')[3].click()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`playlist.map(s=>s.title).join(',')`) === 'X,Y,D', 'normal 模式只追加被点击的一首');
    ck.ok(await cdp.evaluate(`window.__lastPlayIndex`) === 2, 'normal 模式播放新追加的那首');

    // 4. 刷新后保持 normal
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`clickMusicList`) === 'normal', '刷新后行为设置保持');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
