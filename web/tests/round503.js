/* round503: 首轮重解析失败后，播放失败策略（pause/skip/auto）不应断链 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round503 retry-failure policy');

  const probe = await cdp.evaluate(`(async () => {
    const out = {};
    const song = { id: 'retry-fail', title: 'Retry Fail', artist: 'X', platform: 'mock' };
    playlist = [song];
    window.__songs = playlist;
    currentIndex = 0;
    audioSrcToken = playToken;
    const calls = { alt: 0, next: 0, err: 0, paused: 0, trial: 0 };
    window.findAlternatives = () => { calls.alt++; };
    window.manualNext = () => { calls.next++; };
    window.showPlayError = () => { calls.err++; };
    const origPause = audio.pause.bind(audio);
    audio.pause = () => { calls.paused++; origPause(); };
    // 只伪装 src 属性存在，不真的设置 src —— 真实 404 会异步触发第二次 onerror，
    // 那次会走 altFailTries 分支，掩盖「catch 分支断链」这个被测对象。
    const origGetAttribute = audio.getAttribute.bind(audio);
    audio.getAttribute = (name) => name === 'src' ? '/__round503__' : origGetAttribute(name);
    window.resolveMediaUrl = () => Promise.reject(new Error('forced resolve failure'));

    const run = async (mode) => {
      Object.keys(calls).forEach((k) => { calls[k] = 0; });
      playErrorMode = mode;
      playRetryDone = false;
      audio.onerror();
      await new Promise((r) => setTimeout(r, 60));
      return { mode, ...calls, retryDone: playRetryDone };
    };

    out.auto = await run('auto');
    out.pause = await run('pause');
    out.skip = await run('skip');
    audio.getAttribute = origGetAttribute;
    audio.pause = origPause;
    return out;
  })()`);

  ck.ok(probe.auto.retryDone === true, 'auto：首轮重试标记已置位');
  ck.ok(probe.auto.err >= 1, `auto：重解析失败给出可见错误提示（${probe.auto.err}）`);
  ck.ok(probe.auto.alt >= 1, `auto：重解析失败后进入手动/自动换源流程（${probe.auto.alt}）`);

  ck.ok(probe.pause.err >= 1, `pause：失败有错误提示（${probe.pause.err}）`);
  ck.ok(probe.pause.paused >= 1, `pause：失败后暂停播放（${probe.pause.paused}）`);

  // skip 分支与 audio.onerror 的多次失败分支一致：只 toast + 跳下一首，不打开错误面板
  ck.ok(probe.skip.next >= 1, `skip：失败后跳到下一首（${probe.skip.next}）`);
  ck.ok(probe.skip.alt === 0, `skip：不进入换源流程（${probe.skip.alt}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
