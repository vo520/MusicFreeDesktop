/* 第147轮：歌词字号/配色的即时生效与跨窗口同步 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第147轮 歌词配置同步');
  ck.ok(/function applyLyricFont/.test(APP), '存在 applyLyricFont');
  ck.ok(/syncLyricWindowStyle/.test(APP), '字号改动会推给桌面歌词窗');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await sleep(200);
    await cdp.evaluate(`openLyric()`);
    await sleep(200);

    // 面板打开时改字号：CSS 变量 + 输入框回填 + 持久化
    await cdp.evaluate(`(() => { lyricFontSize = 24; applyLyricFont(); })()`);
    await sleep(200);
    const sized = await cdp.evaluate(`JSON.stringify({
      fontVar: document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-font'),
      panelInput: document.querySelector('#lyricSizeInput') ? document.querySelector('#lyricSizeInput').value : null,
      saved: localStorage.getItem('mf_lyric_font'),
    })`);
    const sz = JSON.parse(sized);
    ck.ok(sz.fontVar === '24px', '面板字号变量更新', sized);
    ck.ok(sz.panelInput === '24', '面板内输入框回填', sized);
    ck.ok(sz.saved && sz.saved.includes('24'), '字号已持久化', sized);

    // 设置页的输入框也要同步（两个入口，一个值）
    await cdp.evaluate(`switchView('settings')`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('#setLyricSizeInput').value`) === '24', '设置页输入框同步当前字号');

    // 改字号后回设置页仍一致
    await cdp.evaluate(`(() => { lyricFontSize = 16; applyLyricFont(); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#setLyricSizeInput').value`) === '16', '改字号后设置页同步');

    // 颜色：非法值被拒绝，合法值生效
    const colors = await cdp.evaluate(`(() => {
      const before = lyricColor;
      setLyricColor('color', 'not-a-color');
      const afterBad = lyricColor;
      setLyricColor('color', '#ff8800');
      return JSON.stringify({ before, afterBad, afterGood: lyricColor,
        cssVar: document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-color'),
        saved: localStorage.getItem('mf_lyric_color') });
    })()`);
    const c = JSON.parse(colors);
    ck.ok(c.afterBad === c.before, '非法颜色被拒绝', colors);
    ck.ok(c.afterGood === '#ff8800', '合法颜色生效', colors);
    ck.ok(c.cssVar === '#ff8800', '面板 CSS 变量更新', colors);
    ck.ok(c.saved && c.saved.includes('ff8800'), '颜色已持久化', colors);

    // 描边色 transparent 也能存
    await cdp.evaluate(`setLyricColor('stroke', 'transparent')`);
    await sleep(150);
    const stroke = await cdp.evaluate(`JSON.stringify({
      v: lyricStroke, saved: localStorage.getItem('mf_lyric_stroke'),
      css: document.querySelector('#lyricPanel').style.getPropertyValue('--lyric-stroke') })`);
    const st = JSON.parse(stroke);
    ck.ok(st.v === 'transparent' || st.v === '#000000', '描边色取值合法', stroke);
    ck.ok(!!st.saved, '描边色已持久化', stroke);

    // 配置消息推给桌面歌词窗（含锁定态）
    const pushed = await cdp.evaluate(`(() => {
      const out = [];
      const orig = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(m) { out.push(m); };
      setDesktopLyricLocked(true);
      BroadcastChannel.prototype.postMessage = orig;
      return JSON.stringify(out.filter(m => m && m.type === 'config').map(m => m.cfg));
    })()`);
    const p = JSON.parse(pushed);
    ck.ok(p.length >= 1, '锁定状态通过 config 消息推送', pushed);
    ck.ok(p[0] && p[0].locked === true, 'config 消息带 locked 状态', pushed);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
