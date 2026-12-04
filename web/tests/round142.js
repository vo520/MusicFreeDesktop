/* 第146轮：主题/强调色切换的即时生效与持久化 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第146轮 主题切换');
  ck.ok(/applyTheme/.test(APP), '主题切换走 applyTheme');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('settings')`);
    await sleep(300);

    // 主题按钮组
    const seg = await cdp.evaluate(`JSON.stringify((() => {
      const g = document.querySelector('#themeSeg');
      if (!g) return 'NONE';
      return { role: g.getAttribute('role'), label: g.getAttribute('aria-label'),
        btns: [...g.querySelectorAll('button')].map(b => ({ t:b.dataset.theme, pressed:b.getAttribute('aria-pressed'), active:b.classList.contains('active') })) };
    })())`);
    const s = JSON.parse(seg);
    ck.ok(s.role === 'group' && !!s.label, '主题按钮组有 group 语义与标签', seg);
    ck.ok(s.btns.length === 3, '三个主题按钮', seg);
    ck.ok(s.btns.every((b) => b.pressed === 'true' || b.pressed === 'false'), '主题按钮有 aria-pressed', seg);
    ck.ok(s.btns.filter((b) => b.pressed === 'true').length === 1, '只有一个主题被选中', seg);

    // 切到深色：立即生效 + 持久化
    await cdp.evaluate(`document.querySelector('#themeSeg button[data-theme="dark"]').click()`);
    await sleep(250);
    // 注意：body 用的是 linear-gradient，backgroundColor 恒为 transparent，
    // 判断主题要看 --bg 变量（记忆里踩过这个坑）。
    const dark = await cdp.evaluate(`JSON.stringify({
      attr: document.documentElement.getAttribute('data-theme'),
      bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      textVar: getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),
      saved: localStorage.getItem('mf_theme'),
      pressed: document.querySelector('#themeSeg button[data-theme="dark"]').getAttribute('aria-pressed'),
    })`);
    const d = JSON.parse(dark);
    ck.ok(d.attr === 'dark', '根元素切到深色主题', dark);
    ck.ok(d.saved && d.saved.includes('dark'), '主题已持久化', dark);
    ck.ok(d.pressed === 'true', 'aria-pressed 同步', dark);
    ck.ok(!!d.bgVar && d.bgVar !== d.textVar, '深色主题的 --bg/--text 不同', dark);

    // 切到浅色
    await cdp.evaluate(`document.querySelector('#themeSeg button[data-theme="light"]').click()`);
    await sleep(250);
    const light = await cdp.evaluate(`JSON.stringify({
      attr: document.documentElement.getAttribute('data-theme'),
      bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      saved: localStorage.getItem('mf_theme'),
    })`);
    const l = JSON.parse(light);
    ck.ok(l.attr === 'light', '切回浅色主题', light);
    ck.ok(l.saved && l.saved.includes('light'), '浅色主题已持久化', light);
    ck.ok(l.bgVar !== d.bgVar, '背景变量确实变化', `${l.bgVar} vs ${d.bgVar}`);

    // 刷新后保持
    // 用 navigateReady 而不是 location.reload() + 固定 sleep：
    // reload 是异步的，固定等待不保证新文档已就绪 —— 旧文档的 evaluate 会先返回，
    // 读到的是刷新前的状态（实测表现为「刷新后仍是浅色」失败）。
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    const after = await cdp.evaluate(`JSON.stringify({
      attr: document.documentElement.getAttribute('data-theme'),
      bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
    })`);
    const a = JSON.parse(after);
    ck.ok(a.attr === 'light', '刷新后仍是浅色', after);
    ck.ok(a.bgVar === l.bgVar, '刷新后背景变量一致', `${a.bgVar} vs ${l.bgVar}`);

    // 强调色切换：选一个不是当前值的
    await cdp.evaluate(`switchView('theme')`);
    await sleep(300);
    const before = await cdp.evaluate(`JSON.stringify({
      count: document.querySelectorAll('#content .accent-card').length,
      primary: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
      attr: document.documentElement.getAttribute('data-accent'),
    })`);
    const b = JSON.parse(before);
    ck.ok(b.count >= 4, '有多个强调色可选', before);
    const pick = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('#content .accent-card')];
      const cur = document.documentElement.getAttribute('data-accent');
      const c = cards.find(x => x.dataset.accent !== cur);
      if (!c) return 'NONE';
      const beforePrimary = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();
      c.click();
      return JSON.stringify({ accent: c.dataset.accent, beforePrimary });
    })()`);
    const p = JSON.parse(pick);
    ck.ok(p.accent && p.accent !== b.attr, '选中了另一个强调色', pick);
    const acc2 = await cdp.evaluate(`JSON.stringify({
      attr: document.documentElement.getAttribute('data-accent'),
      primary: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
      saved: localStorage.getItem('mf_accent'),
    })`);
    const a2 = JSON.parse(acc2);
    ck.ok(a2.attr === p.accent, '根元素记录强调色', acc2);
    ck.ok(a2.saved && a2.saved.includes(p.accent), '强调色已持久化', acc2);
    ck.ok(a2.primary !== p.beforePrimary, '强调色变量实际变化', `${a2.primary} vs ${p.beforePrimary}`);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
