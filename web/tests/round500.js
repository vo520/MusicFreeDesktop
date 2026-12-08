/* round500: 默认「替换队列」点击模式的状态清理 + 右键菜单焦点环验证 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round500 replace-mode');

  const r = await cdp.evaluate(`(() => {
    clickMusicList = 'replace';
    const mk = (ids) => ids.map((id) => ({ id, title: id, artist: 'x', platform: 'p' }));
    setCurrentList(mk(['A','B','C']));
    window.__songs = mk(['X','Y']);
    shuffleHistory = [1];
    queueSelection = new Set([1]);
    lastQueueSelected = 1;
    selectedRows = new Set([1]);
    lastSelectedRow = 1;
    const realPlayIndex = playIndex;
    playIndex = (i) => { window.__last = i; };
    try { playSongFromRow(0); }
    finally { playIndex = realPlayIndex; }
    return {
      order: playlist.map((s) => s.id).join(''),
      hist: shuffleHistory.slice(),
      queue: [...queueSelection],
      qAnchor: lastQueueSelected,
      rows: [...selectedRows],
      rAnchor: lastSelectedRow,
      last: window.__last,
    };
  })()`);

  ck.ok(r.order === 'XY', `队列替换为新列表（${r.order}）`);
  ck.ok(r.last === 0, `播放目标索引正确（${r.last}）`);
  ck.ok(JSON.stringify(r.hist) === '[]', `随机历史随队列替换清空（${JSON.stringify(r.hist)}）`);
  ck.ok(JSON.stringify(r.queue) === '[]', `队列多选清空（${JSON.stringify(r.queue)}）`);
  ck.ok(r.qAnchor === -1, `队列锚点复位（${r.qAnchor}）`);
  ck.ok(JSON.stringify(r.rows) === '[]', `列表多选清空（${JSON.stringify(r.rows)}）`);
  ck.ok(r.rAnchor === -1, `列表锚点复位（${r.rAnchor}）`);

  const focus = await cdp.evaluate(`(() => {
    showContextMenu(120, 120, { id: 'z', title: 'Z' });
    const item = document.querySelector('#ctxMenu .ctx-item');
    if (!item) return { ok: false, reason: 'no item' };
    item.focus();
    const cs = getComputedStyle(item);
    const out = { ok: true, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth,
      matches: item.matches(':focus-visible') };
    hideContextMenu();
    return out;
  })()`);
  ck.ok(focus.ok === true, '右键菜单项可聚焦', focus.reason || '');
  ck.ok(focus.outlineStyle !== 'none' && focus.outlineWidth !== '0px',
    `键盘焦点有可见轮廓（${focus.outlineStyle} ${focus.outlineWidth}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
