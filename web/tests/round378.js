/* 第378轮：媒体详情页（专辑/歌手）的返回与分页（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第378轮 媒体详情回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderAlbumDetail(');
  const seg = app.slice(s, s + 2000);
  ck.ok(/← 返回搜索/.test(seg), '返回搜索');
  ck.ok(/onclick="backToSearch\(\)"/.test(seg), '返回动作');
  ck.ok(/mediaHeaderHtml\(/.test(seg), '用统一的媒体头部');
  ck.ok(/load-more-btn/.test(seg), '有加载更多按钮');
  // 分页状态
  ck.ok(/let albumPaging = null;/.test(app), '有分页状态');
  ck.ok(/pagedEnd\(/.test(app), '用统一的到底判定');
  ck.ok(/freshPagedItems\(/.test(app), '用统一的去重追加');
  // 详情视图登记
  ck.ok(/knownViews = \[/.test(app), '有视图白名单');
  ck.ok(/"album", "artist"/.test(app), '专辑/歌手视图已登记');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
