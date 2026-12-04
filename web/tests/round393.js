/* 第393轮：歌单跨标签页同步 + 备份白名单补齐音源顺序 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第393轮 跨标签页歌单同步与备份');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // ── 静态：备份白名单 ─────────────────────────────────
  const backup = app.slice(app.indexOf('const BACKUP_KEYS'), app.indexOf('function renderSettings'));
  ck.ok(/"mf_plugin_order"/.test(backup.slice(0, backup.indexOf('function exportBackup'))),
    '备份白名单包含 mf_plugin_order（音源拖拽顺序）');
  const shape = backup.slice(backup.indexOf('const BACKUP_SHAPE'), backup.indexOf('const skipped'));
  ck.ok(/"mf_plugin_order"/.test(shape), '备份形状校验把 mf_plugin_order 当数组');

  // ── 静态：storage 同步的四个缺口 ──────────────────────
  const listener = app.slice(app.indexOf('window.addEventListener("storage"'), app.indexOf('// ── 未捕获错误兜底'));
  ck.ok(/case "mf_sheets":[\s\S]{0,220}localSheets = loadArrJSON\("mf_sheets"\)/.test(listener),
    'mf_sheets 变化会重新读取本地歌单');
  ck.ok(/case "mf_starred_sheets":[\s\S]{0,160}starredSheets = loadArrJSON\("mf_starred_sheets"\)/.test(listener),
    'mf_starred_sheets 变化会重新读取收藏歌单');
  ck.ok(/case "mf_downloads":[\s\S]{0,220}refreshDownloadMarks\(\)/.test(listener),
    'mf_downloads 变化会刷新行内下载标记');
  ck.ok(/case "mf_accent":[\s\S]{0,220}if \(next !== accent\) applyAccent\(next\)/.test(listener),
    'mf_accent 同步有变化守卫（避免两标签页无限互推）');

  // ── 静态：写前重新读，防 read-modify-write 丢数据 ───────
  ck.ok(/function reloadSheetsFromStorage\(\)[\s\S]{0,160}localSheets = loadArrJSON[\s\S]{0,120}starredSheets = loadArrJSON/.test(app),
    '有统一的歌单写前重读函数');
  for (const fn of ['newSheet', 'addSongsToSheet', 'removeFromSheet', 'starOnlineSheet', 'unstarSheet', 'renameSheetById', 'deleteSheetById']) {
    const start = app.indexOf(`function ${fn}(`);
    const body = app.slice(start, start + 900);
    ck.ok(/reloadSheetsFromStorage\(\)/.test(body), `${fn} 写前重新读取存储`);
  }
  const rename = app.slice(app.indexOf('function renameSheetById('), app.indexOf('function deleteSheetById('));
  ck.ok(/const target = findSheet\(id\);[\s\S]{0,240}target\.title = v/.test(rename),
    '重命名在确认时按 id 重新取歌单（不用弹窗打开时的旧引用）');

  // ── 浏览器：两个标签页 ────────────────────────────────
  const A = await openPage(URL);
  let B = null;
  const errsA = collectErrors(A.cdp);
  let errsB = null;
  try {
    await resetState(A.cdp);
    await navigateReady(A.cdp, URL + '?r=' + Date.now());

    // 准备一张初始歌单，并让 A 的内存状态从存储重新加载
    await A.cdp.evaluate(`(() => {
      localStorage.setItem('mf_sheets', JSON.stringify([{ id:'s-base', title:'原始歌单', songs:[], createdAt:1 }]));
    })()`);
    await navigateReady(A.cdp, URL + '?r=' + Date.now());
    await waitFor(A.cdp, `localSheets.length === 1 && localSheets[0].id === 's-base'`, 5000);

    B = await openPage(URL + '?b=' + Date.now());
    errsB = collectErrors(B.cdp);
    await waitFor(B.cdp, `window.__initDone === true && localSheets.length === 1`, 8000);

    // A 新建歌单 → B 应通过 storage 事件同步到内存状态与侧栏树
    const added = await A.cdp.evaluate(`(() => {
      const s = newSheet('跨标签页新增');
      return s.id;
    })()`);
    const synced = await waitFor(B.cdp,
      `localSheets.some((s) => s.title === '跨标签页新增')`, 6000);
    ck.ok(!!added, 'A 页新建歌单成功');
    ck.ok(synced, 'B 页通过 storage 事件同步到新歌单', await B.cdp.evaluate(`JSON.stringify(localSheets.map((s)=>s.title))`));
    const treeTitles = await B.cdp.evaluate(`[...document.querySelectorAll('#sheetList .tree-name')].map((e)=>e.textContent||'').join('|')`);
    ck.ok(/跨标签页新增/.test(treeTitles), 'B 页侧栏树同步出现新歌单', treeTitles.slice(0, 160));

    // B 加歌：写前重读保证 A 刚建的歌单不会被旧数组覆盖
    const stored = await B.cdp.evaluate(`(() => {
      addSongsToSheet('${added}', [{ platform:'test', id:'x1', title:'测试歌', artist:'甲' }]);
      return JSON.parse(localStorage.getItem('mf_sheets'));
    })()`);
    ck.ok(Array.isArray(stored) && stored.length === 2, 'B 页写回后两张歌单都还在', JSON.stringify(stored && stored.map((s) => s.title)));
    const base = stored && stored.find((s) => s.id === 's-base');
    const fresh = stored && stored.find((s) => s.id === added);
    ck.ok(!!base && !!fresh && fresh.songs.length === 1, '新歌单的歌曲写入成功且未覆盖原歌单');

    // 反向同步：A 页也应看到 B 加的歌（storage 事件）
    const back = await waitFor(A.cdp,
      `localSheets.some((s) => s.id === '${added}' && s.songs.length === 1)`, 6000);
    ck.ok(back, 'A 页反向同步到 B 页新增的歌曲');

    // 强调色互推保护：静态已断言守卫，这里验证不会因 storage 事件导致页面异常
    ck.ok((errsA.filter((e) => /exception/.test(e)).length === 0), 'A 页无 JS 异常', errsA.slice(0, 2).join(' | '));
    ck.ok((errsB.filter((e) => /exception/.test(e)).length === 0), 'B 页无 JS 异常', errsB.slice(0, 2).join(' | '));
  } finally {
    if (B) await closeTarget(B.target.id);
    await closeTarget(A.target.id);
  }
  process.exit(ck.report() ? 0 : 1);
})();
