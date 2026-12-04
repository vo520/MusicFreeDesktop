/* 第334轮：老收藏数据（无 album 字段）不能因此「消失」 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第334轮 老收藏数据兼容');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function favKey(');
  let d = 0, e = -1;
  for (let i = app.indexOf('{', s); i < app.length; i++) {
    if (app[i] === '{') d++;
    else if (app[i] === '}') { d--; if (d === 0) { e = i + 1; break; } }
  }
  const ctx = { console };
  vm.runInNewContext(app.slice(s, e) + '\nglobalThis.favKey = favKey;', ctx);
  const K = ctx.favKey;
  // 老收藏记录（修复前存的，没有 album 字段）
  const old = { platform:'P', id:'1', title:'T', artist:'A', artwork:'' };
  ck.ok(K(old) === 'P::1', '老记录（有 id）key 不变');
  // 老的无 id 记录（没有 album）
  const oldNoId = { platform:'P', title:'T', artist:'A', artwork:'' };
  const newNoId = { platform:'P', title:'T', artist:'A', album:'X', artwork:'' };
  ck.ok(K(oldNoId) === K(newNoId), '老的无 id 记录与新记录 key 相同（不会消失）');
  // 反向：album 不再参与 key，所以老数据不会因为新增 album 而变键
  ck.ok(K(oldNoId).split('|').length === 2, 'key 恰有一个分隔符（title|artist）', K(oldNoId));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
