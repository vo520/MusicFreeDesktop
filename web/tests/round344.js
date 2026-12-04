/* 第344轮：设置项的取值范围定义（值域常量） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第344轮 设置值域');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/const PLAY_ERROR_MODES = \["auto", "pause", "skip"\]/.test(app), '播放失败模式值域');
  ck.ok(/const QUALITY_FALLBACK_MODES = \["lower", "higher", "skip"\]/.test(app), '音质回退值域');
  ck.ok(/const CLICK_MODES = \["normal", "replace"\]/.test(app), '点击模式值域');
  // 加载时也要按值域校验（坏持久化值要回落默认值）
  ck.ok(/PLAY_ERROR_MODES\.includes\(loadJSON/.test(app), '播放失败模式加载时校验');
  ck.ok(/\["list", "artist", "album"\]\.includes\(loadJSON/.test(app), '本地视图加载时校验');
  ck.ok(/ACCENTS\.some\(\(a\) => a\.id === accent\)/.test(app), '主题色加载时校验');
  ck.ok(/loadJSON\("mf_list_view", "card"\) === "table" \? "table" : "card"/.test(app), '列表视图加载时校验');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
