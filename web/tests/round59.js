/* 第59轮：键盘导航与无障碍对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第59轮 键盘与无障碍');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 快捷键速查页
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="shortcuts"]').click()`);
    await sleep(350);
    const sc = await cdp.evaluate(`JSON.stringify({
      groups: [...document.querySelectorAll('#content .shortcut-group-title, #content .shortcut-group h3')].map(x=>x.textContent.trim()),
      rows: document.querySelectorAll('#content .shortcut-item, #content .shortcut-row').length,
      text: document.querySelector('#content').textContent
    })`);
    const s = JSON.parse(sc);
    ck.ok(s.rows > 12, '快捷键条目齐全', String(s.rows));
    ck.ok(/播放控制/.test(s.text) && /搜索与导航/.test(s.text) && /列表操作/.test(s.text), '快捷键分组齐全', s.groups.join(','));
    ck.ok(/二选一|或/.test(s.text) || /→/.test(s.text), '二选一键渲染为「或」');

    // 2. 弹窗焦点与 Esc
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#clearFavBtn')`, 8000);
    // 「清空收藏」在没有收藏时只弹 toast、不开模态框 —— 先造一条收藏再点
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_favorites', JSON.stringify([
        { platform:'test', id:'fav1', title:'焦点收藏', artist:'甲' }
      ]));
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#clearFavBtn')`, 8000);
    await cdp.evaluate(`document.querySelector('#clearFavBtn').click()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.activeElement.tagName === 'BUTTON' && document.querySelector('#modal').contains(document.activeElement)`), '弹窗打开后焦点进入弹窗');
    const focusBefore = await cdp.evaluate(`document.activeElement.textContent`);
    await cdp.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}))`);
    await sleep(120);
    ck.ok(await cdp.evaluate(`document.querySelector('#modal').contains(document.activeElement)`), 'Tab 焦点困在弹窗内');
    await cdp.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#modal')).display === 'none'`), 'Esc 关闭弹窗', focusBefore);

    // 3. 隐藏面板不参与 Tab 序列
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await sleep(300);
    const hidden = await cdp.evaluate(`JSON.stringify({
      lyric: getComputedStyle(document.querySelector('#lyricPanel')).visibility,
      queue: getComputedStyle(document.querySelector('#queuePanel')).visibility,
      sidebar: getComputedStyle(document.querySelector('#sidebar')).visibility
    })`);
    const h = JSON.parse(hidden);
    ck.ok(h.lyric === 'hidden', '关闭的歌词面板退出焦点序列', String(h.lyric));
    ck.ok(h.queue === 'hidden', '关闭的队列面板退出焦点序列', String(h.queue));
    ck.ok(h.sidebar === 'hidden' || h.sidebar === 'visible', '侧栏可见性可读', String(h.sidebar));

    // 4. 进度条语义
    const slider = await cdp.evaluate(`JSON.stringify({
      role: document.querySelector('#progressWrap').getAttribute('role'),
      now: document.querySelector('#progressWrap').getAttribute('aria-valuenow'),
      tab: document.querySelector('#progressWrap').getAttribute('tabindex'),
      live: !!document.querySelector('[aria-live]')
    })`);
    const sl = JSON.parse(slider);
    ck.ok(sl.role === 'slider' && sl.now !== null && sl.tab === '0', '进度条有 slider 语义与键盘可达', slider);
    ck.ok(sl.live, '存在 aria-live 状态区域');

    // 5. 焦点环：CSS 里有 :focus-visible 配套规则
    const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
    const focusRules = (css.match(/:focus-visible/g) || []).length;
    ck.ok(focusRules >= 12, '多处 :focus-visible 焦点环规则', String(focusRules));
    ck.ok(/outline:\s*none/.test(css) && focusRules > 0, 'outline:none 场景有焦点环配套');
    ck.ok(/aria-label/.test(app) && /aria-pressed/.test(app), '动态元素带 aria 属性');

    // 6. 列表项可聚焦
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    ck.ok(await cdp.evaluate(`document.querySelector('#content .song-row').getAttribute('tabindex') === '0' && document.querySelector('#content .song-row').getAttribute('role') === 'button'`), '歌曲行可聚焦且有 button 语义');

    // 7. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|403|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
