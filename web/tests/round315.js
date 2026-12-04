/* 第315轮：本地音乐三视图与分组渲染（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第315轮 本地三视图回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/let localViewMode = /.test(app), '有视图模式');
  ck.ok(/\["list", "artist", "album"\]\.includes/.test(app), '三种视图');
  ck.ok(/loadJSON\("mf_local_view"/.test(app), '视图持久化');
  // 分组
  ck.ok(/data-gkey=/.test(app), '分组有 key');
  ck.ok(/localGroupKey/.test(app), '有分组键状态');
  // 排序
  ck.ok(/localTracks\.sort\(\(a, b\) => \(b\.addedAt \|\| 0\) - \(a\.addedAt \|\| 0\)\)/.test(app), '按导入时间倒序');
  // 删除入口
  ck.ok(/deleteLocalTrack/.test(app), '有删除入口');
  ck.ok(/删除/.test(app), '删除有确认文案');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
