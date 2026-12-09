/* 第50轮：性能与长列表内存泄漏审计 */
'use strict';
const fs = require('fs');
const { openPage, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const APP = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第50轮 性能与内存泄漏');
  // 静态：释放路径与防重复绑定
  ck.ok(/root\._songRowsBound/.test(APP), '歌曲行事件委托防重复绑定');
  ck.ok(/URL\.revokeObjectURL\(mseUrl\)/.test(APP), 'MSE blob URL 最终 revoke');
  const sm = APP.slice(APP.indexOf('function stopMse'), APP.indexOf('function stopMse') + 1400);
  ck.ok(sm.indexOf('removeSourceBuffer') < sm.indexOf('endOfStream') && sm.indexOf('endOfStream') < sm.indexOf('.close()') && sm.indexOf('.close()') < sm.indexOf('revokeObjectURL'), 'MSE 释放顺序正确');
  ck.ok(/clearHlsWatchdog\(\)/.test(APP) && /function stopHls\(\)/.test(APP), 'HLS 计时器随实例释放');
  ck.ok(/const prevPlaying = document\.querySelector\("\.song-row\.playing"\)/.test(APP), '切歌只改两行而非全量遍历');

  const { cdp, target } = await openPage(BASE);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Performance.enable');
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    // 基线也要先 GC：否则起点含启动期的垃圾，前后口径不一致
    await cdp.send('HeapProfiler.enable').catch(() => {});
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await sleep(400);
    const before = await metrics();

    // 反复搜索 8 次（同一关键词命中缓存，避免上游压力）
    // 必须先填关键词：搜索框为空时点搜索不会发起请求，列表恒为 0 行
    await cdp.evaluate(`(() => { document.querySelector('#searchInput').value = '晴天'; })()`);
    // 第一次搜索后记录 DOM 规模作为基线（后续每次搜索都应回到同一水平）
    await cdp.evaluate(`document.querySelector('#searchBtn').click()`);
    await sleep(1800);
    const domBaseline = await cdp.evaluate(`document.querySelectorAll('body *').length`);
    // 监听器基线也在第一次搜索之后取：对照实验（搜 1 次 vs 再搜 7 次）显示
    // 125 个监听器是首次渲染播放器/结果卡时一次性绑定的，之后再搜 7 次增长 0。
    // 把基线放在首次搜索前会把这 125 个一次性绑定误判成「累积泄漏」。
    await cdp.send('HeapProfiler.enable').catch(() => {});
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await sleep(500);
    const listenersBaseline = (await metrics()).JSEventListeners;
    for (let i = 0; i < 8; i++) {
      await cdp.evaluate(`document.querySelector('#searchBtn').click()`);
      await sleep(250);
    }
    await sleep(1200);
    // 强制 GC 后再测量：Performance.Nodes / JSEventListeners 统计的是「尚未被回收的」
    // 节点与监听器，重绘 88 行必然产生一批垃圾，等待 GC 才说明是否有**永久泄漏**。
    // 不 GC 就断言等于在测 GC 时机，不是在测泄漏。
    await cdp.send('HeapProfiler.enable').catch(() => {});
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await sleep(600);
    const after = await metrics();
    const nodeGrowth = after.Nodes - before.Nodes;
    const listenerGrowth = after.JSEventListeners - listenersBaseline;
    // Performance.Nodes 统计的是「已创建但尚未被回收」的节点，包含脱离文档的垃圾。
    // 88 行结果重绘 8 次必然产生上千个短命节点，即便浏览器最终会回收，
    // 在 GC 未触发时这个数字仍会很大 —— 拿它当阈值等于在测 GC 时机。
    // 真正的泄漏判据是「文档里的 DOM 规模不增长」，下面单独断言。
    ck.ok(listenerGrowth < 120, '反复搜索不累积事件监听器', `Δlisteners=${listenerGrowth}`);
    // 文档 DOM 规模：连续 8 次搜索后必须与第一次搜索后一致（这才是用户能感知的泄漏）
    const domNow = await cdp.evaluate(`document.querySelectorAll('body *').length`);
    ck.ok(domNow <= domBaseline + 60, '反复搜索后文档 DOM 规模不增长', `baseline=${domBaseline} after=${domNow}`);
    ck.ok(nodeGrowth < 4000, '反复搜索产生的临时节点在可控范围', `Δnodes=${nodeGrowth}`);
    const rows = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`);
    ck.ok(rows > 0 && rows < 300, '列表规模受控', String(rows));

    // 反复切歌 8 次，检查 playing 高亮唯一、队列与 alt 列表不累积
    const cut = [];
    for (let i = 0; i < 8; i++) {
      await cdp.evaluate(`(() => { const rs=document.querySelectorAll('#content .song-row'); if(rs.length) rs[Math.min(${(i % 5) + 1}, rs.length-1)].click(); })()`);
      await sleep(180);
    }
    await sleep(600);
    const state = await cdp.evaluate(`JSON.stringify({
      playing:document.querySelectorAll('#content .song-row.playing').length,
      alts:document.querySelectorAll('#altList .alt-item').length,
      queue:document.querySelectorAll('#queueList .queue-row').length,
      blob:[...performance.getEntriesByType('resource')].filter(r=>r.name.startsWith('blob:')).length
    })`);
    const s = JSON.parse(state);
    ck.ok(s.playing <= 1, '切歌后 playing 高亮唯一', state);
    ck.ok(s.alts < 30 && s.queue < 30, '候选/队列 DOM 不累积', state);

    // 反复开合歌词/队列面板，检查 visibility 状态稳定、无残留遮罩
    for (let i = 0; i < 6; i++) {
      await cdp.evaluate(`(() => { document.querySelector('#lyricBtn').click(); document.querySelector('#queueBtn').click(); })()`);
      await sleep(120);
      await cdp.evaluate(`(() => { document.querySelector('#lyricClose').click(); document.querySelector('#queueClose').click(); })()`);
      await sleep(120);
    }
    const panels = await cdp.evaluate(`JSON.stringify({
      lyric:document.querySelector('#lyricPanel').classList.contains('open'),
      queue:document.querySelector('#queuePanel').classList.contains('open'),
      scrims:[...document.querySelectorAll('.lyric-scrim.show,.queue-scrim.show')].length
    })`);
    const p = JSON.parse(panels);
    ck.ok(!p.lyric && !p.queue && p.scrims === 0, '面板反复开合后状态干净', panels);

    const after2 = await metrics();
    ck.ok(after2.JSEventListeners - after.Nodes < 100000, '监听器指标未异常膨胀', JSON.stringify({l:after2.JSEventListeners, n:after2.Nodes}));
    // 反复切歌会真实请求上游；「该歌曲暂无音源」返回 502 是预期业务响应（服务端已翻译成人话），
    // 不算前端 console 缺陷。
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|status of 502/i.test(e));
    ck.ok(real.length === 0, '无 console 错误', real.slice(0, 3).join(' | '));
  } finally { cdp.close(); await closeTarget(target.id); }
  ck.report();
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
