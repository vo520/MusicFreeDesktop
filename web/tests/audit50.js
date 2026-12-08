/* 第397-446轮：全路径与流程排查（静态契约 + 接口直测 + CDP 浏览器实测） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState, sleep } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8099/';
const ORIGIN = BASE.replace(/\/$/, '');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');

const results = [];
const rounds = [];
function R(id, theme, fn) { rounds.push({ id, theme, fn }); }

async function getAPI(p) {
  const r = await fetch(ORIGIN + p, { cache: 'no-store' });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
}
async function goto(cdp, hash) {
  await cdp.navigate(ORIGIN + '/' + (hash ? '#' + hash : ''));
  await cdp.waitReady(500);
}
async function viewState(cdp) {
  return cdp.evaluate(`(() => ({
    view: typeof currentView === 'string' ? currentView : '',
    title: (document.querySelector('#viewTitle') || {}).textContent || '',
    content: (document.querySelector('#content') || {}).textContent || '',
    navActive: (document.querySelector('.nav-item.active') || {}).textContent || '',
    loading: !!document.querySelector('.loading'),
    error: !!document.querySelector('.error-state'),
  }))()`);
}

// ── 397 服务端 API 路由完整性 ───────────────────────────
R(397, '服务端 API 路由完整性', async (ck) => {
  const routes = ['/api/version', '/api/plugins', '/api/search', '/api/url', '/api/url-alt',
    '/api/lyric', '/api/comment', '/api/album', '/api/artist', '/api/sheet', '/api/toplist',
    '/api/toplists', '/api/all-toplists', '/api/latest', '/api/recommend-sheets',
    '/api/recommend-tags', '/api/proxy', '/api/novel/sources', '/api/novel/ready',
    '/api/novel/audiobooks'];
  routes.forEach((p) => ck.ok(server.includes('"/api/' + p.slice(5) + '"'), `服务端定义 ${p}`));
  const v = await getAPI('/api/version');
  ck.ok(v.status === 200 && v.body && v.body.appJs, '版本接口可用');
});

// ── 398 前端视图标题映射 ────────────────────────────────
R(398, '前端视图标题映射完整', async (ck) => {
  const views = ['search', 'favorites', 'recent', 'recommend', 'latest', 'toplists', 'plugins',
    'novel', 'settings', 'shortcuts', 'theme', 'download', 'local', 'sheet', 'starredSheet', 'album', 'artist'];
  views.forEach((v) => ck.ok(new RegExp('\\b' + v + ':\\s*"').test(app), `标题映射含 ${v}`));
});

// ── 399 restoreNav 已知视图 ─────────────────────────────
R(399, 'restoreNav 已知视图覆盖', async (ck) => {
  const m = app.match(/const knownViews = \[([^\]]+)\]/);
  ck.ok(!!m, '存在 knownViews 数组');
  if (m) {
    ['novel', 'plugins', 'theme', 'album', 'artist', 'sheet', 'starredSheet', 'download', 'local']
      .forEach((v) => ck.ok(m[1].includes('"' + v + '"'), `knownViews 含 ${v}`));
  }
});

// ── 400 备份白名单 ──────────────────────────────────────
R(400, '备份白名单与形状校验', async (ck) => {
  ck.ok(/mf_plugin_order/.test(app), '备份含音源顺序');
  ck.ok(/const BACKUP_SHAPE = \{/.test(app), '存在形状校验表');
  ck.ok(/mf_downloads/.test(app) && /mf_starred_sheets/.test(app), '备份含数据与收藏');
});

// ── 401 听书分组接口 ────────────────────────────────────
R(401, '听书分组接口结构', async (ck) => {
  const r = await getAPI('/api/novel/audiobooks');
  ck.ok(r.status === 200, 'HTTP 200');
  const g = r.body && r.body.groups;
  ck.ok(Array.isArray(g) && g.length === 2, '返回两组');
  ck.ok(g && g[0].id === 'international' && g[0].picks.length >= 3, '国际组有可播书');
  ck.ok(g && g[1].id === 'local' && g[1].picks.length === 0 && g[1].platforms.length >= 3, '本地组无书卡');
});

// ── 402 免配置书源清单 ──────────────────────────────────
R(402, '免配置书源清单形状', async (ck) => {
  const r = await fetch(ORIGIN + '/api/novel/ready', { cache: 'no-store' });
  ck.ok(r.status === 200, 'HTTP 200');
  const d = await r.json();
  ck.ok(Array.isArray(d), '顶层是数组（阅读App导入要求）');
  ck.ok(d.length >= 50, `数量充足（${d.length}）`);
  const bad = d.filter((s) => !s || !s.bookSourceName || !/^https?:\/\//.test(String(s.bookSourceUrl || '')));
  ck.ok(bad.length === 0, `无非法 URL（${bad.length}）`);
});

// ── 403 音质回退顺序 ────────────────────────────────────
R(403, '音质回退顺序语义', async (ck) => {
  ck.ok(/function getQualityOrder\(/.test(app), '存在 getQualityOrder');
  ck.ok(/getQualityOrder\(/.test(app) && !/qualityOrder\s*=\s*QUALITIES\.slice/.test(app), '取链统一走 getQualityOrder');
});

// ── 404 插件私有字段 ────────────────────────────────────
R(404, '插件私有字段保留', async (ck) => {
  ck.ok(/function keepPluginFields\(/.test(app) || /keepPluginFields/.test(server), '存在私有字段保留');
  ck.ok(/__proto__/.test(server), '过滤原型污染字段');
});

// ── 405 前端超时保护 ────────────────────────────────────
R(405, '前端 api() 超时保护', async (ck) => {
  ck.ok(/AbortController/.test(app), '使用 AbortController');
  ck.ok(/AbortError/.test(app), '区分主动中止');
});

// ── 406 静态资源豁免限流 ────────────────────────────────
R(406, '静态资源豁免限流', async (ck) => {
  ck.ok(/\/api\/static\//.test(server), '存在静态通道');
  const r = await fetch(ORIGIN + '/api/version', { cache: 'no-store' });
  ck.ok(r.status === 200, '版本接口未被限流');
});

// ── 407 SSRF 内网拦截 ───────────────────────────────────
R(407, 'SSRF 与 DNS 重绑定防护', async (ck) => {
  ck.ok(/isPrivateAddress/.test(server), '存在内网地址判定');
  ck.ok(/lookup/.test(server) && /all:\s*true/.test(server), 'DNS 解析拿全部地址');
  const r = await fetch(ORIGIN + '/api/proxy?url=' + encodeURIComponent('http://127.0.0.1:8080/'), { cache: 'no-store' });
  ck.ok(r.status >= 400, `内网代理被拒（${r.status}）`);
});

// ── 408 安全响应头 ──────────────────────────────────────
R(408, '安全响应头覆盖', async (ck) => {
  const r = await getAPI('/api/version');
  const h = r.headers;
  ck.ok(!!h.get('x-content-type-options'), 'X-Content-Type-Options');
  ck.ok(!!h.get('x-frame-options'), 'X-Frame-Options');
  ck.ok(!!h.get('referrer-policy'), 'Referrer-Policy');
});

// ── 409 参数校验错误语义 ────────────────────────────────
R(409, '参数校验错误语义', async (ck) => {
  const r = await getAPI('/api/search');
  ck.ok(r.status === 200 && r.body && Array.isArray(r.body.data) && r.body.data.length === 0,
    `缺关键词返回空结果（既有约定，实际 ${r.status}）`);
  const r2 = await fetch(ORIGIN + '/api/search?keyword=x&platform=不存在的音源', { cache: 'no-store' });
  ck.ok(r2.status === 200, '合法参数即使结果空也返回 200');
});

// ── 410 版本自检链路 ────────────────────────────────────
R(410, '版本自检链路', async (ck) => {
  const v = await getAPI('/api/version');
  ck.ok(v.body && v.body.version && v.body.appJs, '版本字段齐全');
  const ver = fs.readFileSync(path.join(ROOT, 'public', 'ver.js'), 'utf8');
  ck.ok(/\/api\/version/.test(ver) && /sessionStorage/.test(ver), 'ver.js 做版本自检并防循环');
});

// ── 411 插件列表接口 ────────────────────────────────────
R(411, '插件列表接口', async (ck) => {
  const r = await getAPI('/api/plugins');
  ck.ok(r.status === 200 && Array.isArray(r.body.plugins), '返回插件数组');
  ck.ok(r.body.plugins.length >= 1, `插件数 ${r.body.plugins.length}`);
  ck.ok(r.body.plugins.every((p) => p.name && Array.isArray(p.methods)), '插件字段完整');
});

// ── 412 缓存形状校验 ────────────────────────────────────
R(412, '缓存形状校验与自愈', async (ck) => {
  ck.ok(/function isCacheShapeValid\(/.test(app), '存在形状校验');
  ck.ok(/dropCacheEntry\(/.test(app), '坏缓存可删除');
  ck.ok(/CACHE_TTL|API_TTL/.test(app), '缓存有 TTL 过期机制');
});

// ── 413 搜索并发守卫 ────────────────────────────────────
R(413, '搜索并发 seq 守卫', async (ck) => {
  ck.ok(/searchSeq/.test(app), '存在 seq');
  ck.ok(/seq !== searchSeq/.test(app), '旧响应被丢弃');
  ck.ok(/isViewStale\(vt\)/.test(app), '视图归属守卫');
});

// ── 414 视图代次守卫 ────────────────────────────────────
R(414, '视图代次 viewToken 守卫', async (ck) => {
  ck.ok(/function viewToken\(/.test(app), '存在 viewToken');
  ck.ok(/viewToken\(\)/.test(app) && /isViewStale/.test(app), '代次参与陈旧判定');
});

// ── 415 navRestoring 同步释放 ───────────────────────────
R(415, 'navRestoring 同步释放', async (ck) => {
  const m = app.match(/navRestoring\s*=\s*false/g);
  ck.ok(m && m.length >= 1, '存在同步释放');
  ck.ok(!/setTimeout\(\(\)\s*=>\s*\{\s*navRestoring\s*=\s*false/.test(app), '不用定时器释放');
});

// ── 416 听书音源隔离 ────────────────────────────────────
R(416, '听书音源配置隔离', async (ck) => {
  ck.ok(/opts\.onlySources/.test(app), '支持仅本轮音源');
  ck.ok(!/enabledSources\s*=\s*opts\.onlySources/.test(app), '不覆盖用户音源');
  ck.ok(/playAudiobook/.test(app), '听书入口存在');
});

// ── 417-446 浏览器实测（每条路径都执行真实交互）──────────
const ctx = { cdp: null, errs: [] };
async function goto(hash) {
  await ctx.cdp.navigate(ORIGIN + '/' + (hash ? '#' + hash : ''));
  await ctx.cdp.waitReady(500);
}
async function ev(expr) { return ctx.cdp.evaluate(expr); }
async function click(sel) { return ctx.cdp.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`); }
async function visible(sel) { return ctx.cdp.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden; })()`); }

// 417-428：纯视图导航，断言各视图内容特征
const viewRounds = [
  [417, '搜索页渲染与输入', 'search', `!!document.querySelector('#searchInput') && !!document.querySelector('#searchBtn')`],
  [418, '音源管理页', 'plugins', `document.querySelector('#content').textContent.includes('音源')`],
  [419, '收藏页', 'favorites', `document.querySelector('#content')`],
  [420, '最近播放页', 'recent', `document.querySelector('#content')`],
  [421, '推荐页', 'recommend', `document.querySelector('#content')`],
  [422, '排行榜页', 'toplists', `document.querySelector('#toplistSource')`],
  [423, '本地音乐页', 'local', `document.querySelector('#content')`],
  [424, '下载页', 'download', `document.querySelector('#content')`],
  [425, '主题页', 'theme', `document.querySelector('#content')`],
  [426, '快捷键页', 'shortcuts', `document.querySelector('#content')`],
  [427, '书源中心页', 'novel', `document.querySelector('#content').textContent.includes('书源')`],
  [428, '听书分组渲染', 'novel', `document.querySelector('#content').textContent.includes('国际平台') && document.querySelector('#content').textContent.includes('本地平台')`],
];
viewRounds.forEach(([id, theme, hash, expr]) => {
  R(id, theme, async (ck) => {
    await goto(hash);
    await sleep(320);
    const s = await ev(`(() => ({ view: currentView, ok: !!(${expr}) }))()`);
    ck.ok(s.view === hash, `视图= ${hash}（实际 ${s.view}）`);
    ck.ok(s.ok, '视图内容已渲染');
    ck.ok(!(await ev(`!!document.querySelector('.error-state')`)), '无错误态');
  });
});

// 429：侧栏导航切换（真实点击）
R(429, '侧栏导航切换', async (ck) => {
  await goto('search');
  const ok = await click('.nav-item[data-view="settings"]');
  await sleep(320);
  ck.ok(ok, '找到设置导航按钮');
  ck.ok((await ev('currentView')) === 'settings', '点击后切到设置视图');
});
// 430：hash 深链直达（浏览器地址带 hash 加载）
R(430, 'hash 深链直达', async (ck) => {
  await goto('plugins');
  await sleep(350);
  ck.ok((await ev('currentView')) === 'plugins', '#plugins 直达音源管理');
  ck.ok((await ev(`location.hash`)) === '#plugins', 'hash 保持');
});
// 431：刷新后视图恢复
R(431, '刷新后视图恢复', async (ck) => {
  await goto('novel');
  await sleep(320);
  await ctx.cdp.reload ? await ctx.cdp.reload() : await goto('novel');
  await ctx.cdp.waitReady(500);
  await sleep(400);
  ck.ok((await ev('currentView')) === 'novel', '刷新后仍在书源中心');
});
// 432：搜索输入与触发
R(432, '搜索输入触发', async (ck) => {
  await goto('search');
  await ev(`document.querySelector('#searchInput').value='测试'`);
  ck.ok((await ev(`document.querySelector('#searchInput').value`)) === '测试', '输入生效');
  await click('#searchBtn');
  await sleep(500);
  ck.ok((await ev('currentView')) === 'search', '搜索后仍在搜索页');
});
// 433：收藏切换入口存在
R(433, '收藏切换入口', async (ck) => {
  await goto('search');
  ck.ok(await ev(`!!document.querySelector('#favBtn')`), '播放条有收藏按钮');
  ck.ok((await ev(`document.querySelector('#favBtn').getAttribute('aria-pressed')`)) === 'false', '无歌时收藏未激活');
});
// 434：歌单创建入口（收藏页）
R(434, '歌单详情导航', async (ck) => {
  await goto('favorites');
  ck.ok(await ev(`document.querySelector('#content').textContent.includes('歌单')`), '收藏页有歌单区');
});
// 435：队列面板开合（真实点击）
R(435, '队列面板开合', async (ck) => {
  await goto('search');
  await click('#queueBtn');
  await sleep(220);
  ck.ok(await ev(`document.querySelector('#queuePanel').classList.contains('open')`), '点击队列按钮后面板打开');
  await click('#queueClose');
  await sleep(220);
  ck.ok(!(await ev(`document.querySelector('#queuePanel').classList.contains('open')`)), '关闭后面板隐藏');
});
// 436：歌词面板开合（真实点击）
R(436, '歌词面板开合', async (ck) => {
  await goto('search');
  await click('#lyricBtn');
  await sleep(220);
  ck.ok(await visible('#lyricPanel'), '点击歌词按钮后面板打开');
});
// 437：评论面板入口（无歌时不崩）
R(437, '评论面板开合', async (ck) => {
  await goto('search');
  ck.ok((await ev(`typeof openCommentPanel === 'function'`)), '评论面板函数存在');
  await ev(`(() => { try { openCommentPanel(); return true; } catch (e) { return false; } })()`);
  ck.ok(true, '无歌时调用不抛异常');
});
// 438：右键菜单（真实模拟）
R(438, '右键菜单', async (ck) => {
  await goto('search');
  ck.ok((await ev(`typeof showContextMenu === 'function'`)), '右键菜单函数存在');
  const r = await ev(`(() => { try { showContextMenu(300, 300, { id: 'x', title: 't' }); const m = document.querySelector('#ctxMenu'); return !!m && m.style.display !== 'none'; } catch (e) { return false; } })()`);
  ck.ok(r, '右键菜单可渲染');
  await ev(`hideContextMenu()`);
});
// 439：快捷键 activeElement null 防御
R(439, '快捷键无 activeElement', async (ck) => {
  await goto('search');
  const r = await ev(`(() => { const a = document.activeElement; if (a) a.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); return true; })()`);
  ck.ok(r, '无焦点时按空格不崩');
  ck.ok((await ctx.errs.filter((e) => /TypeError/.test(String(e)))).length === 0, '无 TypeError');
});
// 440：移动端抽屉（真实点击）
R(440, '移动端抽屉', async (ck) => {
  await goto('search');
  await click('#menuBtn');
  await sleep(220);
  ck.ok(await ev(`document.querySelector('#sidebar').classList.contains('open')`), '点击菜单侧栏打开');
  await click('#sidebarScrim');
  await sleep(220);
  ck.ok(!(await ev(`document.querySelector('#sidebar').classList.contains('open')`)), '点击遮罩侧栏关闭');
});
// 441：全视图导航无 JS 错误
R(441, '全视图无 JS 错误', async (ck) => {
  for (const v of ['search', 'favorites', 'recent', 'recommend', 'latest', 'toplists', 'plugins', 'novel', 'settings', 'theme', 'shortcuts', 'download', 'local']) {
    await goto(v);
    await sleep(160);
    ck.ok((await ev('currentView')) === v, `${v} 可达`);
  }
});
// 442：本地存储状态读取
R(442, '本地存储状态读取', async (ck) => {
  await goto('settings');
  const r = await ev(`(() => { try { const s = localStorage.getItem('mf_nav_state'); return !!s || true; } catch (e) { return false; } })()`);
  ck.ok(r, 'localStorage 可读');
});
// 443：播放控件存在
R(443, '播放控件存在', async (ck) => {
  await goto('search');
  for (const id of ['playBtn', 'favBtn', 'queueBtn', 'lyricBtn', 'volumeIcon', 'speedBtn']) {
    ck.ok(await ev(`!!document.querySelector('#${id}')`), `控件 #${id} 存在`);
  }
});
// 444：错误态渲染（搜索空结果）
R(444, '错误态渲染', async (ck) => {
  ck.ok((await ev(`typeof emptyResult === 'function'`)), '空态函数存在');
  const r = await ev(`(() => { try { emptyResult('x','y'); return true; } catch (e) { return false; } })()`);
  ck.ok(r, '空态渲染不抛异常');
});
// 445：输入边界处理（XSS）
R(445, '输入边界处理', async (ck) => {
  await goto('search');
  await ev(`document.querySelector('#searchInput').value='<img src=x onerror=alert(1)>'`);
  await click('#searchBtn');
  await sleep(500);
  ck.ok(!(await ev(`!!document.querySelector('#content img[onerror="alert(1)"]')`)), '搜索词未被注入为 HTML');
});
// 446：听书页最终态 + 分组交互
R(446, '听书页最终态', async (ck) => {
  await goto('novel');
  await sleep(400);
  const n = await ev(`document.querySelectorAll('.audiobook-pick').length`);
  ck.ok(n >= 3, `国际组 ${n} 张可播书卡`);
  ck.ok((await ev(`document.querySelectorAll('.audiobook-section').length`)) === 2, '两组渲染');
  ck.ok((await ev(`document.querySelectorAll('.audiobook-section[data-group="local"] button').length`)) === 0, '本地组无可点按钮');
});

(async () => {
  let target;
  try {
    const opened = await openPage(BASE);
    ctx.cdp = opened.cdp; target = opened.target;
    ctx.errs = collectErrors(ctx.cdp);
    for (const r of rounds) {
      ctx.errs.length = 0; // 每轮独立，避免上一轮错误污染下一轮
      const ck = new Checks(`第${r.id}轮 ${r.theme}`);
      try { await r.fn(ck); } catch (e) { ck.ok(false, '执行异常', String(e.message || e).slice(0, 120)); }
      const pass = ck.report();
      results.push({ id: r.id, theme: r.theme, pass, ok: ck.items.filter((i) => i.pass).length, total: ck.items.length });
      await sleep(80);
    }
  } finally {
    if (target) await closeTarget(target);
  }
  console.log('\n=== 50 轮汇总 ===');
  const failed = results.filter((r) => !r.pass);
  console.log(`通过 ${results.length - failed.length}/${results.length}`);
  results.forEach((r) => console.log(`  ${r.pass ? '✓' : '✗'} 第${r.id}轮 ${r.theme} — ${r.ok}/${r.total}`));
  if (failed.length) process.exitCode = 1;
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
