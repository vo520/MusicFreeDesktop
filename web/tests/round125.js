/* 第129轮：右键菜单的键盘可达性与焦点归还 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第129轮 右键菜单键盘与焦点');
  const closeBlock = APP.slice(APP.indexOf('function hideContextMenu('), APP.indexOf('function hideContextMenu(') + 700);
  ck.ok(/menu\._prevFocus/.test(closeBlock) && /prev\.focus/.test(closeBlock), '关闭菜单时保存/归还焦点');
  const keyBlock = APP.slice(APP.indexOf('$("ctxMenu").addEventListener("keydown"'), APP.indexOf('$("ctxMenu").addEventListener("keydown"') + 1400);
  ck.ok(/ArrowRight[\s\S]{0,700}ctxShowSubMenu\(/.test(keyBlock), '→ 键主动展开子菜单（不只聚焦已展开项）');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await sleep(150);

    // 触发前先把焦点放在一个真实按钮上
    await cdp.evaluate(`document.querySelector('#searchBtn').focus()`);
    const trigger = await cdp.evaluate(`document.activeElement.id`);

    // 打开菜单：焦点应进入菜单首项
    await cdp.evaluate(`showContextMenu(120, 120, { title:'焦点测试', artist:'甲', platform:'Z·网易云' })`);
    await sleep(80);
    ck.ok(await cdp.evaluate(`document.activeElement.closest('#ctxMenu') !== null`), '打开菜单后焦点进入菜单');
    ck.ok(trigger === 'searchBtn', '触发前焦点位于搜索按钮');

    // Esc 关闭后焦点归还
    await cdp.evaluate(`(() => { const m=document.querySelector('#ctxMenu'); m.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); })()`);
    await sleep(80);
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxMenu').style.display`) === 'none', 'Esc 关闭菜单');
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'searchBtn', 'Esc 后焦点归还触发按钮');

    // 键盘 → 主动展开子菜单并聚焦首项
    await cdp.evaluate(`showContextMenu(120, 120, { title:'子菜单测试', artist:'乙' })`);
    await sleep(60);
    await cdp.evaluate(`(() => {
      const p = document.querySelector('#ctxMenu .ctx-item-parent');
      p.focus();
      p.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowRight', bubbles:true }));
    })()`);
    await sleep(80);
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxSubMenu').style.display`) === 'flex', '→ 键展开子菜单');
    ck.ok(await cdp.evaluate(`document.activeElement.closest('#ctxSubMenu') !== null`), '→ 后焦点进入子菜单');

    // 子菜单 ← 返回父项
    await cdp.evaluate(`(() => { const s=document.querySelector('#ctxSubMenu'); s.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})); })()`);
    await sleep(60);
    ck.ok(await cdp.evaluate(`document.activeElement.classList.contains('ctx-item-parent')`), '← 从子菜单返回父项');

    // 边缘定位：右下角打开不越界
    await cdp.evaluate(`showContextMenu(innerWidth - 3, innerHeight - 3, { title:'边缘', artist:'测试' })`);
    await sleep(60);
    const edge = await cdp.evaluate(`(() => { const r=document.querySelector('#ctxMenu').getBoundingClientRect(); return JSON.stringify({right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight}); })()`);
    const e = JSON.parse(edge);
    ck.ok(e.right <= e.w - 7 && e.bottom <= e.h - 7, '右下角打开时菜单完整留在视口内', edge);

    // 子菜单向右放不下应翻到左侧
    await cdp.evaluate(`showContextMenu(innerWidth - 300, 120, { title:'翻左', artist:'测试' })`);
    await sleep(60);
    await cdp.evaluate(`(() => { const p=document.querySelector('#ctxMenu .ctx-item-parent'); p.focus(); p.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); })()`);
    await sleep(80);
    const sub = await cdp.evaluate(`(() => { const r=document.querySelector('#ctxSubMenu').getBoundingClientRect(); return JSON.stringify({left:r.left,right:r.right,w:innerWidth,display:document.querySelector('#ctxSubMenu').style.display}); })()`);
    const s = JSON.parse(sub);
    ck.ok(s.display === 'flex' && s.left >= 7 && s.right <= s.w - 7, '子菜单在右边缘翻到左侧且不越界', sub);

    // 点击空白处关闭也应归还焦点
    await cdp.evaluate(`document.querySelector('#searchBtn').focus()`);
    await cdp.evaluate(`showContextMenu(80, 80, { title:'点击关闭', artist:'测试' })`);
    await sleep(60);
    await cdp.evaluate(`document.body.click()`);
    await sleep(60);
    ck.ok(await cdp.evaluate(`document.activeElement.id`) === 'searchBtn', '点空白关闭后焦点归还');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
