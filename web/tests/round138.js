/* 第142轮：本地音乐分组的键盘导航与全局快捷键让位 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第142轮 本地分组键盘');
  const grp = APP.slice(APP.indexOf('$("content").querySelectorAll(".local-group-item")'), APP.indexOf('$("content").querySelectorAll(".local-group-item")') + 1100);
  ck.ok(/ArrowDown|ArrowUp/.test(grp), '分组列表支持上下键移动');
  ck.ok(/stopPropagation/.test(grp), '分组列表方向键不让位给全局切歌');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    // 往 IndexedDB 写三条本地音乐，触发真实的分组渲染与事件绑定
    await cdp.evaluate(`(async () => {
      await new Promise((res) => {
        const req = indexedDB.open('musicfree_local_music', 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains('files')) req.result.createObjectStore('files', { keyPath: 'key' });
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('files', 'readwrite');
          const st = tx.objectStore('files');
          st.put({ key:'k1', name:'歌手甲 - 甲曲.mp3', artist:'歌手甲', album:'专辑一', addedAt:3, size:1 });
          st.put({ key:'k2', name:'歌手乙 - 乙曲.mp3', artist:'歌手乙', album:'专辑二', addedAt:2, size:1 });
          st.put({ key:'k3', name:'歌手丙 - 丙曲.mp3', artist:'歌手丙', album:'专辑三', addedAt:1, size:1 });
          tx.oncomplete = () => res();
        };
      });
      return true;
    })()`);
    await cdp.evaluate(`localStorage.setItem('mf_local_view', '"artist"')`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await cdp.evaluate(`switchView('local')`);
    await sleep(400);
    const groups = await cdp.evaluate(`document.querySelectorAll('.local-group-item').length`);
    ck.ok(groups >= 3, '本地音乐按歌手分组渲染', String(groups));
    await cdp.evaluate(`window.__nextClicked = false;
      const ob = document.querySelector('#nextBtn').onclick;
      document.querySelector('#nextBtn').onclick = () => { window.__nextClicked = true; if (ob) ob(); };`);
    await sleep(100);

    // ↓ 移动到下一项（每次重绘都会换掉 DOM 节点，必须重新查询）
    const moved = await cdp.evaluate(`(() => {
      const first = document.querySelectorAll('.local-group-item')[0];
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true }));
      const a = document.activeElement;
      return JSON.stringify({ active: a && a.dataset ? a.dataset.gkey : null,
        selected: [...document.querySelectorAll('.local-group-item')].filter(g => g.getAttribute('aria-selected')==='true').map(g=>g.dataset.gkey) });
    })()`);
    const m = JSON.parse(moved);
    ck.ok(m.active && m.active !== '歌手丙', '↓ 移动到另一个分组', moved);
    ck.ok(m.selected && m.selected.length === 1 && m.selected[0] === m.active, '焦点与选中同步', moved);
    ck.ok(!(await cdp.evaluate(`window.__nextClicked`)), '分组内方向键不触发全局切歌');

    // ↑ 回到上一项
    const up = await cdp.evaluate(`(() => {
      const items = [...document.querySelectorAll('.local-group-item')];
      const cur = items.find(g => g === document.activeElement) || items[0];
      cur.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowUp', bubbles:true }));
      const a = document.activeElement;
      return JSON.stringify({ active: a && a.dataset ? a.dataset.gkey : null });
    })()`);
    ck.ok(JSON.parse(up).active && JSON.parse(up).active !== m.active, '↑ 回到上一个分组', up);

    // 边界：首项 ↑ / 末项 ↓ 不越界（环绕）
    const bound = await cdp.evaluate(`(() => {
      const items = [...document.querySelectorAll('.local-group-item')];
      const names = items.map(g => g.dataset.gkey);
      const first = items[0];
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowUp', bubbles:true }));
      const upTo = document.activeElement.dataset ? document.activeElement.dataset.gkey : null;
      const last = [...document.querySelectorAll('.local-group-item')].pop();
      last.focus();
      last.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true }));
      const downTo = document.activeElement.dataset ? document.activeElement.dataset.gkey : null;
      return JSON.stringify({ names, upTo, downTo });
    })()`);
    const b = JSON.parse(bound);
    ck.ok(b.upTo === b.names[b.names.length - 1], '首项按 ↑ 环绕到末项', bound);
    ck.ok(b.downTo === b.names[0], '末项按 ↓ 环绕回首项', bound);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
