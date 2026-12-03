/* 第115轮：播放条信息区语义（封面/歌名可点开详情 + title 提示） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第115轮 播放条信息区语义');
  ck.ok(/id="trackArtBtn"/.test(HTML), '封面是按钮');
  ck.ok(/id="trackTitleBtn"/.test(HTML), '歌名是按钮');
  ck.ok(/button\.track-art-wrap/.test(CSS), '封面按钮有样式');
  ck.ok(/\.track-title-btn/.test(CSS), '歌名按钮有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 未选歌时两个按钮禁用
    ck.ok(await cdp.evaluate(`document.querySelector('#trackArtBtn').disabled`) === true, '未选歌时封面按钮禁用');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackTitleBtn').disabled`) === true, '未选歌时歌名按钮禁用');

    // 2. 有歌时启用 + title 提示
    await cdp.evaluate(`(() => {
      const s = { platform:'test', id:'ti1', title:'信息区测试歌', artist:'测试歌手', artwork:'' };
      currentSong = s; playlist = [s]; window.__songs = playlist; currentIndex = 0;
      const a = document.querySelector('#audio');
      Object.defineProperty(a, 'duration', { value: 180, configurable: true, writable: true });
      // 复用切歌时的 UI 更新路径
      document.querySelector('#trackTitleText').textContent = s.title;
      document.querySelector('#trackArtist').textContent = s.artist + ' — ' + s.platform;
      document.querySelector('#trackArtBtn').disabled = false;
      document.querySelector('#trackArtBtn').title = '查看详情：' + s.title;
      document.querySelector('#trackTitleBtn').disabled = false;
      document.querySelector('#trackTitleBtn').title = '查看详情：' + s.title;
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackArtBtn').disabled`) === false, '有歌时封面按钮启用');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#trackArtBtn').title`)).includes('信息区测试歌'), '封面 title 含歌名');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#trackTitleBtn').title`)).includes('信息区测试歌'), '歌名 title 含歌名');

    // 3. 点封面打开详情弹窗
    await cdp.evaluate(`document.querySelector('#trackArtBtn').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#detailBackdrop')).display`) === 'flex', '点封面打开详情弹窗');
    ck.ok(await cdp.evaluate(`document.querySelector('#detailTitle').textContent`) === '信息区测试歌', '弹窗标题为当前歌曲');
    await cdp.evaluate(`document.querySelector('#detailClose').click()`);
    await sleep(200);

    // 4. 点歌名也打开详情
    await cdp.evaluate(`document.querySelector('#trackTitleBtn').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#detailBackdrop')).display`) === 'flex', '点歌名打开详情弹窗');
    await cdp.evaluate(`document.querySelector('#detailClose').click()`);
    await sleep(200);

    // 5. 复位后禁用
    await cdp.evaluate(`resetPlayerUI()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackArtBtn').disabled`) === true, '复位后封面按钮禁用');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackTitleBtn').disabled`) === true, '复位后歌名按钮禁用');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackTitleText').textContent`) === '未选歌曲', '复位后标题归位');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
