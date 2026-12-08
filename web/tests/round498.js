/* round498: 表格排序后多选集合按歌曲身份迁移验证 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round498 sort-selection');

  const base = await cdp.evaluate(`(() => {
    window.__mk = () => ['A','B','C','D'].map((t) => ({ id: t, title: t, artist: 'x', platform: 'p' }));
    window.__sortTo = (order) => {
      setCurrentList(window.__mk());
      const content = document.querySelector('#content');
      content.innerHTML = '<div class="song-list"></div>';
      const list = content.querySelector('.song-list');
      order.forEach((id) => {
        const row = document.createElement('div');
        row.className = 'song-row';
        row._song = { id, title: id, artist: 'x', platform: 'p' };
        list.appendChild(row);
      });
      renumberAfterSort(list);
      return playlist.map((s) => s.id).join('');
    };
    return typeof renumberAfterSort === 'function';
  })()`);
  ck.ok(base === true, '测试前置函数就绪');

  // B 原在索引 1，排序后 C A D B → B 的新索引是 3
  const q = await cdp.evaluate(`(() => {
    const order = window.__sortTo(['C','A','D','B']);
    setCurrentList(window.__mk());
    queueSelection = new Set([1]);
    lastQueueSelected = 1;
    const content = document.querySelector('#content');
    const list = content.querySelector('.song-list');
    renumberAfterSort(list);
    return { order, sel: [...queueSelection], anchor: lastQueueSelected };
  })()`);
  ck.ok(q.order === 'CADB', `排序后顺序正确（${q.order}）`);
  ck.ok(JSON.stringify(q.sel) === '[3]', `队列多选按歌曲迁移到 B 的新位置（${JSON.stringify(q.sel)}）`);
  ck.ok(q.anchor === 3, `队列 Shift 锚点跟随（${q.anchor}）`);

  const r = await cdp.evaluate(`(() => {
    setCurrentList(window.__mk());
    selectedRows = new Set([1]);
    lastSelectedRow = 1;
    const list = document.querySelector('#content .song-list');
    renumberAfterSort(list);
    return { sel: [...selectedRows], anchor: lastSelectedRow };
  })()`);
  ck.ok(JSON.stringify(r.sel) === '[3]', `列表多选按歌曲迁移（${JSON.stringify(r.sel)}）`);
  ck.ok(r.anchor === 3, `列表 Shift 锚点跟随（${r.anchor}）`);

  // 端到端：排序后批量删除应删掉真正选中的 B，而不是旧索引上的 A
  const batch = await cdp.evaluate(`(() => {
    setCurrentList(window.__mk());
    currentIndex = 0;
    queueSelection = new Set([1]);
    lastQueueSelected = 1;
    const list = document.querySelector('#content .song-list');
    renumberAfterSort(list);
    document.querySelector('#queueBatchRemove').click();
    return playlist.map((s) => s.id).join('');
  })()`);
  ck.ok(batch === 'CAD', `排序后批量删除作用于选中的 B（得到 ${batch}，期望 CAD）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
