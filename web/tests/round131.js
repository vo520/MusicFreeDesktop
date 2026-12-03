/* 第135轮：详情/歌词关联弹窗的焦点、Esc 与背景滚动 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第135轮 自定义弹窗交互');
  ck.ok(/function closeLyricLink\(\)[\s\S]{0,200}dialog-open|closeDialog/.test(APP), '歌词关联弹窗走统一关闭路径');
  ck.ok(/hideContextMenu\(\);\s*closeSongDetail\(\);\s*closeLyricLink\(\);/.test(APP), 'Esc 关闭歌词关联弹窗');
  ck.ok(/body\.dialog-open \{[^}]*overflow: hidden/.test(CSS), '弹窗打开时锁背景滚动');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    const song = { title:'焦点测试', artist:'甲', id:'f1', platform:'Z·网易云' };

    // 详情弹窗：焦点进入 + 背景锁 + 归还
    await cdp.evaluate(`document.querySelector('#searchBtn').focus()`);
    await cdp.evaluate(`showSongDetail(${JSON.stringify(song)})`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'detailClose', '详情弹窗聚焦关闭按钮');
    ck.ok(await cdp.evaluate(`document.body.classList.contains('dialog-open')`), '详情弹窗锁背景滚动');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.body).overflow`) === 'hidden', '背景实际不可滚动');

    const loop = await cdp.evaluate(`(() => {
      const f = [...document.querySelectorAll('#detailBackdrop button, #detailBackdrop input, #detailBackdrop [tabindex="0"]')].filter(e => e.offsetParent !== null);
      if (f.length < 2) return 'too-few';
      f[f.length-1].focus();
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
      return JSON.stringify({ wrapped: document.activeElement === f[0] });
    })()`);
    ck.ok(loop === 'too-few' || JSON.parse(loop).wrapped, 'Tab 焦点被限制在详情弹窗内', loop);

    await cdp.evaluate(`(() => document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#detailBackdrop').style.display`) === 'none', 'Esc 关闭详情弹窗');
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'searchBtn', '详情弹窗关闭后焦点归还');
    ck.ok(!(await cdp.evaluate(`document.body.classList.contains('dialog-open')`)), '关闭后解除滚动锁');

    // 歌词关联弹窗：Esc 必须能关（之前全局 Esc 漏了它）
    await cdp.evaluate(`document.querySelector('#searchBtn').focus()`);
    await cdp.evaluate(`openLyricLink(${JSON.stringify(song)})`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'lyricLinkInput', '关联弹窗聚焦输入框');
    ck.ok(await cdp.evaluate(`document.body.classList.contains('dialog-open')`), '关联弹窗锁背景滚动');
    await cdp.evaluate(`(() => document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#lyricLinkBackdrop').style.display`) === 'none', 'Esc 关闭歌词关联弹窗');
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'searchBtn', '关联弹窗关闭后焦点归还');
    ck.ok(!(await cdp.evaluate(`document.body.classList.contains('dialog-open')`)), '关联弹窗关闭后解除滚动锁');

    // 遮罩点击关闭（回归）
    await cdp.evaluate(`showSongDetail(${JSON.stringify(song)})`);
    await cdp.evaluate(`document.querySelector('#detailBackdrop').click()`);
    await sleep(80);
    ck.ok(await cdp.evaluate(`document.querySelector('#detailBackdrop').style.display`) === 'none', '点遮罩关闭详情弹窗');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
