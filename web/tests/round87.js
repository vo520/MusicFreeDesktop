/* 第87轮：歌词面板空态提示对齐桌面端 MusicDetail/Lyric */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第87轮 歌词空态');
  ck.ok(/function showLyricEmpty\(/.test(APP), '空态渲染函数存在');
  ck.ok(/function lyricEmptyState\(/.test(APP), '空态文案按原因区分');
  ck.ok(/id="lyricSearchBtn"/.test(APP), '空态带「搜索歌词」入口');
  ck.ok(/nosong:|failed:|empty:/.test(APP), '区分未选歌/请求失败/无歌词');
  ck.ok(/\.lyric-empty-action/.test(CSS), '空态按钮有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 未选歌：给引导而不是干瘪一行
    await cdp.evaluate(`(() => { currentSong = null; showLyricEmpty('nosong'); })()`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#lyricContent .lyric-empty')`), '未选歌显示空态');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#lyricContent .lyric-empty-title').textContent`)).includes('先选一首歌'), '未选歌文案有引导');
    ck.ok(await cdp.evaluate(`!document.querySelector('#lyricSearchBtn')`), '未选歌时不显示搜索入口');

    // 2. 有歌但无歌词：给出「搜索歌词」入口（对齐桌面端）
    await cdp.evaluate(`(() => {
      currentSong = { title:'测试歌', artist:'测试员', platform:'test', id:'1' };
      showLyricEmpty('empty');
    })()`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#lyricSearchBtn')`), '无歌词时显示「搜索歌词」按钮');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#lyricContent .lyric-empty-title').textContent`)).includes('没有提供'), '无歌词文案说明原因');

    // 3. 请求失败
    await cdp.evaluate(`showLyricEmpty('failed')`);
    await sleep(120);
    ck.ok(String(await cdp.evaluate(`document.querySelector('#lyricContent .lyric-empty-title').textContent`)).includes('请求失败'), '失败文案说明原因');

    // 4. 点「搜索歌词」打开关联歌词弹窗
    await cdp.evaluate(`(() => { currentSong = { title:'测试歌', artist:'测试员', platform:'test', id:'1' }; showLyricEmpty('empty'); })()`);
    await sleep(120);
    await cdp.evaluate(`document.querySelector('#lyricSearchBtn').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricLinkBackdrop').style.display`) === 'flex', '点击后打开歌词搜索弹窗');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#lyricLinkSub').textContent`)).includes('测试歌'), '弹窗标题指向当前歌曲');

    // 5. 真实解析空歌词也走空态
    await cdp.evaluate(`(() => { closeLyricLink(); parseLyric(''); })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#lyricContent .lyric-empty')`), '空歌词文本走空态');

    // 6. 有歌词时正常渲染行
    await cdp.evaluate(`parseLyric('[00:01.00]第一行\\n[00:05.00]第二行')`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#lyricContent .lyric-line').length`) === 2, '正常歌词渲染行');
    ck.ok(await cdp.evaluate(`!document.querySelector('#lyricContent .lyric-empty')`), '有歌词时不显示空态');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
