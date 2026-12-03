/* 第121轮：进度条 seek 异常路径（窗口外释放 / 取消 / 键盘边界 / 气泡贴边） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第121轮 进度条 seek 边界');
  ck.ok(/endSeek\(true\)/.test(APP) && /lostpointercapture[\s\S]{0,180}endSeek\(true\)/.test(APP), '窗口外释放提交最后位置');
  ck.ok(/pointercancel[\s\S]{0,200}endSeek\(false\)/.test(APP), '系统取消走不提交的复位路径');
  ck.ok(/let seekLastX = 0/.test(APP), '记录最后指针位置');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    await cdp.evaluate(`(() => {
      window.__seekVal = 20;
      Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => window.__seekVal, set: (v) => { window.__seekVal = v; } });
      Object.defineProperty(audio, 'duration', { configurable: true, get: () => 100 });
      window.playableDuration = () => 100;
      const wrap = window.__wrap = document.querySelector('#progressWrap');
      wrap.setPointerCapture = () => {};
      wrap.releasePointerCapture = () => {};
      window.__ptr = (type, ratio) => {
        const r = wrap.getBoundingClientRect();
        wrap.dispatchEvent(new PointerEvent(type, { clientX: r.left + r.width * ratio, pointerId: 1, bubbles: true }));
      };
      updateTime();
    })()`);

    // 1. 正常拖动后松手提交
    await cdp.evaluate(`(() => { window.__ptr('pointerdown', .25); window.__ptr('pointermove', .6); window.__ptr('pointerup', .6); })()`);
    let v = await cdp.evaluate(`window.__seekVal`);
    ck.ok(Math.abs(v - 60) < 2, '正常松手提交到 60%', String(v));
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').hidden`), '松手后气泡隐藏');

    // 2. 窗口外释放（lostpointercapture）：必须提交最后预览位置，UI 不能停在预览态
    await cdp.evaluate(`(() => { window.__seekVal = 10; updateTime(); window.__ptr('pointerdown', .75); window.__ptr('pointermove', .75); window.__wrap.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true })); })()`);
    v = await cdp.evaluate(`window.__seekVal`);
    ck.ok(Math.abs(v - 75) < 2, '窗口外释放提交最后位置', String(v));
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').hidden`), '窗口外释放隐藏气泡');
    const fill = await cdp.evaluate(`document.querySelector('#progressFill').style.width`);
    ck.ok(Math.abs(parseFloat(fill) - v) < 2, '进度条填充与实际时间一致', `${fill} vs ${v}`);

    // 3. 系统取消（pointercancel）：恢复真实播放位置，不能留下假进度
    await cdp.evaluate(`(() => { window.__seekVal = 12; updateTime(); window.__ptr('pointerdown', .5); window.__ptr('pointermove', .5); window.__ptr('pointercancel', .5); })()`);
    v = await cdp.evaluate(`window.__seekVal`);
    ck.ok(Math.abs(v - 12) < 0.01, '取消不改变实际播放时间', String(v));
    const fill2 = await cdp.evaluate(`document.querySelector('#progressFill').style.width`);
    ck.ok(Math.abs(parseFloat(fill2) - 12) < 2, '取消后进度条恢复真实位置', fill2);

    // 4. 键盘边界：不超过首尾、无时长时不响应
    await cdp.evaluate(`(() => { window.__seekVal = 98; updateTime(); const w = document.querySelector('#progressWrap'); w.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); })()`);
    ck.ok(await cdp.evaluate(`window.__seekVal`) === 100, '→ 不超过总时长');
    await cdp.evaluate(`document.querySelector('#progressWrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))`);
    ck.ok(await cdp.evaluate(`window.__seekVal`) === 0, 'Home 跳到开头');
    await cdp.evaluate(`document.querySelector('#progressWrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))`);
    ck.ok(await cdp.evaluate(`window.__seekVal`) === 100, 'End 跳到结尾');
    await cdp.evaluate(`(() => { window.playableDuration = () => 0; window.__seekVal = 30; document.querySelector('#progressWrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); })()`);
    ck.ok(await cdp.evaluate(`window.__seekVal`) === 30, '无有效时长时键盘不 seek');
    await cdp.evaluate(`window.playableDuration = () => 100;`);

    // 5. 气泡贴边样式
    await cdp.evaluate(`window.__ptr('pointerdown', .02)`);
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').classList.contains('tip-left')`), '左边缘气泡贴左');
    await cdp.evaluate(`window.__ptr('pointercancel', .02)`);
    await cdp.evaluate(`window.__ptr('pointerdown', .98)`);
    ck.ok(await cdp.evaluate(`document.querySelector('#progressTip').classList.contains('tip-right')`), '右边缘气泡贴右');
    await cdp.evaluate(`window.__ptr('pointercancel', .98)`);

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
