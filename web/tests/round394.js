/* 第394轮：小说书源中心（静态清单接口 + 视图 + 深链 + 复制） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState, navigateReady, reloadReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第394轮 小说书源中心');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // ── 静态断言 ─────────────────────────────────────────
  ck.ok(/<button class="nav-item" data-view="novel"/.test(html), '侧边栏有小说书源入口');
  ck.ok(/async function renderNovelSources\(/.test(app), '前端有书源渲染函数');
  ck.ok(/novel: "小说书源"/.test(app), 'switchView 标题映射包含 novel');
  ck.ok(/else if \(view === "novel"\) renderNovelSources\(\)/.test(app), 'switchView 加载分支包含 novel');
  ck.ok(/"plugins", "novel", "settings"/.test(app), 'restoreNav 已知视图包含 novel');
  ck.ok(/view === "novel"[\s\S]{0,120}renderNovelSources\(\)/.test(app.slice(app.indexOf('function restoreNav'))),
    'restoreNav 有 novel 恢复分支');
  const renderFn = app.slice(app.indexOf('async function renderNovelSources('), app.indexOf('/** 复制到剪贴板'));
  ck.ok(/novelRenderToken/.test(renderFn), '渲染有代次守卫（旧请求不能覆盖新页面）');
  ck.ok(/data\.sources[\s\S]{0,220}filter\(/.test(renderFn), '元素形状校验（外层数组 + 元素字段）');
  ck.ok(/s\.scheme\.startsWith\("legado:\/\/import\/bookSource\?src="\)/.test(renderFn), '校验一键导入 scheme 前缀');
  ck.ok(/api\("\/api\/novel\/sources"/.test(renderFn), '走统一 api() 通道（含超时与缓存）');
  ck.ok(/async function copyText\(/.test(app), '有剪贴板降级函数');
  ck.ok(/app\.get\("\/api\/novel\/sources"/.test(server), '服务端有书源清单接口');
  ck.ok(/encodeURIComponent\(s\.url\)/.test(server), 'scheme 的 src 做了 URL 编码');
  const sourceBlock = server.slice(server.indexOf('const NOVEL_SOURCES = ['), server.indexOf('app.get("/api/novel/sources"'));
  ck.ok((sourceBlock.match(/\{ name:/g) || []).length === 6, '清单含 6 条已核验书源');

  // ── 接口直测 ─────────────────────────────────────────
  const res = await fetch(URL.replace(/\/$/, '') + '/api/novel/sources', { cache: 'no-store' });
  ck.ok(res.status === 200, `接口 HTTP 200（实际 ${res.status}）`);
  ck.ok(/no-store/.test(res.headers.get('cache-control') || ''), '接口响应带 no-store');
  const body = await res.json();
  ck.ok(Array.isArray(body.sources) && body.sources.length === 6, `接口返回 6 条（实际 ${body.sources && body.sources.length}）`);
  ck.ok(body.sources.every((s) => s.name && /^https?:\/\//.test(s.url) && s.scheme === `legado://import/bookSource?src=${encodeURIComponent(s.url)}`),
    '每条都含名称/合法 URL/正确编码的 scheme');
  ck.ok(body.verifiedAt === '2026-12-04', '带核验日期');

  // ── 浏览器实测 ───────────────────────────────────────
  const A = await openPage(URL);
  const errs = collectErrors(A.cdp);
  try {
    await resetState(A.cdp);
    await navigateReady(A.cdp, URL + '?r=' + Date.now());

    // 点击侧边栏入口
    await A.cdp.evaluate(`document.querySelector('.nav-item[data-view="novel"]').click()`);
    await waitFor(A.cdp, `document.querySelectorAll('.novel-card').length === 6`, 8000);
    ck.ok(await A.cdp.evaluate(`currentView === 'novel'`), '点击后进入 novel 视图');
    ck.ok(await A.cdp.evaluate(`document.querySelector('#viewTitle').textContent === '小说书源'`), '标题正确');
    ck.ok(await A.cdp.evaluate(`location.hash === '#novel'`), 'hash 同步为 #novel');
    const urls = await A.cdp.evaluate(`[...document.querySelectorAll('.novel-card')].map((c)=>c.dataset.url)`);
    ck.ok(urls.length === 6 && urls.every((u) => /^https?:\/\//.test(u)), '渲染 6 张卡片且 URL 均在');
    ck.ok(await A.cdp.evaluate(`document.querySelectorAll('.novel-card [data-copy]').length === 12`), '每张卡片有复制地址/一键导入两个按钮');

    // 复制按钮：打桩 copyText 捕获实际传入的文本
    const copyResult = await A.cdp.evaluate(`(async () => {
      const orig = window.copyText;
      let captured = '';
      window.copyText = async (t) => { captured = t; return true; };
      const card = document.querySelector('.novel-card');
      card.querySelector('[data-copy="url"]').click();
      await new Promise((r) => setTimeout(r, 80));
      const urlText = captured;
      captured = '';
      card.querySelector('[data-copy="scheme"]').click();
      await new Promise((r) => setTimeout(r, 80));
      const schemeText = captured;
      window.copyText = orig;
      return { urlText, schemeText, expected: card.dataset.url, expectedScheme: card.dataset.scheme };
    })()`);
    ck.ok(copyResult.urlText === copyResult.expected, '复制地址按钮传入正确 URL');
    ck.ok(copyResult.schemeText === copyResult.expectedScheme, '一键导入按钮传入正确 scheme');

    // 深链：刷新后仍停留在书源页
    await navigateReady(A.cdp, URL + '#novel');
    await waitFor(A.cdp, `currentView === 'novel' && document.querySelectorAll('.novel-card').length === 6`, 8000);
    ck.ok(await A.cdp.evaluate(`currentView === 'novel'`), '#novel 深链直达书源页');

    // 恢复：从书源页切到搜索再刷新，应回搜索（不丢导航）
    await A.cdp.evaluate(`document.querySelector('.nav-item[data-view="search"]').click()`);
    await waitFor(A.cdp, `currentView === 'search'`, 5000);
    await reloadReady(A.cdp);
    await waitFor(A.cdp, `window.__initDone === true`, 8000);
    ck.ok(await A.cdp.evaluate(`currentView === 'search'`), '切回搜索并刷新后恢复搜索视图');

    ck.ok(errs.filter((e) => /exception/.test(e)).length === 0, '无 JS 异常', errs.slice(0, 2).join(' | '));
  } finally {
    await closeTarget(A.target.id);
  }
  process.exit(ck.report() ? 0 : 1);
})();
