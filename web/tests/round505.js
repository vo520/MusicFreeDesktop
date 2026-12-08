/* round505: 关联歌词写入失败时必须保留旧映射，不能只 delete 后留下内存/存储分叉 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round505 linked lyric rollback');

  const result = await cdp.evaluate(`(() => {
    const main = { id: 'mf505-main', title: '主歌', artist: '甲', platform: 'p' };
    const oldSrc = { platform: 'p', id: 'old', title: '旧来源', artist: '乙' };
    const newSrc = { platform: 'p', id: 'new', title: '新来源', artist: '丙' };
    const other = { id: 'mf505-other', title: '另一首', artist: '丁', platform: 'p' };
    const otherSrc = { platform: 'p', id: 'other-src', title: '另一来源' };
    const key = favKey(main);
    const otherKey = favKey(other);

    // 干净起点：只保留本次测试的两条映射
    linkedLyrics = { [key]: { ...oldSrc } };
    localStorage.setItem(LINK_LYRIC_KEY, JSON.stringify(linkedLyrics));

    const origSet = localStorage.setItem.bind(localStorage);
    const failWrite = function (k, v) {
      if (k === LINK_LYRIC_KEY) {
        const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
      }
      return origSet(k, v);
    };

    let ok1 = null, memAfterFail = null, storeAfterFail = null;
    localStorage.setItem = failWrite;
    try {
      ok1 = setLinkedLyric(main, newSrc);
      memAfterFail = linkedLyrics[key] ? { ...linkedLyrics[key] } : null;
      try { storeAfterFail = JSON.parse(localStorage.getItem(LINK_LYRIC_KEY))[key] || null; }
      catch { storeAfterFail = null; }
    } finally {
      localStorage.setItem = origSet;
    }

    // 后续一次成功写入：如果失败回滚时把旧映射删了，这里会把丢数据永久写盘
    const ok2 = setLinkedLyric(other, otherSrc);
    const memAfterLater = linkedLyrics[key] ? { ...linkedLyrics[key] } : null;
    let storeAfterLater = null;
    try { storeAfterLater = JSON.parse(localStorage.getItem(LINK_LYRIC_KEY))[key] || null; }
    catch { storeAfterLater = null; }

    // 无旧映射时失败：内存里也不该留下半条新映射
    const fresh = { id: 'mf505-fresh', title: ' fresh', artist: '戊', platform: 'p' };
    const freshKey = favKey(fresh);
    localStorage.setItem = failWrite;
    let ok3 = null, freshMem = null;
    try {
      ok3 = setLinkedLyric(fresh, newSrc);
      freshMem = freshKey in linkedLyrics ? { ...linkedLyrics[freshKey] } : null;
    } finally {
      localStorage.setItem = origSet;
    }

    return { ok1, ok2, ok3, memAfterFail, storeAfterFail, memAfterLater, storeAfterLater, freshMem };
  })()`);

  ck.ok(result.ok1 === false, '写入失败时返回 false');
  ck.ok(result.memAfterFail && result.memAfterFail.id === 'old',
    `失败后内存仍保留旧映射（实际 ${JSON.stringify(result.memAfterFail)}）`);
  ck.ok(result.storeAfterFail && result.storeAfterFail.id === 'old',
    `失败后磁盘旧映射未被改动（实际 ${JSON.stringify(result.storeAfterFail)}）`);
  ck.ok(result.memAfterLater && result.memAfterLater.id === 'old',
    `后续成功写入不会从内存抹掉旧映射（实际 ${JSON.stringify(result.memAfterLater)}）`);
  ck.ok(result.storeAfterLater && result.storeAfterLater.id === 'old',
    `后续成功写入不会把旧映射从磁盘删掉（实际 ${JSON.stringify(result.storeAfterLater)}）`);
  ck.ok(result.ok3 === false && result.freshMem === null,
    `无旧映射时失败不留残影（实际 ${JSON.stringify(result.freshMem)}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
