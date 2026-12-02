/* 第102轮：右键菜单子菜单支持对齐桌面端 ContextMenu subMenu */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第102轮 右键菜单子菜单');
  ck.ok(/id="ctxSubMenu"/.test(HTML), '子菜单节点存在');
  ck.ok(/function ctxShowSubMenu\(/.test(APP), '子菜单展开函数存在');
  ck.ok(/ctx-item-parent/.test(APP), '父项带 submenu 标记');
  ck.ok(/\.ctx-caret/.test(CSS), '父项有箭头样式');
  ck.ok(/\.ctx-submenu/.test(CSS), '子菜单有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 造两个本地歌单
    await cdp.evaluate(`(() => {
      localSheets = [
        { id:'s1', title:'歌单一', songs:[] },
        { id:'s2', title:'歌单二', songs:[] },
      ];
      persistSheets();
    })()`);
    await sleep(200);

    // 打开右键菜单
    await cdp.evaluate(`showContextMenu(200, 200, {platform:'test', id:'x1', title:'测试歌', artist:'测试歌手'})`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxMenu')).display`) === 'flex', '右键菜单打开');

    // 1. 父项存在且带 aria-haspopup
    const parent = await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      return p ? { text:p.textContent, haspopup:p.getAttribute('aria-haspopup'), expanded:p.getAttribute('aria-expanded') } : null;
    })()`);
    ck.ok(!!parent, '存在「添加到歌单」父项');
    ck.ok(parent && parent.haspopup === 'true', '父项 aria-haspopup=true');
    ck.ok(parent && /添加到歌单/.test(parent.text), '父项文案正确');

    // 2. 悬停展开子菜单
    await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      p.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxSubMenu')).display`) === 'flex', '悬停展开子菜单');
    const subN = await cdp.evaluate(`document.querySelectorAll('#ctxSubMenu .ctx-item').length`);
    ck.ok(subN === 3, '子菜单含 2 个歌单 + 新建入口', String(subN));
    ck.ok(String(await cdp.evaluate(`document.querySelector('#ctxSubMenu').textContent`)).includes('歌单一'), '子菜单列出歌单名');
    ck.ok(await cdp.evaluate(`document.querySelector('#ctxMenu .ctx-item-parent').getAttribute('aria-expanded')`) === 'true', '父项 aria-expanded=true');

    // 3. 点击歌单 → 加入该歌单
    await cdp.evaluate(`(() => {
      const items=[...document.querySelectorAll('#ctxSubMenu .ctx-item')];
      items[0].click();
    })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`localSheets.find(s=>s.id==='s1').songs.length`) === 1, '歌曲已加入所选歌单');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxSubMenu')).display`) === 'none', '执行后子菜单收起');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxMenu')).display`) === 'none', '主菜单收起');

    // 4. 「新建歌单…」打开选择器
    await cdp.evaluate(`showContextMenu(200, 200, {platform:'test', id:'x2', title:'测试歌2', artist:'测试歌手'})`);
    await sleep(200);
    await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      p.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    })()`);
    await sleep(200);
    await cdp.evaluate(`(() => {
      const items=[...document.querySelectorAll('#ctxSubMenu .ctx-item')];
      items[items.length-1].click();
    })()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#sheetPicker')).display`) === 'flex', '「新建歌单…」打开选择器');

    // 5. 键盘 → 进入子菜单，← 返回
    await cdp.evaluate(`document.querySelector('#sheetPicker').style.display='none'`);
    await cdp.evaluate(`showContextMenu(200, 200, {platform:'test', id:'x3', title:'测试歌3', artist:'测试歌手'})`);
    await sleep(200);
    await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      p.focus();
      p.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    })()`);
    await sleep(250);
    await cdp.evaluate(`(() => {
      const p=document.querySelector('#ctxMenu .ctx-item-parent');
      p.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.activeElement?.closest('#ctxSubMenu') !== null`), '→ 键进入子菜单');

    await cdp.evaluate(`(() => {
      const a=document.activeElement;
      a.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.activeElement?.classList.contains('ctx-item-parent')`) === true, '← 键返回父项');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#ctxSubMenu')).display`) === 'none', '返回后子菜单收起');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
