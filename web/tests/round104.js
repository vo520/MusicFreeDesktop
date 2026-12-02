/* 第105轮：歌词字号档位对齐桌面端（8–32 + 数字输入） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

(async () => {
  const ck = new Checks('第105轮 歌词字号档位');
  ck.ok(/const LYRIC_FONT_MIN = 8;/.test(APP), '最小字号 8（对齐桌面端）');
  ck.ok(/const LYRIC_FONT_MAX = 32;/.test(APP), '最大字号 32（对齐桌面端）');
  ck.ok(/function setLyricFontSize\(/.test(APP), '直接设定字号的函数存在');
  ck.ok(/id="lyricSizeInput"/.test(HTML), '歌词面板有数字输入');
  ck.ok(/id="setLyricSizeInput"/.test(APP), '设置页有数字输入');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 面板输入框初值 = 当前字号
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricSizeInput').value`) === '14', '面板输入框初值 14');

    // 2. 直接输入数字生效
    await cdp.evaluate(`(() => { const i=document.querySelector('#lyricSizeInput'); i.value='24';
      i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === 24, '数字输入生效并持久化');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-font')`) === '24px', '面板变量同步');

    // 3. 越界值夹紧
    await cdp.evaluate(`(() => { const i=document.querySelector('#lyricSizeInput'); i.value='999';
      i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === 32, '超过上限夹到 32');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricSizeInput').value`) === '32', '输入框回填夹紧值');

    await cdp.evaluate(`(() => { const i=document.querySelector('#lyricSizeInput'); i.value='1';
      i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === 8, '低于下限夹到 8');

    // 4. 非法值不污染字号
    await cdp.evaluate(`(() => { const i=document.querySelector('#lyricSizeInput'); i.value='';
      i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === 8, '空值不改变字号');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricSizeInput').value`) === '8', '输入框回填当前值');

    // 5. A− / A+ 按钮仍可用
    const before = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`);
    await cdp.evaluate(`document.querySelector('#lyricBigger').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === before + 1, 'A+ 字号加 1');
    await cdp.evaluate(`document.querySelector('#lyricSmaller').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === before, 'A− 字号减 1');

    // 6. 设置页数字输入同步
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('#setLyricSizeInput').value`) === String(before), '设置页输入框同步当前字号');
    await cdp.evaluate(`(() => { const i=document.querySelector('#setLyricSizeInput'); i.value='18';
      i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === 18, '设置页输入生效');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricSizeInput').value`) === '18', '面板输入框同步');

    // 7. 设置页 A− 按钮方向正确（曾写成 +1）
    await cdp.evaluate(`document.querySelector('#setLyricSmaller').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`) === 17, '设置页 A− 字号减 1');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
