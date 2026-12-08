/* 第138轮：搜索分类 Tab 的键盘导航与全局快捷键让位 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第138轮 搜索 Tab 键盘');
  const tabKey = APP.slice(APP.indexOf('$("searchTabs").addEventListener("keydown"'), APP.indexOf('$("searchTabs").addEventListener("keydown"') + 900);
  ck.ok(/stopPropagation\(\)/.test(tabKey), 'Tab 内方向键阻止冒泡到全局切歌快捷键');
  const bindKey = APP.slice(APP.indexOf('function bindTablistKeys('), APP.indexOf('function bindTablistKeys(') + 900);
  ck.ok(/stopPropagation\(\)/.test(bindKey), '通用 Tab 组同样阻止冒泡');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);
    await cdp.evaluate(`(() => {
      playlist = [{title:'A',id:'a'},{title:'B',id:'b'}];
      window.__songs = playlist; currentIndex = 0; currentSong = playlist[0];
      window.__nextClicked = false; window.__prevClicked = false;
      document.querySelector('#nextBtn').onclick = () => { window.__nextClicked = true; };
      document.querySelector('#prevBtn').onclick = () => { window.__prevClicked = true; };
      // 无歌时播放条按钮是 disabled 的，对 disabled 按钮 click() 不会派发事件，
      // 全局快捷键「按下去没反应」其实是按钮没启用，不是快捷键丢了。
      document.querySelector('#nextBtn').disabled = false;
      document.querySelector('#prevBtn').disabled = false;
      searchType = 'music';
      document.querySelectorAll('.search-tab').forEach(b => {
        const on = b.dataset.type === 'music';
        b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      });
    })()`);
    await sleep(100);

    // → 在 tab 内移动：只切分类，不切歌
    await cdp.evaluate(`(() => {
      const t = document.querySelector('.search-tab[data-type="music"]');
      t.focus();
      t.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowRight', bubbles:true }));
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`searchType`) !== 'music', '→ 切换搜索分类', await cdp.evaluate(`searchType`));
    ck.ok(!(await cdp.evaluate(`window.__nextClicked`)), 'Tab 内 → 不触发全局切下一首');
    ck.ok(await cdp.evaluate(`document.activeElement.dataset.type`) === (await cdp.evaluate(`searchType`)), '焦点跟随到新分类');

    // ← 返回
    await cdp.evaluate(`(() => {
      const t = document.activeElement;
      t.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowLeft', bubbles:true }));
    })()`);
    await sleep(80);
    ck.ok(!(await cdp.evaluate(`window.__prevClicked`)), 'Tab 内 ← 不触发全局切上一首');

    // Home/End
    await cdp.evaluate(`(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true})); })()`);
    await sleep(80);
    const tabs = await cdp.evaluate(`(() => { const a=[...document.querySelectorAll('.search-tab')]; return JSON.stringify({ last:a[a.length-1].dataset.type, type:searchType, selected:document.querySelector('.search-tab.active').dataset.type }); })()`);
    const t = JSON.parse(tabs);
    ck.ok(t.type === t.last && t.selected === t.last, 'End 跳到最后一个分类且 aria/样式同步', tabs);
    await cdp.evaluate(`(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true})); })()`);
    await sleep(80);
    ck.ok(await cdp.evaluate(`searchType`) === 'music', 'Home 回到第一个分类');
    ck.ok(await cdp.evaluate(`document.querySelector('.search-tab[data-type="music"]').tabIndex`) === 0, '激活项保留在 Tab 序列中');
    ck.ok(await cdp.evaluate(`document.querySelector('.search-tab[data-type="artist"]').tabIndex`) === -1, '未激活项移出 Tab 序列');

    // 焦点不在 tablist 时，方向键仍应切歌（回归）
    await cdp.evaluate(`document.querySelector('#searchBtn').focus()`);
    await cdp.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); })()`);
    ck.ok(await cdp.evaluate(`window.__nextClicked`) === true, '离开 tablist 后全局快捷键恢复');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
