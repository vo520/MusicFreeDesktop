/* 第272轮：主窗口接收桌面歌词 config 时必须走校验（不无条件落盘） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第272轮 config 落盘校验');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('} else if (msg.type === "config") {');
  const seg = app.slice(s, s + 500);
  ck.ok(/sanitizeDlConfig\(msg\.cfg\)/.test(seg), 'config 落盘前经过 sanitizeDlConfig');
  ck.ok(!/saveJSON\("mf_dl_config", msg\.cfg \|\| \{\}\)/.test(seg), '不再无条件落盘原始 cfg');

  // 三个消费点都走校验
  ck.ok(/sanitizeDlConfig\(loadJSON\("mf_dl_config"/.test(app), '读取 mf_dl_config 的地方都过校验');
  ck.ok(/desktopLyricLocked[\s\S]{0,120}sanitizeDlConfig/.test(app), 'desktopLyricLocked 走校验');
  ck.ok(/setDesktopLyricLocked[\s\S]{0,200}sanitizeDlConfig/.test(app), 'setDesktopLyricLocked 走校验');
  ck.ok(/syncLyricWindowStyle[\s\S]{0,300}sanitizeDlConfig/.test(app), 'syncLyricWindowStyle 走校验');

  // 桌面歌词窗与主窗的校验规则必须一致（同一份约束）
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const d = dl.slice(dl.indexOf('function sanitizeCfg('), dl.indexOf('function loadCfg('));
  for (const k of ['size', 'font', 'color', 'stroke', 'strokeWidth', 'locked']) {
    ck.ok(d.includes(k + ':'), 'desktop-lyric sanitizeCfg 含 ' + k);
    ck.ok(app.slice(app.indexOf('function sanitizeDlConfig(')).includes(k + ':'), '主窗 sanitizeDlConfig 含 ' + k);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
