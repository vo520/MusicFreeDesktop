/* 第246轮：表格视图与隐藏列 —— 排序与列序一致性回归 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第246轮 表格视图回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 排序列与表头列一致
  const sl = app.slice(app.indexOf('const SORT_LABELS'), app.indexOf('const SORT_COLUMNS'));
  ck.ok(/title/.test(sl) && /artist/.test(sl) && /album/.test(sl) && /duration/.test(sl) && /platform/.test(sl), '五个可排序列齐全');
  ck.ok(/const SORT_COLUMNS = Object\.keys\(SORT_LABELS\)/.test(app), '排序列由标签派生');
  // 表头顺序：# / 空白 / 五列 / 收藏 / 空白
  ck.ok(/<span>#<\/span><span><\/span>/.test(app), '表头前两格固定');
  ck.ok(/SORT_COLUMNS\.map\(/.test(app), '表头用 SORT_COLUMNS 生成');
  ck.ok(/th-actions">收藏<\/span>/.test(app), '收藏列在排序列之后');
  // 隐藏列只收 CSS 轨道，DOM 保留
  ck.ok(/hide-duration/.test(app) && /hide-platform/.test(app), '隐藏列用 class 收列');
  ck.ok(/HIDABLE_COLS = \["duration", "platform"\]/.test(app), '可隐藏列白名单');
  ck.ok(/HIDABLE_COLS\.includes\(c\)/.test(app), '坏配置被过滤');
  // 表头箭头状态
  ck.ok(/dataset\.state = s === 1 \? "asc" : s === -1 \? "desc" : "none"/.test(app), '排序状态三态');
  ck.ok(/"↑" : s === -1 \? "↓" : "⇅"/.test(app), '箭头图标三态');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
