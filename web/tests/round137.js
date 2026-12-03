/* 第141轮：下载页 Tab 的键盘导航与 roving tabindex */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第141轮 下载 Tab 键盘');
  const dl = APP.slice(APP.indexOf('$("content").querySelectorAll(".download-tab")'), APP.indexOf('$("content").querySelectorAll(".download-tab")') + 800);
  ck.ok(/bindTablistKeys/.test(dl), '下载 Tab 绑定方向键导航');
  ck.ok(/tabindex="\$\{downloadTab === "done" \? 0 : -1\}"/.test(APP), '下载 Tab 使用 roving tabindex');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('download')`);
    await sleep(300);

    const tabs = await cdp.evaluate(`JSON.stringify([...document.querySelectorAll('.download-tab')].map(t => ({
      dtab: t.dataset.dtab, selected: t.getAttribute('aria-selected'), ti: t.tabIndex, active: t.classList.contains('active')
    })))`);
    const ts = JSON.parse(tabs);
    ck.ok(ts.length === 2, '下载页有两个 Tab', tabs);
    ck.ok(ts.every((t) => t.selected === 'false' || t.selected === 'true'), 'Tab 有 aria-selected', tabs);
    ck.ok(ts.filter((t) => t.ti === 0).length === 1, '只有一个 Tab 留在 Tab 序列', tabs);
    ck.ok(ts.find((t) => t.active).ti === 0, '激活项在 Tab 序列中', tabs);

    // 方向键切换
    const active = ts.find((t) => t.active);
    const other = ts.find((t) => !t.active);
    await cdp.evaluate(`(() => {
      const t = document.querySelector('.download-tab[data-dtab="${active.dtab}"]');
      t.focus();
      t.dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowRight', bubbles:true }));
    })()`);
    await sleep(200);
    const after = await cdp.evaluate(`JSON.stringify({ tab: downloadTab, focused: document.activeElement.dataset.dtab,
      states: [...document.querySelectorAll('.download-tab')].map(t => ({ d:t.dataset.dtab, sel:t.getAttribute('aria-selected'), ti:t.tabIndex })) })`);
    const a = JSON.parse(after);
    ck.ok(a.tab === other.dtab, '方向键切到另一个 Tab', after);
    ck.ok(a.focused === other.dtab, '焦点跟随切换', after);
    ck.ok(a.states.filter((s) => s.ti === 0).length === 1, '切换后仍只有一个 Tab 在 Tab 序列', after);
    ck.ok(a.states.find((s) => s.d === other.dtab).sel === 'true', 'aria-selected 同步', after);

    // 切换后内容真的换了（Tab 计数与列表应对应）
    const content = await cdp.evaluate(`document.querySelector('#content').textContent.includes('没有进行中的下载任务') || document.querySelector('#content .empty-inline') !== null`);
    ck.ok(content === true, '切到「下载中」时显示对应空态', String(content));

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
