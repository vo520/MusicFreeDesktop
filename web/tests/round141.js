/* 第145轮：播放条按钮的可用状态与无歌时的禁用 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第145轮 播放条按钮状态');
  const rp = APP.slice(APP.indexOf('function resetPlayerUI('), APP.indexOf('function resetPlayerUI(') + 1800);
  ck.ok(/prevBtn[\s\S]{0,200}disabled/.test(rp) && /nextBtn[\s\S]{0,200}disabled/.test(rp), '无歌时上一首/下一首被禁用');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await sleep(200);

    // 空队列时：播放/上一首/下一首都应不可用
    const empty = await cdp.evaluate(`JSON.stringify((() => {
      const ids = ['playBtn','prevBtn','nextBtn'];
      const r = {};
      for (const id of ids) { const b = document.getElementById(id); r[id] = { disabled: b.disabled, aria: b.getAttribute('aria-label'), title: b.title }; }
      return r;
    })())`);
    const e = JSON.parse(empty);
    ck.ok(e.playBtn.disabled === true, '空队列时播放键禁用', empty);
    ck.ok(e.prevBtn.disabled === true, '空队列时上一首禁用', empty);
    ck.ok(e.nextBtn.disabled === true, '空队列时下一首禁用', empty);

    // 有歌时：走真实播放路径（playIndex 会启用按钮）
    await cdp.evaluate(`(() => {
      playlist = [{title:'甲',id:'a',artist:'x',platform:'p'},{title:'乙',id:'b',artist:'x',platform:'p'}];
      window.__songs = playlist;
      playIndex(0);
    })()`);
    await sleep(300);
    const has = await cdp.evaluate(`JSON.stringify((() => {
      const ids = ['playBtn','prevBtn','nextBtn'];
      const r = {};
      for (const id of ids) { const b = document.getElementById(id); r[id] = { disabled: b.disabled }; }
      return r;
    })())`);
    const h = JSON.parse(has);
    ck.ok(h.playBtn.disabled === false, '有歌时播放键可用', has);
    ck.ok(h.prevBtn.disabled === false, '有歌时上一首可用', has);
    ck.ok(h.nextBtn.disabled === false, '有歌时下一首可用', has);

    // 单曲循环时「下一首」仍然可用（跳到下一首，不重播）——桌面端语义
    await cdp.evaluate(`(() => { repeatMode = 'loop'; saveJSON('mf_repeat_mode','loop'); })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.getElementById('nextBtn').disabled`) === false, '单曲循环时下一首仍可用');

    // 清空队列后按钮要重新禁用（不能残留可用态）
    await cdp.evaluate(`document.querySelector('#queueClear').click()`);
    await sleep(300);
    const after = await cdp.evaluate(`JSON.stringify(['playBtn','prevBtn','nextBtn'].map(id => document.getElementById(id).disabled))`);
    ck.ok(JSON.parse(after).every((v) => v === true), '清空队列后按钮重新禁用', after);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
