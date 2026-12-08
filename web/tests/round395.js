/* 第395轮：在线听书（内置可播有声书 + 点击直播） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState, sleep } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第395轮 在线听书');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // ── 静态断言 ─────────────────────────────────────────
  ck.ok(/app\.get\("\/api\/novel\/audiobooks"/.test(server), '服务端有听书书目接口');
  ck.ok(/const AUDIOBOOK_PLATFORM = "Internet Archive"/.test(server), '音源限定为实测可播的 Internet Archive');
  ck.ok(/async function playAudiobook\(/.test(app), '前端有听书直播函数');
  ck.ok(/onlySources: \[platform\]/.test(app), '直播只覆盖本轮音源，不改用户配置');
  ck.ok(/opts\.autoplay/.test(app) && /playIndex\(first\)/.test(app), '搜到结果自动播第一条');
  ck.ok(/class="audiobook-pick"/.test(app), '听书页渲染内置书目按钮');
  ck.ok(/api\("\/api\/novel\/audiobooks"/.test(app), '书目接口走统一 api() 通道');

  // ── 接口直测 ─────────────────────────────────────────
  const res = await fetch(URL.replace(/\/$/, '') + '/api/novel/audiobooks', { cache: 'no-store' });
  ck.ok(res.status === 200, `书目接口 HTTP 200（实际 ${res.status}）`);
  const body = await res.json();
  ck.ok(body.platform === 'Internet Archive', `返回可播音源（实际 ${body.platform}）`);
  ck.ok(Array.isArray(body.picks) && body.picks.length >= 3, `返回至少 3 本（实际 ${body.picks && body.picks.length}）`);
  ck.ok(body.picks.every((p) => p && p.keyword && p.label), '每本都有 keyword 与 label');

  // ── 浏览器：渲染 + 点击直播 ──────────────────────────
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL.replace(/\/$/, '') + '/#novel');
    await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('.audiobook-pick').length > 0`, 15000);
    const n = await cdp.evaluate(`document.querySelectorAll('.audiobook-pick').length`);
    ck.ok(n === body.picks.length, `听书页渲染 ${n} 张书卡`);

    // 用户选的音源不能被听书页改掉
    await cdp.evaluate(`(() => { window.__beforeSources = JSON.stringify([...enabledSources].sort()); })()`);
    await cdp.evaluate(`document.querySelector('.audiobook-pick').click()`);
    await waitFor(cdp, `audio && audio.currentSrc && audio.readyState >= 2`, 25000).catch(() => {});
    const st = await cdp.evaluate(`(() => ({
      src: audio.currentSrc || '',
      paused: audio.paused,
      time: audio.currentTime,
      ready: audio.readyState,
      err: audio.error && audio.error.message,
      view: currentView,
      kw: document.querySelector('#searchInput').value,
      sources: JSON.stringify([...enabledSources].sort()),
      before: window.__beforeSources,
    }))()`);
    ck.ok(st.view === 'search', '点击后切到搜索视图展示结果', st.view);
    ck.ok(st.kw === body.picks[0].keyword, '搜索框填入对应关键词', st.kw);
    ck.ok(/api\/proxy/.test(st.src), '播放走本站代理（同源可播）', st.src.slice(0, 100));
    ck.ok(st.ready >= 2 && !st.err, '音频可播放、无解码错误', `ready=${st.ready} err=${st.err}`);
    ck.ok(!st.paused, '自动开始播放');
    await sleep(2500);
    const t2 = await cdp.evaluate(`audio.currentTime`);
    ck.ok(t2 > st.time, `进度条持续走动（${st.time.toFixed(1)} → ${t2.toFixed(1)}）`);
    ck.ok(st.sources === st.before, '用户自己的音源选择未被修改');

    const realErrors = errs.filter((e) => !/favicon|net::ERR_ABORTED/.test(String(e)));
    ck.ok(realErrors.length === 0, `无页面错误（${realErrors.length}）`, realErrors.slice(0, 2).join(' | '));
  } finally {
    await closeTarget(target);
  }
  // 不显式退出的话，残留的播放器/BroadcastChannel 句柄会让 node 一直挂着 ——
  // 断言全过但进程超时被 kill，回归里被记成失败（rc=124）。
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
