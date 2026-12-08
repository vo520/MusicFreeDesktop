/* audit50b 第496轮（全视图无 JS 错误）单独复跑：hash 导航不必等整页重载 */
'use strict';
const {
  openPage, closeTarget, collectErrors, Checks, resetState, sleep,
} = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const { cdp, target } = await openPage(BASE);
  const errs = collectErrors(cdp);
  const ck = new Checks('round496solo all views');
  await resetState(cdp);
  errs.length = 0;
  const seq = ['search', 'plugins', 'favorites', 'recent', 'recommend', 'toplists', 'novel', 'settings', 'theme', 'shortcuts', 'local', 'download'];
  for (const v of seq) {
    await cdp.evaluate(`(() => { location.hash = ${JSON.stringify('#' + v)}; })()`);
    await sleep(180);
    ck.ok((await cdp.evaluate('currentView')) === v, `${v} 可达`);
  }
  await cdp.evaluate(`(() => { location.hash = '#search'; addHistory('最终检查'); showContextMenu(100,100,{id:'z',title:'Z'}); hideContextMenu(); toggleLyric(); toggleLyric(); })()`);
  await sleep(180);
  const real = errs.filter((e) => !/favicon|net::ERR_ABORTED/.test(String(e)));
  ck.ok(real.length === 0, '全链路无 JS 错误', real.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
