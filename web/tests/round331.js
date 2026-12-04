/* 第331轮：favKey 兜底规则必须与 sameSong 一致（title + artist，不含 album） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第331轮 favKey 与 sameSong 一致');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 抽取两个函数
  const fs1 = app.indexOf('function favKey(');
  let d = 0, e1 = -1;
  for (let i = app.indexOf('{', fs1); i < app.length; i++) {
    if (app[i] === '{') d++;
    else if (app[i] === '}') { d--; if (d === 0) { e1 = i + 1; break; } }
  }
  const ss = app.indexOf('function sameSong(');
  let d2 = 0, e2 = -1;
  for (let i = app.indexOf('{', ss); i < app.length; i++) {
    if (app[i] === '{') d2++;
    else if (app[i] === '}') { d2--; if (d2 === 0) { e2 = i + 1; break; } }
  }
  const ctx = { console };
  vm.runInNewContext(app.slice(fs1, e1) + '\n' + app.slice(ss, e2) + '\nglobalThis.favKey = favKey;globalThis.sameSong = sameSong;', ctx);
  const K = ctx.favKey, S = ctx.sameSong;

  // 有 id：两个函数都按 id 判定
  const a = { platform:'P', id:'1', title:'T', artist:'A', album:'Al' };
  ck.ok(K(a) === 'P::1', '有 id 时 key 用 id');
  ck.ok(S(a, { platform:'P', id:'1', title:'别的', artist:'别的' }) === true, '有 id 时按 id 判同');

  // 无 id：favKey 只能用 title+artist，且不含 album
  const noId = { platform:'P', title:'T', artist:'A', album:'Al' };
  ck.ok(K(noId) === 'P::name:T|A', '无 id 时 key 只含 title+artist', K(noId));
  ck.ok(!K(noId).includes('Al'), 'key 不含 album');
  // 同名同歌手不同专辑 → 同一个 key（与 sameSong 一致）
  const noId2 = { platform:'P', title:'T', artist:'A', album:'另一个专辑' };
  ck.ok(K(noId) === K(noId2), '不同专辑的同名同歌手算出同一个 key');
  ck.ok(S(noId, noId2) === true, 'sameSong 判定为同一首');
  // 一致性：无 id 时 favKey 相同 ⟺ sameSong 为真
  ck.ok((K(noId) === K(noId2)) === S(noId, noId2), '两个函数判定一致');
  // 有 id 与无 id → 判为不同
  ck.ok(S(a, noId) === false, '一有 id 一无 id 判为不同');
  ck.ok(K(a) !== K(noId), 'key 也不同');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
