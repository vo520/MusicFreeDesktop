/* 第193轮：probeAudioSize 不把上游错误页当音频大小 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const start = src.indexOf('function probeAudioSize(');
const end = src.indexOf('\n/**', start + 10);
if (start < 0 || end < 0) throw new Error('未找到 probeAudioSize 函数');
const fnSrc = src.slice(start, end);

function runProbe(status, headers) {
  const ctx = {
    URL,
    setImmediate,
    isPrivateAddress: () => false,
    isAllowedProxyHost: () => true,
    safeLookup: (h, o, cb) => cb(null, '1.2.3.4', 4),
    http: {
      request(urlObj, opts, cb) {
        const response = new EventEmitter();
        response.statusCode = status;
        response.headers = headers;
        response.resume = () => setImmediate(() => response.emit('end'));
        setImmediate(() => cb(response));
        return { setTimeout() {}, on() {}, end() {} };
      },
    },
    https: { request() { throw new Error('unexpected https'); } },
  };
  vm.runInNewContext(fnSrc + '\nthis.probeAudioSize = probeAudioSize;', ctx);
  return ctx.probeAudioSize('http://cdn.example.test/a.mp3', {});
}

(async () => {
  const ck = new Checks('第193轮 音频大小探测边界');
  ck.ok(await runProbe(403, { 'content-length': '128' }) === null, '403 错误页不被当成 128 字节音频');
  ck.ok(await runProbe(404, { 'content-length': '64' }) === null, '404 错误页不被当成音频');
  ck.ok(await runProbe(500, { 'content-length': '256' }) === null, '500 错误页不被当成音频');
  ck.ok(await runProbe(200, { 'content-length': '123456' }) === 123456, '正常 200 仍取 Content-Length');
  ck.ok(await runProbe(206, { 'content-length': '16', 'content-range': 'bytes 0-15/654321' }) === 654321, '206 仍取 Content-Range 总量');
  ck.ok(await runProbe(200, {}) === null, '无长度头返回 null');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
