/* 第350轮：init 必须清掉已卸载插件的陈旧音源条目 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第350轮 陈旧音源清理');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function init()');
  const seg = app.slice(s, s + 2600);
  ck.ok(/const aliveNames = new Set\(searchable\.map\(\(p\) => p\.name\)\)/.test(seg), '构造存活源名集合');
  ck.ok(/enabledSources = new Set\(\[\.\.\.enabledSources\]\.filter\(\(n\) => aliveNames\.has\(n\)\)\)/.test(seg),
    '清理不存在的条目');
  ck.ok(/saveJSON\("mf_source_choice", \[\.\.\.enabledSources\]\)/.test(seg), '清理后落盘');
  // 清理必须在插件列表加载成功之后（init 抛错时不能清）
  const pluginPos = seg.indexOf('api("/api/plugins"');
  const cleanPos = seg.indexOf('aliveNames');
  ck.ok(pluginPos > 0 && cleanPos > pluginPos, '清理在插件列表加载之后');
  // 类型校验不能丢
  ck.ok(/Array\.isArray\(hasChoice\) \? hasChoice\.filter\(\(x\) => typeof x === "string"\) : \[\]/.test(seg),
    '仍校验 mf_source_choice 是字符串数组');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
