/* 第76轮：音质档位与音质缺失策略对齐桌面端 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

(async () => {
  const ck = new Checks('第76轮 音质策略');
  ck.ok(/const QUALITY_ORDER = \["low", "standard", "high", "super"\]/.test(APP), '四档音质顺序完整');
  ck.ok(/<option value="low">低音质<\/option>/.test(HTML), '播放器音质下拉含低音质');
  ck.ok(/async function resolveMediaUrl\(/.test(APP), '存在统一解析与回退函数');
  ck.ok(/mf_quality_missing/.test(APP), '缺失策略持久化键存在');
  ck.ok(/e && e\.status === 404/.test(APP), '只对 404 回退，故障码不回退');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 用可控的假 api 替换网络调用：记录尝试过的音质序列
    await cdp.evaluate(`(() => {
      window.__tried = [];
      window.__failOnly = null;
      window.api = async function(url, options, opts) {
        const body = JSON.parse(options.body);
        window.__tried.push(body.quality);
        if (window.__failOnly === 502) { const e=new Error('上游故障'); e.status=502; throw e; }
        if (typeof window.__failOnly === 'string' && body.quality === window.__failOnly) {
          const e=new Error('该音质暂无音源'); e.status=404; throw e;
        }
        return { url:'https://example.test/a.mp3', headers:{} };
      };
    })()`);

    // 1. lower：high 不存在 → 回退 standard，不继续降到 low
    const r1 = await cdp.evaluate(`(async () => {
      document.querySelector('#quality').value = 'high';
      qualityMissingMode = 'lower'; window.__tried = []; window.__failOnly = 'high';
      const r = await resolveMediaUrl({platform:'test',title:'x'});
      return JSON.stringify({url:r.url, tried:window.__tried});
    })()`);
    const o1 = JSON.parse(r1);
    ck.ok(!!o1.url, 'lower 策略最终拿到可用地址');
    ck.ok(o1.tried.join(',') === 'high,standard', 'lower 策略按高→标准顺序回退', o1.tried.join(','));

    // 2. higher：low 不存在 → 尝试 standard
    const r2 = await cdp.evaluate(`(async () => {
      document.querySelector('#quality').value = 'low';
      qualityMissingMode = 'higher'; window.__tried = []; window.__failOnly = 'low';
      const r = await resolveMediaUrl({platform:'test',title:'x'});
      return JSON.stringify({url:r.url, tried:window.__tried});
    })()`);
    const o2 = JSON.parse(r2);
    ck.ok(o2.tried.join(',') === 'low,standard', 'higher 策略按低→标准顺序尝试', o2.tried.join(','));

    // 3. skip：只试当前档，失败即抛
    const r3 = await cdp.evaluate(`(async () => {
      document.querySelector('#quality').value = 'high';
      qualityMissingMode = 'skip'; window.__tried = []; window.__failOnly = 'high';
      try { await resolveMediaUrl({platform:'test',title:'x'}); return JSON.stringify({thrown:false,tried:window.__tried}); }
      catch(e) { return JSON.stringify({thrown:true,status:e.status,tried:window.__tried}); }
    })()`);
    const o3 = JSON.parse(r3);
    ck.ok(o3.thrown && o3.status === 404, 'skip 策略失败时抛出带 404 的错误');
    ck.ok(o3.tried.join(',') === 'high', 'skip 策略不尝试其他音质', o3.tried.join(','));

    // 4. 上游 502 不应被误判为「音质缺失」而换档重试
    const r4 = await cdp.evaluate(`(async () => {
      document.querySelector('#quality').value = 'high';
      qualityMissingMode = 'lower'; window.__tried = []; window.__failOnly = 502;
      try { await resolveMediaUrl({platform:'test',title:'x'}); return JSON.stringify({thrown:false,tried:window.__tried}); }
      catch(e) { return JSON.stringify({thrown:true,status:e.status,tried:window.__tried}); }
    })()`);
    const o4 = JSON.parse(r4);
    ck.ok(o4.thrown && o4.status === 502, '上游故障按 502 原样抛出');
    ck.ok(o4.tried.join(',') === 'high', '上游故障不触发音质回退', o4.tried.join(','));

    // 5. 设置 UI
    await cdp.evaluate(`(() => {
      renderSettings();
      const qm = document.querySelector('#setQualityMissing');
      qm.value = 'higher'; qm.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_quality_missing'))`) === 'higher', '策略写入 localStorage');
    ck.ok(await cdp.evaluate(`qualityMissingMode`) === 'higher', '策略内存状态同步');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
