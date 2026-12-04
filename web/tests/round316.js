/* 第316轮：本地文件名解析（歌手 - 标题）*/
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第316轮 本地文件名解析');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function parseLocalName(');
  const e = app.indexOf('async function importLocalFiles(', s);
  const src = app.slice(s, e);
  const ctx = { console };
  vm.runInNewContext(src + '\nglobalThis.parseLocalName = parseLocalName;', ctx);
  const f = ctx.parseLocalName;
  ck.ok(f("周杰伦 - 晴天.mp3").artist === "周杰伦", '歌手解析');
  ck.ok(f("周杰伦 - 晴天.mp3").title === "晴天", '标题解析');
  ck.ok(f("A - B - C.flac").title === "B - C", '多个分隔符：标题取后半');
  ck.ok(f("A - B - C.flac").artist === "A", '多个分隔符：歌手取第一段');
  ck.ok(f("noext.mp3").artist === "未知歌手", '无分隔符用默认歌手');
  ck.ok(f("noext.mp3").title === "noext", '无分隔符标题为去掉扩展名');
  ck.ok(f("").title === "", '空名返回空');
  ck.ok(f("歌名.MP3").title === "歌名", '大写扩展名也能去掉');
  ck.ok(f("歌名.mp3.txt").title === "歌名.mp3", '只去掉最后一个扩展名');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
