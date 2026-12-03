/* 第100轮：歌词字体色与描边色设置对齐桌面端 Lyric 设置 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const DLJS = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');

(async () => {
  const ck = new Checks('第100轮 歌词配色设置');
  ck.ok(/mf_lyric_color/.test(APP), '文字色有独立存储键');
  ck.ok(/mf_lyric_stroke/.test(APP), '描边色有独立存储键');
  ck.ok(/function normHexColor/.test(APP), '颜色值做 hex 校验');
  ck.ok(/--lyric-color/.test(CSS), '歌词面板使用 --lyric-color 变量');
  ck.ok(/"mf_lyric_color", "mf_lyric_stroke"/.test(APP), '配色进入备份白名单');
  ck.ok(/msg\.type === "config"/.test(DLJS), '桌面歌词窗接收主窗配色推送');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 设置页有歌词样式组
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#setLyricColor')`), '设置页有文字颜色选择器');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#setLyricStroke')`), '设置页有描边颜色选择器');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#setLyricBigger') && !!document.querySelector('#setLyricSmaller')`), '设置页有字号 ± 控件');

    // 2. 改文字色 → 面板 CSS 变量 + localStorage
    await cdp.evaluate(`(() => { const c=document.querySelector('#setLyricColor'); c.value='#ff3366';
      c.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-color')`) === '#ff3366', '文字色写入面板变量');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_color'))`) === '#ff3366', '文字色持久化');

    // 3. 改描边色
    await cdp.evaluate(`(() => { const c=document.querySelector('#setLyricStroke'); c.value='#00ff00';
      c.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-stroke')`) === '#00ff00', '描边色写入面板变量');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_stroke'))`) === '#00ff00', '描边色持久化');

    // 4. 字号 ± 生效并显示当前值
    const before = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`);
    await cdp.evaluate(`document.querySelector('#setLyricBigger').click()`);
    await sleep(300);
    const after = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_font'))`);
    ck.ok(after === before + 1, '字号 +1 生效', `${before} → ${after}`);
    ck.ok(String(await cdp.evaluate(`document.querySelector('#setLyricSizeInput').value`)) === String(after), '字号输入框同步显示');

    // 5. 坏颜色值被拒绝（不污染存储）
    await cdp.evaluate(`(() => { setLyricColor('color','javascript:alert(1)'); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_lyric_color'))`) === '#ff3366', '非法颜色值被拒绝，存储不变');

    // 6. 刷新后配色恢复
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-color')`) === '#ff3366', '刷新后文字色恢复');
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-stroke')`) === '#00ff00', '刷新后描边色恢复');

    // 7. 坏持久化值自愈回落默认
    await cdp.evaluate(`localStorage.setItem('mf_lyric_color', JSON.stringify('red'))`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const healed = await cdp.evaluate(`document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-color')`);
    ck.ok(/^#[0-9a-f]{6}$/.test(healed), '坏颜色值自愈为合法 hex', healed);

    ck.ok(errs.length === 0, '无页面 JS 异常', errs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
