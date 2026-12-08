/* round509: 关联歌词是「整对象写回」，两个标签页各自持有内存副本时必须先重读再写，
   否则后写的一方会把另一方刚建立的映射整份抹掉；同时页面要跟随 storage 事件更新。 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks, resetState, waitFor, sleep } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const tab1 = await openPage(URL);
  await resetState(tab1.cdp);
  const tab2 = await openPage(URL); // 同源第二个标签页：共享 localStorage，但内存副本是各自启动时的快照
  const errs1 = collectErrors(tab1.cdp);
  const errs2 = collectErrors(tab2.cdp);
  const ck = new Checks('round509 关联歌词跨标签一致');

  // ── 起点：清掉映射（tab2 此时内存里是干净的空对象）
  const base = await tab1.cdp.evaluate(`(() => {
    localStorage.removeItem(LINK_LYRIC_KEY);
    linkedLyrics = {};
    const x = { id: 'mf509-x', title: 'X 歌', artist: '甲', platform: 'p' };
    const srcX = { platform: 'p', id: 'src-x', title: 'X 来源' };
    const key = favKey(x);
    const ok = setLinkedLyric(x, srcX);
    let store = {};
    try { store = JSON.parse(localStorage.getItem(LINK_LYRIC_KEY) || '{}'); } catch {}
    return { ok, key, storeKeys: Object.keys(store) };
  })()`);
  ck.ok(base.ok === true && base.storeKeys.includes(base.key), '标签页 1 建立映射成功');

  // ── 标签页 2 应当通过 storage 事件拿到这条映射
  await sleep(300);
  const tab2SawX = await waitFor(tab2.cdp,
    `(() => { try { return !!linkedLyrics[${JSON.stringify(base.key)}]; } catch { return false; } })()`, 3000);
  ck.ok(tab2SawX, '标签页 2 跟随 storage 事件更新内存映射');

  // ── 标签页 2 再建立另一条映射：不能抹掉标签页 1 刚写的那条
  const second = await tab2.cdp.evaluate(`(() => {
    const y = { id: 'mf509-y', title: 'Y 歌', artist: '乙', platform: 'p' };
    const srcY = { platform: 'p', id: 'src-y', title: 'Y 来源' };
    const key = favKey(y);
    const ok = setLinkedLyric(y, srcY);
    let store = {};
    try { store = JSON.parse(localStorage.getItem(LINK_LYRIC_KEY) || '{}'); } catch {}
    return { ok, key, storeKeys: Object.keys(store) };
  })()`);
  ck.ok(second.ok === true, '标签页 2 建立映射成功');
  ck.ok(second.storeKeys.includes(base.key),
    `标签页 2 写入后磁盘上仍保留标签页 1 的映射（实际 ${JSON.stringify(second.storeKeys)}）`);
  ck.ok(second.storeKeys.includes(second.key), '标签页 2 自己的映射也写入了磁盘');

  // ── 反向：标签页 1 也要看到标签页 2 的写入
  await sleep(300);
  const tab1SawY = await waitFor(tab1.cdp,
    `(() => { try { return !!linkedLyrics[${JSON.stringify(second.key)}]; } catch { return false; } })()`, 3000);
  ck.ok(tab1SawY, '标签页 1 跟随 storage 事件更新内存映射');

  // ── 删除一侧的映射，不能顺带把另一侧抹掉
  const unlink = await tab1.cdp.evaluate(`(() => {
    const x = { id: 'mf509-x', title: 'X 歌', artist: '甲', platform: 'p' };
    const ok = unlinkLyric(x);
    let store = {};
    try { store = JSON.parse(localStorage.getItem(LINK_LYRIC_KEY) || '{}'); } catch {}
    return { ok, storeKeys: Object.keys(store) };
  })()`);
  ck.ok(unlink.ok === true, '标签页 1 取消关联成功');
  ck.ok(!unlink.storeKeys.includes(base.key), '被取消的那条已从磁盘移除');
  ck.ok(unlink.storeKeys.includes(second.key),
    `取消关联不会抹掉另一条映射（实际 ${JSON.stringify(unlink.storeKeys)}）`);

  // ── 内存与磁盘一致（不留残影）
  const memCheck = await tab1.cdp.evaluate(`(() => {
    let store = {};
    try { store = JSON.parse(localStorage.getItem(LINK_LYRIC_KEY) || '{}'); } catch {}
    return { mem: Object.keys(linkedLyrics).sort(), store: Object.keys(store).sort() };
  })()`);
  ck.ok(JSON.stringify(memCheck.mem) === JSON.stringify(memCheck.store),
    `标签页 1 内存与磁盘一致（mem=${JSON.stringify(memCheck.mem)} store=${JSON.stringify(memCheck.store)}）`);

  ck.ok(errs1.length === 0, '标签页 1 无 JS 错误', errs1.slice(0, 2).join(' | '));
  ck.ok(errs2.length === 0, '标签页 2 无 JS 错误', errs2.slice(0, 2).join(' | '));

  ck.report();
  await closeTarget(tab2.target.id);
  await closeTarget(tab1.target.id);
  tab1.cdp.close();
  tab2.cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
