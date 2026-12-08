/* round504: 队列变更（重排/单删/批量删/清空）后，列表多选索引必须一起迁移 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round504 queue/list selection migration');

  // 1) 队列重排：A 从队首移到队尾，C 的旧下标 2 → 新下标 1
  const reorder = await cdp.evaluate(`(() => {
    const mk = (ids) => ids.map((id) => ({ id, title: id, artist: 'x', platform: 'p' }));
    setCurrentList(mk(['A','B','C','D']));
    shuffleHistory = [2];
    queueSelection = new Set([2]); lastQueueSelected = 2;
    selectedRows = new Set([2]); lastSelectedRow = 2;
    reorderQueue(0, 4);
    return {
      order: playlist.map((s) => s.id).join(''),
      hist: shuffleHistory.slice(),
      queue: [...queueSelection], qAnchor: lastQueueSelected,
      rows: [...selectedRows], rAnchor: lastSelectedRow,
      songs: selectedSongs().map((s) => s.id).join(''),
    };
  })()`);
  ck.ok(reorder.order === 'BCDA', `重排后队列顺序 ${reorder.order}`);
  ck.ok(JSON.stringify(reorder.hist) === '[1]', `随机历史跟随迁移 ${JSON.stringify(reorder.hist)}`);
  ck.ok(JSON.stringify(reorder.queue) === '[1]' && reorder.qAnchor === 1,
    `队列多选与锚点迁移 ${JSON.stringify(reorder.queue)}/${reorder.qAnchor}`);
  ck.ok(JSON.stringify(reorder.rows) === '[1]' && reorder.rAnchor === 1,
    `列表多选与锚点迁移 ${JSON.stringify(reorder.rows)}/${reorder.rAnchor}`);
  ck.ok(reorder.songs === 'C', `批量操作仍作用于原来选中的 C（实际 ${reorder.songs}）`);

  // 2) 单条移除：删掉 B，C 的旧下标 2 → 新下标 1
  const single = await cdp.evaluate(`(() => {
    const mk = (ids) => ids.map((id) => ({ id, title: id, artist: 'x', platform: 'p' }));
    setCurrentList(mk(['A','B','C','D']));
    shuffleHistory = [2];
    queueSelection = new Set([2]); lastQueueSelected = 2;
    selectedRows = new Set([2]); lastSelectedRow = 2;
    removeFromQueue(1);
    return {
      order: playlist.map((s) => s.id).join(''),
      hist: shuffleHistory.slice(),
      queue: [...queueSelection], qAnchor: lastQueueSelected,
      rows: [...selectedRows], rAnchor: lastSelectedRow,
      songs: selectedSongs().map((s) => s.id).join(''),
    };
  })()`);
  ck.ok(single.order === 'ACD', `单删后队列顺序 ${single.order}`);
  ck.ok(JSON.stringify(single.hist) === '[1]', `随机历史跟随迁移 ${JSON.stringify(single.hist)}`);
  ck.ok(JSON.stringify(single.queue) === '[1]' && single.qAnchor === 1,
    `队列多选与锚点迁移 ${JSON.stringify(single.queue)}/${single.qAnchor}`);
  ck.ok(JSON.stringify(single.rows) === '[1]' && single.rAnchor === 1,
    `列表多选与锚点迁移 ${JSON.stringify(single.rows)}/${single.rAnchor}`);
  ck.ok(single.songs === 'C', `批量操作仍作用于 C（实际 ${single.songs}）`);

  // 3) 批量移除：删 A/C（队列下标 0、2），列表选中的 B/D 从 1/3 → 0/1
  const batch = await cdp.evaluate(`(() => {
    const mk = (ids) => ids.map((id) => ({ id, title: id, artist: 'x', platform: 'p' }));
    setCurrentList(mk(['A','B','C','D']));
    shuffleHistory = [1,3];
    queueSelection = new Set([0,2]); lastQueueSelected = 2;
    selectedRows = new Set([1,3]); lastSelectedRow = 3;
    document.querySelector('#queueBatchRemove').click();
    return {
      order: playlist.map((s) => s.id).join(''),
      hist: shuffleHistory.slice(),
      queue: [...queueSelection], qAnchor: lastQueueSelected,
      rows: [...selectedRows], rAnchor: lastSelectedRow,
      songs: selectedSongs().map((s) => s.id).join(''),
    };
  })()`);
  ck.ok(batch.order === 'BD', `批删后队列顺序 ${batch.order}`);
  ck.ok(JSON.stringify(batch.hist) === '[0,1]', `随机历史跟随迁移 ${JSON.stringify(batch.hist)}`);
  ck.ok(JSON.stringify(batch.queue) === '[]' && batch.qAnchor === -1,
    `队列多选清空 ${JSON.stringify(batch.queue)}/${batch.qAnchor}`);
  ck.ok(JSON.stringify(batch.rows) === '[0,1]' && batch.rAnchor === 1,
    `列表多选与锚点迁移 ${JSON.stringify(batch.rows)}/${batch.rAnchor}`);
  ck.ok(batch.songs === 'BD', `批量操作仍作用于 B/D（实际 ${batch.songs}）`);

  // 4) 清空队列：列表多选也要一并复位，不能留下指向旧队列的锚点
  const cleared = await cdp.evaluate(`(() => {
    const mk = (ids) => ids.map((id) => ({ id, title: id, artist: 'x', platform: 'p' }));
    setCurrentList(mk(['A','B','C']));
    selectedRows = new Set([1]); lastSelectedRow = 1;
    document.querySelector('#queueClear').click();
    return { rows: [...selectedRows], rAnchor: lastSelectedRow, songs: selectedSongs().length };
  })()`);
  ck.ok(JSON.stringify(cleared.rows) === '[]' && cleared.rAnchor === -1,
    `清空队列后列表多选复位 ${JSON.stringify(cleared.rows)}/${cleared.rAnchor}`);
  ck.ok(cleared.songs === 0, '清空队列后无可选歌曲');

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
