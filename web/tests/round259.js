/* 第259轮：setCurrentList 替换队列时必须清多选 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第259轮 换列表清多选');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function setCurrentList(songs)');
  const seg = app.slice(s, s + 1200);
  ck.ok(/clearQueueSelection\(\)/.test(seg), 'setCurrentList 清空队列多选');
  // 现在先过滤脏数据再赋值：`const next = (Array.isArray(songs) ? songs : []).filter(...)` → `playlist = next`
  ck.ok(/\(Array\.isArray\(songs\) \? songs : \[\]\)/.test(seg), '入参做了数组与脏数据校验');
  ck.ok(/playlist = next;/.test(seg), '队列被整体替换');
  // clearQueueSelection 必须同时清锚点
  const cs = app.slice(app.indexOf('function clearQueueSelection()'), app.indexOf('function clearQueueSelection()') + 200);
  ck.ok(/queueSelection = new Set\(\)/.test(cs), '清空选区');
  ck.ok(/lastQueueSelected = -1/.test(cs), '清空锚点');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
