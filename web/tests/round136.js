/* 第140轮：隐藏列的表头与行轨道对齐 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第140轮 隐藏列轨道对齐');
  // 默认 9 轨道（# / 缩略图 / 标题 / 歌手 / 专辑 / 时长 / 音源 / 操作 / 播放提示）
  const trackCount = (re) => {
    const m = CSS.match(re);
    if (!m) return -1;
    const cols = m[0].match(/grid-template-columns:([^;]+);/);
    if (!cols) return -1;
    // minmax(a, b) 里含空格，不能按空格拆：先把 minmax(...) 折叠成占位符
    const t = cols[1].replace(/minmax\([^)]*\)/g, 'M').trim();
    return t.split(/\s+/).length;
  };
  ck.ok(trackCount(/\.song-table-head \{[^}]*\}/) === 9, '默认表头 9 轨道', String(trackCount(/\.song-table-head \{[^}]*\}/)));
  ck.ok(trackCount(/\.song-list\.table-mode \.song-row \{[^}]*\}/) === 9, '默认行 9 轨道', String(trackCount(/\.song-list\.table-mode \.song-row \{[^}]*\}/)));
  ck.ok(trackCount(/\.song-table-head\.hide-duration,\s*\.song-list\.table-mode\.hide-duration \.song-row \{[^}]*\}/) === 8, '隐藏时长后 8 轨道');
  ck.ok(trackCount(/\.song-table-head\.hide-platform,\s*\.song-list\.table-mode\.hide-platform \.song-row \{[^}]*\}/) === 8, '隐藏音源后 8 轨道');
  ck.ok(trackCount(/\.song-table-head\.hide-duration\.hide-platform,\s*\.song-list\.table-mode\.hide-duration\.hide-platform \.song-row \{[^}]*\}/) === 7, '隐藏两列后 7 轨道');
  // 隐藏列规则必须写在「表格窄屏媒体查询」之前，否则同特异性会覆盖窄屏轨道定义
  const hideIdx = CSS.indexOf('.song-table-head.hide-duration,');
  const mediaIdx = CSS.indexOf('@media (max-width: 720px) {\n  /* 窄屏表格放不下');
  ck.ok(hideIdx > 0 && mediaIdx > 0 && hideIdx < mediaIdx, '隐藏列规则排在表格窄屏媒体查询之前', `${hideIdx} vs ${mediaIdx}`);

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`localStorage.setItem('mf_favorites', JSON.stringify([
      { title:'甲', artist:'歌手甲', id:'a1', platform:'Z·网易云', duration:210, album:'专辑甲' },
      { title:'乙', artist:'歌手乙', id:'b2', platform:'Z·哔哩哔哩', duration:180, album:'专辑乙' },
    ]))`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await cdp.evaluate(`switchView('favorites')`);
    await sleep(200);
    // 走真实切换路径：行结构随视图模式重建，手改 listViewMode 不会加表格列
    await cdp.evaluate(`(() => { if (listViewMode !== 'table') toggleListView(); })()`);
    await sleep(300);

    // 表头与行必须逐列对齐：每个可见表头单元的 left 应与对应行单元的 left 相同
    const align = async (label) => {
      const r = await cdp.evaluate(`JSON.stringify((() => {
        const head = document.querySelector('.song-table-head');
        const row = document.querySelector('.song-list.table-mode .song-row');
        if (!head || !row) return 'NONE';
        const hcs = getComputedStyle(head).gridTemplateColumns.split(' ').map(parseFloat);
        const rcs = getComputedStyle(row).gridTemplateColumns.split(' ').map(parseFloat);
        const hc = [...head.children].filter(c => getComputedStyle(c).display !== 'none');
        const rc = [...row.children].filter(c => getComputedStyle(c).display !== 'none');
        const hl = hc.map(c => Math.round(c.getBoundingClientRect().left));
        const rl = rc.map(c => Math.round(c.getBoundingClientRect().left));
        return { hTrack: hcs.length, rTrack: rcs.length, hCells: hl.length, rCells: rl.length, hl, rl,
                 headIdx: hc.map(c=>c.textContent.trim().slice(0,4)), rowIdx: rc.map(c=>c.className.split(' ')[0] || c.tagName) };
      })())`);
      const a = JSON.parse(r);
      ck.ok(a.hTrack === a.rTrack, `${label} 表头与行轨道数一致`, r);
      ck.ok(a.hCells === a.rCells, `${label} 可见单元数一致`, r);
      const same = a.hl.length === a.rl.length && a.hl.every((v, i) => Math.abs(v - a.rl[i]) <= 2);
      ck.ok(same, `${label} 逐列 left 对齐`, r);
      return a;
    };

    await align('默认');
    await cdp.evaluate(`hiddenCols = ['platform']; applyHiddenCols();`);
    await sleep(150);
    await align('隐藏音源');
    await cdp.evaluate(`hiddenCols = ['duration']; applyHiddenCols();`);
    await sleep(150);
    await align('隐藏时长');
    await cdp.evaluate(`hiddenCols = ['duration','platform']; applyHiddenCols();`);
    await sleep(150);
    await align('隐藏两列');

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
