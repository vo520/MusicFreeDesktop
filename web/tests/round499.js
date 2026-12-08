/* round499: 删除正在播放的本地歌曲后索引派生状态迁移验证 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round499 local-track-delete');

  const r = await cdp.evaluate(`(async () => {
    const songs = [
      { id: 'L', title: '本地歌', artist: 'x', platform: '本地音乐', _local: true },
      { id: 'A', title: 'A', artist: 'x', platform: 'p' },
      { id: 'B', title: 'B', artist: 'x', platform: 'p' },
    ];
    setCurrentList(songs);
    currentIndex = 0;
    currentSong = songs[0];
    shuffleHistory = [0, 2];
    queueSelection = new Set([0, 2]);
    lastQueueSelected = 2;
    selectedRows = new Set([0, 2]);
    lastSelectedRow = 2;
    // 隔离 IndexedDB 与重绘，只验证索引迁移
    const oldDb = openLocalDb, oldLoad = loadLocalTracks;
    openLocalDb = async () => null;
    loadLocalTracks = async () => {};
    try { await deleteLocalTrack('L'); }
    finally { openLocalDb = oldDb; loadLocalTracks = oldLoad; }
    return {
      order: playlist.map((s) => s.id).join(''),
      hist: shuffleHistory.slice(),
      queue: [...queueSelection],
      qAnchor: lastQueueSelected,
      rows: [...selectedRows],
      rAnchor: lastSelectedRow,
      idx: currentIndex,
    };
  })()`);

  ck.ok(r.order === 'AB', `删除后队列正确（${r.order}）`);
  ck.ok(r.idx === -1, `当前索引复位（${r.idx}）`);
  ck.ok(JSON.stringify(r.hist) === '[1]', `随机历史按身份迁移并丢弃被删项（${JSON.stringify(r.hist)}）`);
  ck.ok(JSON.stringify(r.queue) === '[1]', `队列多选按身份迁移（${JSON.stringify(r.queue)}）`);
  ck.ok(r.qAnchor === 1, `队列锚点跟随（${r.qAnchor}）`);
  ck.ok(JSON.stringify(r.rows) === '[1]', `列表多选按身份迁移（${JSON.stringify(r.rows)}）`);
  ck.ok(r.rAnchor === 1, `列表锚点跟随（${r.rAnchor}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
