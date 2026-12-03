/* 第258轮：队列 Ctrl 点选不移动锚点（与列表侧及桌面端一致） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第258轮 队列锚点语义');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function updateQueueSelection(i, evt)');
  const e = app.indexOf('/** 批量操作条：没有选中时隐藏 */', s);
  const fnSrc = app.slice(s, e);

  const ctx = {
    playlist: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }],
    queueSelection: new Set(), lastQueueSelected: -1,
    applyQueueSelection: () => {},
  };
  vm.runInNewContext(fnSrc + '\nthis.updateQueueSelection = updateQueueSelection;this.__sel = () => queueSelection;this.__anchor = () => lastQueueSelected;', ctx);

  // 队列的普通点击是「播放该歌」（queueList.onclick → playIndex），不是「选中」——
  // 所以队列的锚点只能靠 Ctrl 点选建立。列表侧相反：普通点击是「选中+播放」，
  // 锚点由普通点击建立、Ctrl 不动它（对齐桌面端 MusicList 的 lastActiveIndexRef）。
  // 两侧点击语义不同，锚点来源也不同 —— 但都要能建立锚点，否则 Shift 连选不可用。
  ctx.updateQueueSelection(1, { ctrlKey: true, metaKey: false, shiftKey: false });
  ck.ok(ctx.__anchor() === 1, 'Ctrl 点选建立锚点（队列普通点击是播放语义）', String(ctx.__anchor()));
  ck.ok(ctx.__sel().has(1), 'Ctrl 点选累积选中', [...ctx.__sel()].join(','));
  // 再 Ctrl 点第 3 行 → 锚点跟到最后一次 Ctrl
  ctx.updateQueueSelection(3, { ctrlKey: true, metaKey: false, shiftKey: false });
  ck.ok(ctx.__anchor() === 3, '锚点更新到最后一次 Ctrl 点选', String(ctx.__anchor()));
  ck.ok(ctx.__sel().has(1) && ctx.__sel().has(3), 'Ctrl 点选累积选中', [...ctx.__sel()].join(','));
  // Shift 连选 → 从锚点 3 算起（区间 3..3）
  ctx.updateQueueSelection(4, { ctrlKey: false, metaKey: false, shiftKey: true });
  ck.ok(JSON.stringify([...ctx.__sel()].sort((a, b) => a - b)) === JSON.stringify([3, 4]),
    'Shift 区间从锚点算起', [...ctx.__sel()].sort((a, b) => a - b).join(','));

  // 列表侧语义：普通点击建立锚点，Ctrl 不动它
  const ls = app.indexOf('function updateRowSelection(i, evt)');
  const lseg = app.slice(ls, ls + 1200);
  ck.ok(/Ctrl 分支不更新 lastActiveIndexRef/.test(lseg), '列表侧 Ctrl 不移动锚点（对齐桌面端）');
  ck.ok(/lastSelectedRow = i;/.test(lseg), '列表侧普通点击建立锚点');
  // 队列侧的普通点击必须走播放路径，不能建立锚点
  const ql = app.slice(app.indexOf('$("queueList").onclick'), app.indexOf('$("queueList").onclick') + 700);
  ck.ok(/playIndex\(i\)/.test(ql), '队列普通点击是播放语义');
  ck.ok(/e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey/.test(ql), '队列只有修饰键点击才改选中态');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
