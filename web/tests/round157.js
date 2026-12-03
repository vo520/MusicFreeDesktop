/* 第161轮：源站限流键不能信任客户端伪造的转发头 */
'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Checks } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const PORT = Number(new URL(process.env.MF_URL || 'http://127.0.0.1:8080').port || 8080);
const HOST = new URL(process.env.MF_URL || 'http://127.0.0.1:8080').hostname;

// 从指定源地址发一批请求，返回 200/429 计数
const agent = new http.Agent({ keepAlive: true, maxSockets: 32 });
function burst(sourceAddress, xff, n) {
  return new Promise((resolve) => {
    let ok = 0, limited = 0, other = 0, done = 0;
    const headers = xff ? { 'X-Forwarded-For': xff } : {};
    for (let i = 0; i < n; i++) {
      const opts = { host: sourceAddress || HOST, port: PORT, path: '/api/version', headers, agent };
      if (sourceAddress) opts.localAddress = sourceAddress;
      http.get(opts, (r) => {
        r.resume();
        if (r.statusCode === 200) ok++;
        else if (r.statusCode === 429) limited++;
        else other++;
        if (++done === n) resolve({ ok, limited, other });
      }).on('error', () => {
        other++;
        if (++done === n) resolve({ ok, limited, other });
      });
    }
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 找本机非回环 IPv4（模拟局域网直连的来源）
function lanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal && a.address !== '127.0.0.1') return a.address;
    }
  }
  return null;
}

(async () => {
  const ck = new Checks('第161轮 源站限流键与伪造转发头');

  // 1) 静态：限流键必须参考 socket.remoteAddress，且只有在可信来源才采纳转发头
  const ipBlock = SERVER.slice(SERVER.indexOf('const rateLimit = new Map()'), SERVER.indexOf('const rateLimit = new Map()') + 2600);
  ck.ok(/remoteAddress/.test(ipBlock), '限流键参考 socket.remoteAddress');
  ck.ok(/loopback|127\.0\.0\.1|::1|trusted/i.test(ipBlock), '区分可信代理来源');
  ck.ok(/x-forwarded-for/.test(ipBlock), '仍保留转发头读取（可信代理场景）');

  const lan = lanIp();
  ck.ok(!!lan, '找到本机非回环地址', String(lan));
  if (!lan) return process.exit(ck.report() ? 0 : 1);

  // 2) 从局域网地址直连：换 XFF 不能换桶（修复前会绕过）
  await sleep(1200); // 等限流窗口归零
  const first = await burst(lan, 'spoof-161-a', 100);
  ck.ok(first.limited > 0, '同一来源高频请求触发限流', JSON.stringify(first));

  const second = await burst(lan, 'spoof-161-b', 20);
  ck.ok(second.limited > 0, '换伪造 XFF 仍命中同一限流桶', JSON.stringify(second));

  // 3) 回环来源（可信代理）仍按 CF 头分桶：公网 Cloudflare 场景不能被破坏
  const viaProxy = await burst(null, null, 5);
  ck.ok(viaProxy.ok === 5, '回环来源基础请求放行', JSON.stringify(viaProxy));
  const cfA = await httpGetWithHeader('cf-connecting-ip', '161.10.10.10', 8);
  const cfB = await httpGetWithHeader('cf-connecting-ip', '161.20.20.20', 8);
  ck.ok(cfA.ok === 8 && cfB.ok === 8, '不同 CF 客户端 IP 各自独立分桶', `${JSON.stringify(cfA)} ${JSON.stringify(cfB)}`);

  process.exit(ck.report() ? 0 : 1);
})();

function httpGetWithHeader(name, value, n) {
  return new Promise((resolve) => {
    let ok = 0, limited = 0, other = 0, done = 0;
    for (let i = 0; i < n; i++) {
      http.get({ host: HOST, port: PORT, path: '/api/version', headers: { [name]: value } }, (r) => {
        r.resume();
        if (r.statusCode === 200) ok++;
        else if (r.statusCode === 429) limited++;
        else other++;
        if (++done === n) resolve({ ok, limited, other });
      }).on('error', () => {
        other++;
        if (++done === n) resolve({ ok, limited, other });
      });
    }
  });
}
