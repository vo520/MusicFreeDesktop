/* 第323轮：观察器的守卫（不能重复触发、不能误触发） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第323轮 观察器守卫');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function bindAutoLoadMore(');
  const seg = app.slice(s, s + 1800);
  // 前置条件守卫
  ck.ok(/if \(!autoLoadMore \|\| currentView !== "search"\) return;/.test(seg), '非搜索视图不观察');
  ck.ok(/if \(!st \|\| st\.loading\) return;/.test(seg), '加载中不观察');
  ck.ok(/if \(!btn\) return;/.test(seg), '没有按钮不观察');
  // 回调内的守卫（观察器触发时状态可能已变）
  const cb = seg.slice(seg.indexOf('new IntersectionObserver'));
  ck.ok(/if \(!cur \|\| cur\.loading\) return;/.test(cb), '回调里检查 loading');
  ck.ok(/if \(!document\.querySelector\(".load-more-btn"\)\) return;/.test(cb), '回调里检查按钮还在');
  // 重新绑定前先断开旧的
  ck.ok(/autoLoadObserver\.disconnect\(\)[\s\S]{0,120}autoLoadObserver = null/.test(seg), '重绑前断开旧观察器');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
