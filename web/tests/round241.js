/* 第241轮：搜索分组的多 song-list 结构仍存在（修复的前提） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第241轮 多分组结构');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 搜索结果与最新歌曲都是「每组一个 .song-list」
  ck.ok(/<div class="song-list" id="\$\{gid\}"/.test(app), '搜索分组各自有 .song-list');
  ck.ok(/const gid = `grp-\$\{gi\}`/.test(app), '分组 id 由序号生成');
  ck.ok(/setCurrentList\(groups\.flatMap/.test(app), '搜索结果 setCurrentList 用扁平合并');
  // 分组内 data-i 是全局累加的切片
  ck.ok(/g\.data\.map\(\(s\) => songRow\(s, idx\+\+\)\)/.test(app), '组内 data-i 全局累加');
  // 最新歌曲分组
  ck.ok(/<div class="song-list">\$\{rows\}<\/div>/.test(app), '最新歌曲也有分组列表');
  // renumberAfterSort 必须接受 list 参数
  const s = app.indexOf('function renumberAfterSort(');
  const seg = app.slice(s, s + 200);
  ck.ok(/renumberAfterSort\(sortedList\)/.test(seg), 'renumberAfterSort 接受被排序的 list');
  ck.ok(/renumberAfterSort\(list\);/.test(app), '调用点传入 list');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
