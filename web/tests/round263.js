/* 第263轮：队列多选与列表多选是两套独立索引 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第263轮 两套选择器独立');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/let queueSelection = new Set\(\)/.test(app), '队列有独立选区');
  ck.ok(/let selectedRows = new Set\(\)/.test(app), '列表有独立选区');
  ck.ok(/let lastQueueSelected = -1/.test(app), '队列有独立锚点');
  ck.ok(/let lastSelectedRow = -1/.test(app), '列表有独立锚点');
  // 两套不得互相引用
  const qs = app.slice(app.indexOf('function updateQueueSelection'), app.indexOf('/** 批量操作条'));
  ck.ok(!/selectedRows/.test(qs), '队列选区不碰列表选区');
  const rs = app.slice(app.indexOf('function updateRowSelection'), app.indexOf('function selectedSongs'));
  ck.ok(!/queueSelection/.test(rs), '列表选区不碰队列选区');
  // 取选中歌曲各用自己的集合
  ck.ok(/queueSelection/.test(app.slice(app.indexOf('function selectedQueueSongs'), app.indexOf('function toggleQueuePanel'))), '取队列选中用 queueSelection');
  ck.ok(/selectedRows/.test(app.slice(app.indexOf('function selectedSongs'), app.indexOf('// ── 歌曲右键菜单'))), '取列表选中用 selectedRows');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
