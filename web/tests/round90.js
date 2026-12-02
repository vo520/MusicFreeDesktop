/* 第90轮：收藏与最近播放页头对齐桌面端 MusicSheetlikeView */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第90轮 收藏页头');
  ck.ok(/id="clearFavsBtn"/.test(APP), '收藏页有清空入口');
  ck.ok(/id="clearRecentBtn2"/.test(APP), '最近播放页有清空入口');
  ck.ok(/title: "我的收藏"/.test(APP) && /title: "最近播放"/.test(APP), '两页都有头部标题');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'favorites'}));
      localStorage.setItem('mf_favorites', JSON.stringify([
        {platform:'test',id:'f1',title:'收藏一',artist:'甲',artwork:''},
        {platform:'test',id:'f2',title:'收藏二',artist:'乙',artwork:''}
      ]));
      localStorage.setItem('mf_recent_plays', JSON.stringify([
        {platform:'test',id:'r1',title:'最近一',artist:'丙',artwork:'',at:Date.now()-60000}
      ]));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await waitFor(cdp, `!!document.querySelector('#content .media-header')`, 8000);

    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title').textContent`) === '我的收藏', '收藏页显示页头标题');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .media-header-stats').textContent`)).includes('收藏 2'), '收藏页显示收藏数');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#clearFavsBtn')`), '收藏页有清空按钮');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 2, '收藏页仍列出歌曲');

    // 清空收藏需要确认弹窗
    await cdp.evaluate(`document.querySelector('#clearFavsBtn').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#modal')?.style.display`) === 'flex', '清空收藏弹出确认框');
    ck.ok(await cdp.evaluate(`document.querySelector('#modalActions .primary') !== null`), '确认框有主按钮');
    await cdp.evaluate(`document.querySelector('#modalActions .primary').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_favorites')||'[]').length`) === 0, '确认后收藏被清空');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-state')`), '清空后显示空态');

    // 最近播放页
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="recent"]').click()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title')?.textContent`) === '最近播放', '最近播放页显示页头标题');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .media-header-stats')?.textContent`)).includes('记录 1'), '最近播放页显示记录数');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#clearRecentBtn2')`), '最近播放页有清空按钮');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
