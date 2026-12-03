/* 第304轮：超时不影响缓存写入（超时的请求不该被缓存） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第304轮 超时不写缓存');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function api(');
  const seg = app.slice(s, s + 3200);
  // 缓存写入必须在 fetch 成功解析之后
  const writePos = seg.indexOf('cacheWrite(');
  const jsonPos = seg.indexOf('await res.json()');
  ck.ok(writePos > 0, '有 cacheWrite 调用');
  ck.ok(jsonPos > 0 && writePos > jsonPos, '缓存写在解析成功之后');
  // 异常路径不写缓存
  const catchPos = seg.indexOf('catch (e) {');
  ck.ok(catchPos > 0 && catchPos < writePos, '异常处理在写缓存之前');
  // catch 块内部（到下一个同级 } 为止）不该有 cacheWrite
  const afterCatch = seg.slice(catchPos);
  const blockEnd = afterCatch.indexOf('\n  }');
  const catchBlock = afterCatch.slice(0, blockEnd > 0 ? blockEnd : 400);
  ck.ok(!/cacheWrite\(/.test(catchBlock), '异常块内不写缓存');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
