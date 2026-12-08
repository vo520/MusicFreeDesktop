/* 第396轮：听书区按平台分组（国际可播 / 本地加密仅展示） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第396轮 听书区分组');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

  // ── 静态断言 ─────────────────────────────────────────
  ck.ok(/const AUDIOBOOK_GROUPS = \[/.test(server), '服务端按平台分组定义');
  ck.ok(/id: "international"/.test(server) && /id: "local"/.test(server), '含国际与本地两组');
  ck.ok(/const AUDIOBOOK_LOCAL_PLATFORMS = \[/.test(server), '本地组有独立平台清单');
  ck.ok(/groups: AUDIOBOOK_GROUPS/.test(server), '接口返回 groups');
  ck.ok(/platform: AUDIOBOOK_PLATFORM,\s*picks: AUDIOBOOK_PICKS,/.test(server), '保留顶层字段兼容旧前端');
  ck.ok(/const rawGroups = books && Array\.isArray\(books\.groups\)/.test(app), '前端按组渲染');
  ck.ok(/\? \[\{ id: "international"/.test(app), '无 groups 时回退单组');
  ck.ok(/data-group="\$\{esc\(g\.id\)\}"/.test(app), '分组容器带 data-group');
  ck.ok(/class="audiobook-platform"/.test(app), '本地组用静态平台标签');
  ck.ok(!/g\.platforms\.map\(\(n\) =>\s*\n?\s*`<button/.test(app), '本地平台标签不是按钮');
  ck.ok(/\.audiobook-platform \{/.test(css), '平台标签有样式');

  // ── 接口直测 ─────────────────────────────────────────
  const res = await fetch(URL.replace(/\/$/, '') + '/api/novel/audiobooks', { cache: 'no-store' });
  ck.ok(res.status === 200, `书目接口 HTTP 200（实际 ${res.status}）`);
  const body = await res.json();
  ck.ok(body.platform === 'Internet Archive', '顶层 platform 保持兼容');
  ck.ok(Array.isArray(body.picks) && body.picks.length >= 3, '顶层 picks 保持兼容');
  ck.ok(Array.isArray(body.groups) && body.groups.length === 2, `返回两组（实际 ${body.groups && body.groups.length}）`);
  const intl = body.groups.find((g) => g.id === 'international');
  const local = body.groups.find((g) => g.id === 'local');
  ck.ok(!!intl && intl.platform === 'Internet Archive', '国际组绑定可播音源');
  ck.ok(intl && Array.isArray(intl.picks) && intl.picks.length >= 3, `国际组有可播书（实际 ${intl && intl.picks.length}）`);
  ck.ok(intl && intl.picks.every((p) => p && p.keyword && p.label), '国际组书卡字段完整');
  ck.ok(intl && /可播|直接播/.test(intl.tag), '国际组标注可播');
  ck.ok(!!local && Array.isArray(local.platforms) && local.platforms.length >= 3,
    `本地组列出平台（实际 ${local && local.platforms.length}）`);
  ck.ok(local && local.platforms.every((n) => typeof n === 'string' && n.trim()), '本地平台名均为非空字符串');
  ck.ok(local && Array.isArray(local.picks) && local.picks.length === 0, '本地组不放书卡');
  ck.ok(local && /加密/.test(local.tag) && /加密/.test(local.hint), '本地组提示加密不可播');

  // ── 浏览器：分组渲染 ──────────────────────────────────
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL.replace(/\/$/, '') + '/#novel');
    await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('.audiobook-section').length === 2`, 15000);
    const st = await cdp.evaluate(`(() => {
      const secs = [...document.querySelectorAll('.audiobook-section')];
      const intl = secs.find((s) => s.dataset.group === 'international');
      const local = secs.find((s) => s.dataset.group === 'local');
      return {
        groups: secs.map((s) => s.dataset.group),
        intlPicks: intl ? intl.querySelectorAll('.audiobook-pick').length : -1,
        localPicks: local ? local.querySelectorAll('.audiobook-pick').length : -1,
        localChips: local ? local.querySelectorAll('.audiobook-platform').length : -1,
        localBtns: local ? local.querySelectorAll('button').length : -1,
        localHint: local ? (local.querySelector('.audiobook-hint') || {}).textContent || '' : '',
      };
    })()`);
    ck.ok(st.groups.length === 2 && st.groups.includes('international') && st.groups.includes('local'),
      `渲染两组（实际 ${st.groups.join(',')}）`);
    ck.ok(st.intlPicks === intl.picks.length, `国际组 ${st.intlPicks} 张可播书卡`);
    ck.ok(st.localChips === local.platforms.length, `本地组 ${st.localChips} 个平台标签`);
    ck.ok(st.localPicks === 0, '本地组没有书卡');
    ck.ok(st.localBtns === 0, '本地组没有可点按钮');
    ck.ok(/加密/.test(st.localHint), '本地区页面显示加密说明');

    const jsErrs = errs.filter((e) => !/favicon|net::ERR_ABORTED/.test(String(e)));
    ck.ok(jsErrs.length === 0, `无 JS 错误（${jsErrs.length}）`);
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
