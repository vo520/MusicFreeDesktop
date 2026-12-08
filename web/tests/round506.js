/* round506: 播放遮罩失败后变「关闭」按钮，下一次再显示必须恢复「允许播放」能力 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round506 play-gate state reset');

  const r = await cdp.evaluate(`(async () => {
    const btn = document.getElementById('playGateBtn');
    const gate = document.getElementById('playGate');
    const initialText = btn.textContent;
    const initialHandler = btn.onclick;
    const origPlay = audio.play;

    // 1) 首次拦截：走真实失败分支，按钮变成「关闭遮罩」
    audio.play = () => { const e = new Error('blocked'); e.name = 'NotAllowedError'; return Promise.reject(e); };
    showPlayGate(audio);
    await btn.onclick();
    const failedText = btn.textContent;
    const failedHandler = btn.onclick;
    const shownAfterFail = gate.style.display === 'flex';

    // 2) 后来一次播放成功（safePlay 会隐藏遮罩）
    let successCount = 0;
    audio.play = () => { successCount++; return Promise.resolve(); };
    const safeOk = await safePlay(audio);
    const hiddenAfterSuccess = gate.style.display === 'none';

    // 3) 再被拦截：按钮必须恢复为可播放，而不是残留「关闭遮罩」
    showPlayGate(audio);
    const reshownText = btn.textContent;
    const reshownHandler = btn.onclick;
    await btn.onclick();
    const playCountAfterReshownClick = successCount;
    const hiddenAfterReshownClick = gate.style.display === 'none';

    audio.play = origPlay;
    hidePlayGate();
    return {
      initialText, failedText, shownAfterFail, safeOk, hiddenAfterSuccess,
      reshownText, handlerRestored: reshownHandler === initialHandler,
      handlerChangedOnFail: failedHandler !== initialHandler,
      playCountAfterReshownClick, hiddenAfterReshownClick,
    };
  })()`);

  ck.ok(r.shownAfterFail && r.failedText.includes('关闭'),
    `首次拦截后给出关闭出口（${r.failedText}）`);
  ck.ok(r.handlerChangedOnFail, '失败分支确实替换了按钮处理器');
  ck.ok(r.safeOk === true && r.hiddenAfterSuccess, '后续播放成功后遮罩隐藏');
  ck.ok(r.reshownText === r.initialText,
    `再次显示时文案恢复（期望 ${r.initialText}，实际 ${r.reshownText}）`);
  ck.ok(r.handlerRestored === true, '再次显示时处理器恢复为「允许播放」');
  ck.ok(r.playCountAfterReshownClick === 2 && r.hiddenAfterReshownClick,
    `再次点击确实触发播放并隐藏遮罩（播放次数 ${r.playCountAfterReshownClick}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
