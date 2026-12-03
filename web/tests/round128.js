/* 第132轮：音源拖拽排序的末尾边界与持久化 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第132轮 音源拖拽末尾边界');
  ck.ok(!/sourceDropIndex = after \? Math\.min\(i \+ 1, list\.length - 1\)/.test(APP), '末尾插入点不再被 clamp 成原位置');
  ck.ok(/sourceDropIndex = after \? Math\.min\(i \+ 1, list\.length\)/.test(APP), '末尾插入点允许等于列表长度');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await cdp.evaluate(`(() => {
      const box = document.querySelector('#sourceList');
      box.innerHTML = ['甲','乙','丙'].map(n => '<div class="source-item" data-name="'+n+'" draggable="true"><span class="source-name">'+n+'</span></div>').join('');
      box._dragBound = false;
      window.__persisted = null;
      persistPluginOrder = (order) => { window.__persisted = order.join(','); };
      renderSources = () => {};
      bindSourceDrag();
    })()`);
    await sleep(100);

    const drag = (from, to, after) => cdp.evaluate(`(() => {
      const items = [...document.querySelectorAll('#sourceList .source-item')];
      const src = items[${from}], dst = items[${to}];
      const r = dst.getBoundingClientRect();
      src.dispatchEvent(new DragEvent('dragstart', { bubbles:true }));
      dst.dispatchEvent(new DragEvent('dragover', { bubbles:true, clientY: ${after ? 'r.bottom - 1' : 'r.top + 1'} }));
      dst.dispatchEvent(new DragEvent('drop', { bubbles:true, clientY: ${after ? 'r.bottom - 1' : 'r.top + 1'} }));
      src.dispatchEvent(new DragEvent('dragend', { bubbles:true }));
      return [...document.querySelectorAll('#sourceList .source-item')].map(e => e.dataset.name).join('');
    })()`);

    // 第 1 项拖到最后一项下半区 = 移到末尾
    let order = await drag(0, 2, true);
    ck.ok(order === '乙丙甲', '拖到最后一项下方能移到末尾', order);
    ck.ok(await cdp.evaluate(`window.__persisted`) === '乙,丙,甲', '新顺序被持久化');

    // 末项拖到首项上方 = 移到开头
    order = await drag(2, 0, false);
    ck.ok(order === '甲乙丙', '末项拖到首项上方能移到开头', order);

    // 末项拖到中间项上方
    order = await drag(2, 1, false);
    ck.ok(order === '甲丙乙', '末项拖到中间项上方位置正确', order);

    // 同一项拖到自己身上不改变顺序，也不写持久化
    await cdp.evaluate(`window.__persisted = null`);
    order = await drag(1, 1, false);
    ck.ok(order === '甲丙乙', '拖到自己身上顺序不变', order);
    ck.ok(await cdp.evaluate(`window.__persisted`) === null, '无变化时不写持久化');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
