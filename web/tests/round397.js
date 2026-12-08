/* 第397轮：B 站资源与交互 —— 试听误判 / 时长语义 / bvid 兜底 / 插件改动 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const BILI = 'Z·哔哩哔哩';
const PLUGIN_DIR = process.env.MUSICFREE_PLUGIN_DIR ||
  path.join(process.env.HOME || '', 'Library/Application Support/MusicFree/musicfree-plugins');

(async () => {
  const ck = new Checks('第397轮 B站资源与交互');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // ── 静态：服务端的真实时长探测 ──────────────────────────
  ck.ok(/function probeAudioInfo\(/.test(server), '服务端有 probeAudioInfo（一次请求同时拿大小与时长）');
  ck.ok(!/const size = await withTimeout\(probeAudioSize/.test(server), '不再单独发 HEAD 探测（省一半往返）');
  ck.ok(server.includes('/\\.m3u8(\\?|$|#)/i.test(targetUrl)'), 'm3u8 跳过探测（播放列表算不出时长）');
  ck.ok(/fetchInfo\(next, redirects - 1\)/.test(server), '探测跟随重定向（B站 CDN 会 302 换镜像节点）');
  ck.ok(/function parseMp4Duration\(/.test(server), '服务端有 parseMp4Duration');
  ck.ok(/reqHeaders\.Range = "bytes=0-65535"/.test(server), '探测只取文件头 64KB');
  ck.ok(/const probe = await withTimeout\(probeAudioInfo/.test(server), '/api/url 调探测拿大小与时长');
  ck.ok(/const effectiveDuration = realDuration \|\| toSeconds\(song\?\.duration\)/.test(server),
    '真实时长优先，探不到才回退声明时长');
  ck.ok(/judgeTrial\(result\.url, size, effectiveDuration\)/.test(server), '试听判定用有效时长');
  ck.ok(/const candidateDuration = probe\.duration \|\| toSeconds\(c\.song\.duration\)/.test(server),
    '换源候选的试听判定也用真实时长');
  ck.ok(/duration: realDuration \|\| undefined/.test(server), '响应里带回真实时长');

  // ── 静态：MP4 mvhd 解析的字段偏移 ──────────────────────
  const mvd = server.slice(server.indexOf('function parseMp4Duration('), server.indexOf('function parseMp4Duration(') + 2600);
  ck.ok(/timescale = buf\.readUInt32BE\(idx \+ 16\)/.test(mvd), 'v0 timescale 偏移正确（type 起算 +16）');
  ck.ok(/duration = buf\.readUInt32BE\(idx \+ 20\)/.test(mvd), 'v0 duration 偏移正确（type 起算 +20）');
  ck.ok(/seconds < 0\.1 \|\| seconds > 86400/.test(mvd), '解析结果有合理区间校验');
  ck.ok(/buf\.indexOf\("mehd"\)/.test(mvd), '分段 MP4 回退读 mehd（mvhd.duration 恒为 0）');
  ck.ok(/if \(\(\!timescale \|\| \!duration\) && timescale\)/.test(mvd), '仅在 mvhd 无时长时才读 mehd');

  // ── 静态：前端用真实时长覆盖声明时长 ───────────────────
  ck.ok(/function applyRealDuration\(/.test(app), '前端有 applyRealDuration');
  ck.ok(/function refreshVisibleDurations\(/.test(app), '前端有 refreshVisibleDurations');
  ck.ok(/if \(r\.duration && Number\(r\.duration\) > 0\)/.test(app), '播放成功后读服务端返回的真实时长');
  ck.ok(/diff <= 3\) return;/.test(app), '时长差 ≤3 秒不覆盖（避免列表时长抖动）');
  ck.ok(/data-key="\$\{esc\(favKey\(s\)\)\}/.test(app), 'song-row 带 data-key（身份）');
  ck.ok(/if \(row\.dataset\.key !== key\) return;/.test(app), '时长刷新按 data-key 匹配，不靠索引');

  // ── 实测：refreshVisibleDurations 只改目标行（Node 侧）─────
  {
    // eval 在模块作用域里定义的函数不会泄漏到外层 —— 用 new Function 取出来。
    // refreshVisibleDurations 依赖 favKey 与 fmtTime，一并注入。
    const seg = (name) => {
      const i = app.indexOf('function ' + name + '(');
      return app.slice(i, app.indexOf('\n}\n', i) + 3);
    };
    const mkFn = (name, deps) => new Function(
      ...deps, 'return (' + seg(name).replace(/^function \w+/, 'function') + ');'
    );
    const favKey = mkFn('favKey', [])();
    const fmtTime = mkFn('fmtTime', [])();
    const refreshVisibleDurations = mkFn('refreshVisibleDurations', ['favKey', 'fmtTime'])(favKey, fmtTime);
    const rows = [];
    const mkRow = (key, dur) => {
      const row = { dataset: { key, duration: String(dur) }, _cell: { textContent: '' } };
      row.querySelector = (sel) => (sel === '.song-duration' ? row._cell : null);
      rows.push(row);
    };
    global.document = { querySelectorAll: (sel) => (sel === '#content .song-row' ? rows : []) };
    const song = { platform: 'Z·哔哩哔哩', id: 'BV1q4FTeBEMj', title: '合集', artist: 'UP', duration: 25142 };
    mkRow('网易云::n1', 100);
    mkRow('Z·哔哩哔哩::BV1q4FTeBEMj', 25142);
    mkRow('网易云::n2', 200);
    refreshVisibleDurations(song, 226.8);
    ck.ok(rows[1]._cell.textContent === '3:47', '目标行时长被更新为真实值', rows[1]._cell.textContent);
    ck.ok(rows[0]._cell.textContent === '' && rows[2]._cell.textContent === '', '其它行不受影响');
    ck.ok(rows[0].dataset.duration === '100' && rows[2].dataset.duration === '200', '其它行的 data-duration 不变');
  }

  // ── 静态：bvid 兜底 ───────────────────────────────────
  ck.ok(/function withBvidFallback\(/.test(server), '服务端有 withBvidFallback');
  ck.ok(/\^BV\[0-9A-Za-z\]\+\$/.test(server), '按 BV 号格式反推 bvid');
  const mbq = server.slice(server.indexOf('function mediaItemFromQuery('), server.indexOf('function mediaItemFromQuery(') + 600);
  ck.ok(/withBvidFallback/.test(mbq), '评论路由用 bvid 兜底');
  const ly = server.slice(server.indexOf('app.post("/api/lyric"'), server.indexOf('app.post("/api/lyric"') + 1200);
  ck.ok(/withBvidFallback\(song\)/.test(ly), '歌词路由用 bvid 兜底');

  // ── 静态：Audius 节点域名白名单 ──────────────────────────
  const hosts = server.slice(server.indexOf('const DEFAULT_PROXY_HOSTS'), server.indexOf('function isAllowedProxyHost'));
  for (const d of ['audiusindex.org', 'open-audio-validator.com', 'figment.io', 'theblueprint.xyz', 'staked.cloud', 'altego.net', 'monophonic.digital', 'audius-nodes.com']) {
    ck.ok(hosts.includes('"' + d + '"'), `Audius 节点域名已放行：${d}`);
  }
  ck.ok(/r2\.cloudflarestorage\.com\"\)/.test(hosts) || !/\"r2\.cloudflarestorage\.com\"/.test(hosts),
    '仍未放行整个 r2.cloudflarestorage.com（不能变成开放代理）');

  // ── 静态：B 站插件改动 ─────────────────────────────────
  // 插件文件名用可读名（open-bilibili.js）；同名平台插件并存会被
  // plugins.find(name===platform) 随机命中，所以只认这一个
  const pluginCandidates = ['open-bilibili.js', '6221HWfnfliTxOsxu-L-Z.js'];
  let plugin = '';
  let pluginFile = '';
  for (const c of pluginCandidates) {
    try {
      plugin = fs.readFileSync(path.join(PLUGIN_DIR, c), 'utf8');
      pluginFile = c;
      break;
    } catch (e) { /* 试下一个 */ }
  }
  ck.ok(plugin.length > 0, 'B 站插件文件可读', pluginFile);
  ck.ok(pluginFile === 'open-bilibili.js', 'B 站插件用的是可读文件名', pluginFile);
  ck.ok(/return "https:" \+ str;/.test(plugin), '插件封面升级为 https（协议相对地址）');
  ck.ok(plugin.includes('"https://" + str.slice("http://".length)'),
    '插件把 http 的 hdslb 封面升级为 https');
  ck.ok(/return "https:" \+ str;/.test(plugin), '协议相对地址补成 https');
  ck.ok(/if \(!cid\) \{/.test(plugin), '插件歌词在 cid 缺失时补查');
  ck.ok(/httpGet\("api\/view", \{ bvid \}\)/.test(plugin), '插件补 cid 用 api/view');
  ck.ok(/B 站请求过于频繁，请稍后再试/.test(plugin), '插件对风控给可读中文提示');

  // ── 实测：服务端的 bvid 兜底（只传 id）─────────────────
  // ── 实测：parseMp4Duration 的边界（Node 侧直接 eval，Buffer 浏览器里没有）──
  {
    const mvdSrc = server.slice(server.indexOf('function parseMp4Duration('), server.indexOf('\n}\n', server.indexOf('function parseMp4Duration(')) + 3);
    // eslint-disable-next-line no-eval
    const parseMp4Duration = eval('(' + mvdSrc.replace(/^function parseMp4Duration/, 'function') + ')');
    // 真实 MP4 的 box 布局：[4 字节长度][4 字节 type 'mvhd'][version+flags 4]
    //                  [creation 4][modification 4][timescale 4][duration 4]
    // indexOf('mvhd') 命中的是 type 的起始位置（= box 起点 + 4），
    // 所以 timescale 在 type 起算的 +16 处。
    // 解析器要求至少 32 字节（buf.length < 32 直接返回 null），
    // 所以这里造 64 字节，模拟实际 Range 取到的文件头。
    const mk = (timescale, duration) => {
      const b = Buffer.alloc(64);
      b.writeUInt32BE(28, 0);            // box 长度
      b.write('mvhd', 4, 'ascii');       // type
      b.writeUInt8(0, 8);                // version
      b.writeUInt32BE(timescale, 20);    // type 起算 +16
      b.writeUInt32BE(duration, 24);     // type 起算 +20
      return b;
    };
    ck.ok(Math.abs(parseMp4Duration(mk(1000, 226836)) - 226.836) < 0.01, 'mvhd 正常解析出时长', String(parseMp4Duration(mk(1000, 226836))));
    ck.ok(Math.abs(parseMp4Duration(mk(44100, 44100)) - 1) < 0.01, '短音频时长正确（1 秒）', String(parseMp4Duration(mk(44100, 44100))));
    ck.ok(parseMp4Duration(mk(1000, 0)) === null, '时长为 0 → null');
    ck.ok(parseMp4Duration(mk(0, 1000)) === null, 'timescale 为 0 → null');
    ck.ok(parseMp4Duration(Buffer.alloc(4)) === null, '空 buffer → null');
    ck.ok(parseMp4Duration(Buffer.from('not an mp4 at all')) === null, '无 mvhd 的数据 → null（错误页也能安全处理）');
    ck.ok(parseMp4Duration(mk(1000, 2592000000)) === null, '超出合理区间 → null');
    ck.ok(parseMp4Duration(mk(1000, 226836).slice(0, 16)) === null, '字节不全 → null（不猜）');
    ck.ok(parseMp4Duration(mk(1000, 226836).slice(0, 31)) === null, '不足 32 字节 → null（太短直接拒绝）');
    // 分段 MP4（fragmented）：mvhd.duration = 0，真实时长在 mehd.fragment_duration
    const mkFrag = (timescale, fragDur) => {
      const b = Buffer.alloc(64);
      b.writeUInt32BE(28, 0);
      b.write('mvhd', 4, 'ascii');
      b.writeUInt8(0, 8);
      b.writeUInt32BE(timescale, 20);
      b.writeUInt32BE(0, 24);              // mvhd.duration = 0（分段封装）
      b.writeUInt32BE(20, 28);
      b.write('mehd', 32, 'ascii');        // mehd box
      b.writeUInt8(0, 36);
      b.writeUInt32BE(fragDur, 40);
      return b;
    };
    ck.ok(Math.abs(parseMp4Duration(mkFrag(1000, 143592)) - 143.592) < 0.01,
      '分段 MP4（mvhd.duration=0）回退读 mehd', String(parseMp4Duration(mkFrag(1000, 143592))));
    ck.ok(parseMp4Duration(mkFrag(1000, 0)) === null, 'mehd 也是 0 → null');
  }

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigateReady(cdp, URL);

    // 评论：只传 id（不传 song）→ 服务端应从 BV 号反推出 bvid
    const cmt = await cdp.evaluate(`(async () => {
      const r = await fetch('/api/comment?platform=' + encodeURIComponent(${JSON.stringify(BILI)}) +
        '&id=BV1q4FTeBEMj&page=1');
      const j = await r.json();
      return { status: r.status, count: (j.data || []).length };
    })()`);
    ck.ok(cmt.count > 0, '只传 id 时评论也能取到内容（bvid 兜底生效）', JSON.stringify(cmt));

    // 歌词：只传 id → 同样应能取到
    const lyr = await cdp.evaluate(`(async () => {
      const r = await fetch('/api/lyric', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ platform: ${JSON.stringify(BILI)}, song: { platform:${JSON.stringify(BILI)}, id:'BV1q4FTeBEMj', title:'t' } }) });
      const j = await r.json();
      return { len: (j.lyric || '').length };
    })()`);
    ck.ok(lyr.len > 0, '只传 id 时歌词也能取到内容（bvid 兜底生效）', JSON.stringify(lyr));
    ck.ok(/attempt < 3/.test(plugin), '插件对网关抖动重试（3 次）');

    // 试听判定：B 站搜索结果的 duration 是整个视频时长（远大于音轨），
    // 不能因此判定成「试听片段」
    const urlRes = await cdp.evaluate(`(async () => {
      const r = await fetch('/api/url', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ platform:${JSON.stringify(BILI)},
          song:{ platform:${JSON.stringify(BILI)}, id:'BV1q4FTeBEMj', bvid:'BV1q4FTeBEMj', title:'t', artist:'a', duration:25142 },
          quality:'standard' }) });
      const j = await r.json();
      return { isTrial:j.isTrial, duration:j.duration, declared:j.durationDeclared, error:j.error };
    })()`);
    ck.ok(!urlRes.error, 'B 站播放地址可解析', JSON.stringify(urlRes));
    ck.ok(urlRes.isTrial === false, '长视频不误判为试听片段', JSON.stringify(urlRes));
    ck.ok(urlRes.duration > 0 && urlRes.duration < 600, '返回真实音频时长（几秒~几分钟）', String(urlRes.duration));
    ck.ok(urlRes.declared === 25142, '同时带回声明时长供对比', String(urlRes.declared));

    // 前端 applyRealDuration 的行为（内存态）
    const dur = await cdp.evaluate(`(() => {
      const song = { platform:'Z·哔哩哔哩', id:'x', title:'t', artist:'a', duration: 6000 };
      window.__songs = [song];
      applyRealDuration(song, 226.8, 6000);
      return { d: song.duration };
    })()`);
    ck.ok(Math.abs(dur.d - 226.8) < 0.5, 'applyRealDuration 覆盖声明时长', JSON.stringify(dur));

    // 差值小的时候不覆盖（避免抖动）
    const dur2 = await cdp.evaluate(`(() => {
      const song = { platform:'Z·哔哩哔哩', id:'y', title:'t', artist:'a', duration: 226 };
      applyRealDuration(song, 226.8, 226);
      return { d: song.duration };
    })()`);
    ck.ok(Math.abs(dur2.d - 226) < 0.5, '时长接近时不覆盖', JSON.stringify(dur2));

    // Audius 封面：走代理应能取到（实测修复前全部 403）
    const aud = await cdp.evaluate(`(async () => {
      const r = await fetch('/api/search?keyword=lofi&type=music&page=1');
      const j = await r.json();
      const g = (j.data || []).find(x => /Audius/i.test(x.platform || ''));
      const arts = (g?.data || []).map(x => x.artwork).filter(Boolean).slice(0, 6);
      let ok = 0, bad = 0;
      for (const a of arts) {
        const pr = await fetch('/api/proxy?url=' + encodeURIComponent(a));
        if (pr.ok) ok++; else bad++;
      }
      return { total: arts.length, ok, bad };
    })()`);
    ck.ok(aud.ok > 0, 'Audius 封面能经代理取到（白名单已覆盖节点域名）', JSON.stringify(aud));

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
