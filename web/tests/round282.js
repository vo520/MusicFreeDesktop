/* 第282轮：前端 api() 的 fetch 必须带超时（AbortController） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第282轮 前端 fetch 超时');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function api(');
  const seg = app.slice(s, s + 2500);
  ck.ok(/new AbortController\(\)/.test(seg), '用 AbortController');
  ck.ok(/setTimeout\(\(\) => ctrl\.abort\(\)/.test(seg), '设置 abort 定时器');
  ck.ok(/signal: ctrl\.signal/.test(seg), '把 signal 传给 fetch');
  ck.ok(/clearTimeout\(timer\)/.test(seg), 'finally 清定时器');
  // 超时值常量
  ck.ok(/const API_TIMEOUT_MS = \d+;/.test(app), '有 API_TIMEOUT_MS 常量');
  const m = app.match(/const API_TIMEOUT_MS = (\d+);/);
  ck.ok(m && +m[1] >= 10000 && +m[1] <= 60000, '超时值在合理区间', m && m[1]);
  // 前端超时必须大于服务端最坏耗时（插件 15s + 代理解析 12s + 探测 8s = 35s），
  // 否则会出现「服务端还在努力、前端已放弃」的误报。
  const serverMax = 15000 + 12000 + 8000;
  ck.ok(m && +m[1] > serverMax, '前端超时大于服务端最坏耗时', (m && +m[1]) + ' > ' + serverMax);
  // 常量声明必须在使用点之前
  const declPos = app.indexOf('const API_TIMEOUT_MS');
  const usePos = app.indexOf('API_TIMEOUT_MS', declPos + 10);
  ck.ok(declPos > 0 && usePos > declPos, '常量在使用点之前声明');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
