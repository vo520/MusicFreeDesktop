/* 第320轮：自动加载更多必须用 IntersectionObserver（对齐桌面端） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第320轮 自动加载观察器');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function bindAutoLoadMore(');
  const seg = app.slice(s, s + 1800);
  ck.ok(/"IntersectionObserver" in window/.test(seg), '检查 IntersectionObserver 支持');
  ck.ok(/new IntersectionObserver\(/.test(seg), '创建观察器');
  ck.ok(/autoLoadObserver\.observe\(btn\)/.test(seg), '观察底部按钮');
  ck.ok(/e\.isIntersecting/.test(seg), '用 isIntersecting 判断');
  // 渲染后要重新绑定（DOM 重建）
  const r = app.indexOf('function renderSearchResult(');
  const rseg = app.slice(r, r + 9000);
  ck.ok((rseg.match(/bindAutoLoadMore\(\)/g) || []).length >= 2, '两个分支都绑定观察器');
  // 切换视图要断开
  ck.ok(/autoLoadObserver\.disconnect\(\)/.test(app), '断开观察器');
  const sw = app.slice(app.indexOf('function switchView('), app.indexOf('function switchView(') + 900);
  ck.ok(/autoLoadObserver\.disconnect\(\)/.test(sw), '切换视图时断开');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
