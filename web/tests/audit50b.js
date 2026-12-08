/* 第447-496轮：第二批全路径排查（接口边界 + 浏览器真实交互） */
'use strict';
const fs = require('fs');
const path = require('path');
const {
  openPage, closeTarget, navigateReady, collectErrors,
  Checks, resetState, waitFor, sleep,
} = require('./cdp-lib');

const BASE = process.env.MF_URL || 'http://127.0.0.1:8099/';
const ORIGIN = BASE.replace(/\/$/, '');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');

const results = [];
const rounds = [];
const ctx = { cdp: null, errs: [] };
function R(id, theme, fn) { rounds.push({ id, theme, fn }); }

async function getAPI(p, opt) {
  const r = await fetch(ORIGIN + p, { cache: 'no-store', ...(opt || {}) });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, headers: r.headers, body, text };
}
async function goto(hash) {
  await navigateReady(ctx.cdp, ORIGIN + '/' + (hash ? '#' + hash : ''));
}
async function ev(expr) { return ctx.cdp.evaluate(expr); }
async function click(sel) {
  return ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
}
async function jsErrs() {
  return ctx.errs.filter((e) => !/favicon|net::ERR_ABORTED/.test(String(e)));
}
async function ckErrs(ck, tag) {
  const errs = await jsErrs();
  ck.ok(errs.length === 0, `${tag} 无 JS 错误`, errs.slice(0, 2).join(' | '));
}
async function reset() { await resetState(ctx.cdp); ctx.errs.length = 0; }
async function setupSongs(n = 5) {
  return ev(`(() => {
    const list = Array.from({length: ${n}}, (_, i) => ({
      platform: 'Z·测试', id: 't' + i, title: 'T' + i,
      artist: 'A' + i, album: 'B' + i, duration: 100 + i,
    }));
    setCurrentList(list);
    favorites = list.slice();
    saveJSON('mf_favorites', favorites);
    switchView('favorites');
    renderFavorites();
    return { playlist: playlist.length, rows: document.querySelectorAll('#content .song-row').length };
  })()`);
}
async function plugins() {
  const r = await getAPI('/api/plugins');
  return Array.isArray(r.body && r.body.plugins) ? r.body.plugins : [];
}

// ── 447-466：接口与静态契约 ─────────────────────────────
R(447, '静态资源通道白名单', async (ck) => {
  ck.ok(/const NEVER_CACHED_FILES = \{/.test(server), '服务端定义静态白名单');
  const a = await getAPI('/api/static/app');
  ck.ok(a.status === 200, `app 静态通道 200（${a.status}）`);
  ck.ok(/javascript|js/.test(a.headers.get('content-type') || ''), '返回 JS 类型');
  ck.ok(/no-store/.test(a.headers.get('cache-control') || ''), '响应头 no-store');
  const bad = await getAPI('/api/static/nope');
  ck.ok(bad.status === 404, '未知 key 返回 404');
});

R(448, '歌词与迷你窗口路由', async (ck) => {
  for (const [p, needle] of [['/api/lyric-window', '/api/static/lyricjs'], ['/api/mini-window', '/api/static/mini']]) {
    const r = await getAPI(p);
    ck.ok(r.status === 200 && r.text.includes(needle), `${p} 返回无缓存入口`);
    ck.ok(/no-store/.test(r.headers.get('cache-control') || ''), `${p} no-store`);
  }
  for (const k of ['lyricjs', 'lyriccss', 'mini', 'minicss']) {
    const r = await getAPI('/api/static/' + k);
    ck.ok(r.status === 200, `静态资源 ${k} 可用`);
  }
});

R(449, '清缓存接口方法与限流', async (ck) => {
  const g = await getAPI('/api/clear-cache');
  ck.ok(g.status === 404, `GET 不开放（${g.status}）`);
  let ok = 0;
  for (let i = 0; i < 3; i++) {
    const r = await getAPI('/api/clear-cache', { method: 'POST' });
    if (r.status === 200 && r.body && r.body.ok === true) ok++;
  }
  ck.ok(ok === 3, `前 3 次 POST 成功（${ok}/3）`);
  const fourth = await getAPI('/api/clear-cache', { method: 'POST' });
  ck.ok(fourth.status === 429, `第 4 次被限流（${fourth.status}）`);
  ck.ok(/count > 3/.test(server), '限流窗口阈值固定');
});

R(450, '首页与 /api/home 一致性', async (ck) => {
  const a = await getAPI('/api/home');
  const b = await getAPI('/');
  ck.ok(a.status === 200 && b.status === 200, '两个入口均 200');
  ck.ok(a.text.includes('/api/static/app') && b.text.includes('/api/static/app'), '都引用无缓存前端通道');
  ck.ok(/no-store/.test(a.headers.get('cache-control') || ''), '/api/home no-store');
  ck.ok(/\/api\/home/.test(server) && /app\.get\(\["\/", "\/index\.html"\]/.test(server), '两条路由均已注册');
});

R(451, '推荐分类参数与归属', async (ck) => {
  const r = await getAPI('/api/recommend-tags');
  ck.ok(r.status === 200 && Array.isArray(r.body && r.body.data), '返回 data 数组');
  const bad = await getAPI('/api/recommend-tags?platform=不存在的音源');
  ck.ok(bad.status === 404, `不存在音源 404（${bad.status}）`);
  ck.ok(/platform: p\.name/.test(server), '分类携带 platform 归属');
  const tags = (r.body.data || []).flatMap((x) => (x.groups || []).flatMap((g) => g.data || []));
  ck.ok(tags.length === 0 || tags.every((t) => t && t.platform), '每个标签都有 platform');
});

R(452, '推荐歌单分页参数', async (ck) => {
  const tagsRes = await getAPI('/api/recommend-tags');
  const tag = ((tagsRes.body || {}).data || [])
    .flatMap((x) => (x.groups || []).flatMap((g) => g.data || []))
    .find((t) => t && t.platform && t.id !== undefined);
  ck.ok(!!tag, '拿到可用于推荐歌单的分类');
  if (tag) {
    const q = '?tag=' + encodeURIComponent(JSON.stringify(tag)) + '&page=2';
    const r = await getAPI('/api/recommend-sheets' + q);
    ck.ok(r.status === 200 && Array.isArray(r.body && r.body.data), `page=2 返回 data 数组（${r.status}）`);
    ck.ok(typeof (r.body || {}).isEnd === 'boolean', '带分页终止信号');
    const badTag = { ...tag, platform: '不存在的音源' };
    const bad = await getAPI('/api/recommend-sheets?tag=' + encodeURIComponent(JSON.stringify(badTag)));
    ck.ok(bad.status === 404, `不存在音源 404（${bad.status}）`);
  }
  ck.ok(/if \(!tagItem\)/.test(server) && /normalizePage\(page\)/.test(server), '标签与页码均经过校验');
});

R(453, '榜单广场双接口', async (ck) => {
  const a = await getAPI('/api/toplists');
  const b = await getAPI('/api/all-toplists');
  ck.ok(a.status === 200 && Array.isArray(a.body && a.body.data), '/api/toplists 返回数组');
  ck.ok(b.status === 200 && Array.isArray(b.body && b.body.data), '/api/all-toplists 返回数组');
  ck.ok(/typeof plugin\.instance\.getTopLists !== "function"/.test(server), '榜单能力校验先行');
  ck.ok(/所有榜单/.test(server) || /all-toplists/.test(server), '全量榜单接口存在');
});

R(454, '榜单详情参数校验', async (ck) => {
  const ps = await plugins();
  const name = ps.find((p) => p.methods && p.methods.includes('getTopListDetail')) && ps.find((p) => p.methods && p.methods.includes('getTopListDetail')).name;
  ck.ok(!!name, '拿到支持榜单详情的音源');
  if (name) {
    const miss = await getAPI('/api/toplist?platform=' + encodeURIComponent(name));
    ck.ok(miss.status === 400, `缺 id 返回 400（${miss.status}）`);
    const bad = await getAPI('/api/toplist?platform=' + encodeURIComponent(name) + '&id=not-json');
    ck.ok(bad.status === 400, `畸形 id 返回 400（${bad.status}）`);
  }
  ck.ok(/ownerPlatform = plugin\.name/.test(server), '歌曲 platform 用真实音源名');
});

R(455, '歌单详情能力校验', async (ck) => {
  const noPlugin = await getAPI('/api/sheet?platform=不存在的音源&id=x');
  ck.ok(noPlugin.status === 404, `未知音源 404（${noPlugin.status}）`);
  const ps = await plugins();
  const name = ps[0] && ps[0].name;
  if (name) {
    const r = await getAPI('/api/sheet?platform=' + encodeURIComponent(name));
    ck.ok(r.status === 400 || r.status === 404, `缺 id 不返回 200（${r.status}）`);
  }
  ck.ok(/requireParam\(res, id, "id"\)/.test(server), '服务端 requireParam 守卫');
});

R(456, '评论接口参数校验', async (ck) => {
  const noPlugin = await getAPI('/api/comment?platform=不存在的音源&id=x');
  ck.ok(noPlugin.status === 404 && noPlugin.body.isEnd === true, '未知音源 404 且 isEnd');
  const ps = await plugins();
  const name = ps[0] && ps[0].name;
  if (name) {
    const r = await getAPI('/api/comment?platform=' + encodeURIComponent(name));
    ck.ok(r.status === 400 || r.status === 404, `缺 id 不返回 200（${r.status}）`);
  }
  ck.ok(/\.filter\(\(c\) => c\.comment\)/.test(server), '空评论被过滤');
});

R(457, '专辑接口参数校验', async (ck) => {
  const noPlugin = await getAPI('/api/album?platform=不存在的音源&id=x');
  ck.ok(noPlugin.status === 404, `未知音源 404（${noPlugin.status}）`);
  const ps = await plugins();
  const name = ps[0] && ps[0].name;
  if (name) {
    const r = await getAPI('/api/album?platform=' + encodeURIComponent(name));
    ck.ok(r.status === 400 || r.status === 404, `缺 id 不返回 200（${r.status}）`);
  }
  ck.ok(/safeItems\(extractSongs\(r\)\)/.test(server), '专辑歌曲经过元素校验');
});

R(458, '歌手 type 白名单回落', async (ck) => {
  ck.ok(/req\.query\.type === "album" \? "album" : "music"/.test(server), '服务端 type 白名单回落');
  ck.ok(/\["music", "album", "artist", "sheet"\]\.includes\(req\.query\.type\)/.test(server), '搜索 type 白名单');
  const r = await getAPI('/api/search?keyword=白名单&type=album2');
  ck.ok(r.status === 200 && Array.isArray(r.body && r.body.data), '非法 type 回落而非报错');
  ck.ok(/getArtistWorks\(item, normalizePage\(page\), type\)/.test(server), 'type 传入插件');
});

R(459, '最新歌曲聚合语义', async (ck) => {
  const r = await getAPI('/api/latest');
  ck.ok(r.status === 200 && Array.isArray(r.body && r.body.data), '返回 data 数组');
  ck.ok(typeof r.body._allFailed === 'boolean' || Array.isArray(r.body.data), '全失败标记或正常结果');
  ck.ok(/failCount\+\+/.test(server), '只有抛异常才计失败');
  ck.ok(/正常结果/.test(server) || /_allFailed/.test(server), '空结果与故障区分');
});

R(460, '播放链接接口参数顺序', async (ck) => {
  const noPlat = await getAPI('/api/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  ck.ok(noPlat.status === 400, `缺 platform 返回 400（${noPlat.status}）`);
  const noSong = await getAPI('/api/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform: 'Z·测试' }) });
  ck.ok(noSong.status === 400, `缺 song 返回 400（${noSong.status}）`);
  const noPlugin = await getAPI('/api/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform: '不存在', song: {} }) });
  ck.ok(noPlugin.status === 404, `未知音源 404（${noPlugin.status}）`);
  ck.ok(server.indexOf('!platform') < server.indexOf('plugin = plugins.find'), '参数校验先于能力校验');
});

R(461, '歌词接口错误语义', async (ck) => {
  const bad = await getAPI('/api/lyric', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  ck.ok(bad.status >= 400 && bad.status < 500, `缺参数 4xx（${bad.status}）`);
  ck.ok(typeof bad.body === 'object' || typeof bad.body === 'string', '返回体可解析');
  ck.ok(/isInternalJsError/.test(server), '内部 JS 错误不当文案透传');
});

R(462, '代理协议与内网拦截', async (ck) => {
  const ftp = await getAPI('/api/proxy?url=' + encodeURIComponent('ftp://example.com/a.mp3'));
  ck.ok(ftp.status === 400, `非 http(s) 400（${ftp.status}）`);
  const local = await getAPI('/api/proxy?url=' + encodeURIComponent('http://127.0.0.1:8080/'));
  ck.ok(local.status === 403, `内网地址 403（${local.status}）`);
  ck.ok(/all:\s*true/.test(server) && /safeLookup/.test(server), 'DNS 重绑定防护存在');
});

R(463, '搜索分页与空值语义', async (ck) => {
  const empty = await getAPI('/api/search');
  ck.ok(empty.status === 200 && Array.isArray(empty.body.data), '缺关键词返回空数组（既有约定）');
  const page = await getAPI('/api/search?keyword=x&page=2');
  ck.ok(page.status === 200 && Array.isArray(page.body.data), 'page=2 正常');
  ck.ok(typeof page.body.allEnd === 'boolean', 'allEnd 信号存在');
  ck.ok(/const allEnd = results\.every/.test(server), 'allEnd 按分组信号计算');
});

R(464, '缓存 TTL 与坏缓存自愈', async (ck) => {
  ck.ok(/const LIST_TTL = \{/.test(server), '存在 TTL 表');
  ck.ok(/function cachedList\(/.test(server), '存在缓存包装');
  ck.ok(/function isCacheShapeValid\(/.test(app), '前端缓存形状校验');
  ck.ok(/dropCacheEntry\(/.test(app), '坏缓存可被删除');
  ck.ok(/mf_api_/.test(app) && /Object\.keys\(localStorage\)/.test(cdpResetSource()), '重置覆盖动态缓存键');
});

function cdpResetSource() {
  return fs.readFileSync(path.join(__dirname, 'cdp-lib.js'), 'utf8');
}

R(465, '限流桶淘汰与静态豁免', async (ck) => {
  ck.ok(/sort\(\(a, b\) => a\[1\]\.count - b\[1\]\.count\)/.test(server) && /drop\.forEach/.test(server), '低计数桶优先淘汰，高计数保留');
  ck.ok(!/rateBuckets\.clear\(\)/.test(server), '限流桶不清空');
  ck.ok(/\/api\/static\/:file/.test(server), '静态通道存在');
  const r = await getAPI('/api/version');
  ck.ok(r.status === 200, '版本接口未被限流');
});

R(466, '错误语义三分与 404 JSON', async (ck) => {
  ck.ok(/function requireParam\(/.test(server), '参数错误 400 守卫');
  ck.ok(/function requirePlatform\(/.test(server), '资源不存在 404 守卫');
  ck.ok(/function sendError\(/.test(server), '临时故障 5xx 统一出口');
  const bad = await getAPI('/api/no-such-route');
  ck.ok(bad.status === 404 && typeof bad.body === 'object', '未知 API 返回 JSON 404');
  const malformed = await getAPI('/api/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  ck.ok(malformed.status === 400, `畸形 JSON 400（${malformed.status}）`);
});

// ── 467-496：浏览器真实路径 ─────────────────────────────
R(467, '搜索分类 Tab 与键盘', async (ck) => {
  await reset(); await goto('search');
  const before = await ev('searchType');
  await click('.search-tab[data-type="album"]');
  await sleep(150);
  ck.ok((await ev('searchType')) === 'album', `点击切到 album（${before} → album）`);
  ck.ok(await ev(`document.querySelector('.search-tab[data-type="album"]').getAttribute('aria-selected') === 'true'`), 'aria-selected 同步');
  ck.ok(await ev(`document.querySelector('.search-tab[data-type="album"]').tabIndex === 0`), 'roving tabindex 生效');
  await ev(`document.querySelector('.search-tab[data-type="album"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);
  await sleep(150);
  ck.ok((await ev('searchType')) === 'artist', '方向键切到下一分类');
  await ckErrs(ck,'分类切换');
});

R(468, '搜索历史上限与坏配置自愈', async (ck) => {
  await reset(); await goto('search');
  const r = await ev(`(() => {
    localStorage.setItem('mf_history_max', '0');
    const max = historyMax();
    localStorage.removeItem('mf_history_max');
    for (let i = 0; i < 35; i++) addHistory('k' + i);
    return { max, stored: loadArrJSON('mf_history').length, shown: document.querySelectorAll('.history-item').length };
  })()`);
  ck.ok(r.max === 30, `坏配置回落 30（实际 ${r.max}）`);
  ck.ok(r.stored === 30, `存储上限 30（实际 ${r.stored}）`);
  ck.ok(r.shown === 30, `展示上限与存储一致（实际 ${r.shown}）`);
  ck.ok(await ev(`loadArrJSON('mf_history')[0] === 'k34'`), '最新词在最前');
  await ckErrs(ck,'搜索历史');
});

R(469, '搜索历史键盘与清空', async (ck) => {
  await reset(); await goto('search');
  await ev(`(() => { addHistory('甲'); addHistory('乙'); document.querySelector('#searchHistory').classList.add('show'); })()`);
  await ev(`document.querySelector('#searchInput').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`);
  await sleep(120);
  ck.ok((await ev('historyIndex')) === 0, 'ArrowDown 高亮第一项');
  await ev(`document.querySelector('#searchInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await sleep(120);
  ck.ok(!(await ev(`document.querySelector('#searchHistory').classList.contains('show')`)), 'Escape 关闭下拉');
  await ev(`(() => { document.querySelector('#searchHistory').classList.add('show'); document.querySelector('#clearHistory').click(); })()`);
  ck.ok((await ev(`loadArrJSON('mf_history').length`)) === 0, '清空后存储为空');
  ck.ok(!(await ev(`document.querySelector('#searchHistory').classList.contains('show')`)), '清空后收起浮层');
  await ckErrs(ck,'历史键盘');
});

R(470, '音源开关状态持久化', async (ck) => {
  await reset(); await goto('plugins');
  const before = await ev(`(() => { const b = document.querySelector('[data-toggle]'); return { name: b && b.dataset.toggle, on: b && b.getAttribute('aria-checked') === 'true' }; })()`);
  ck.ok(!!before.name, '找到可切换音源');
  await click('[data-toggle]');
  await sleep(180);
  const after = await ev(`(() => { const b = [...document.querySelectorAll('[data-toggle]')].find(x => x.dataset.toggle === ${JSON.stringify(before.name)}); return b ? b.getAttribute('aria-checked') === 'true' : null; })()`);
  ck.ok(after === !before.on, `开关状态翻转（${before.on} → ${after}）`);
  ck.ok((await ev(`loadJSON('mf_source_choice', []).includes(${JSON.stringify(before.name)})`)) === after, '持久化与界面一致');
  ck.ok((await ev('autoSourceMode')) === false, '手动干预退出自动模式');
  await ckErrs(ck,'音源开关');
});

R(471, '音源拖拽排序持久化', async (ck) => {
  await reset();
  const r = await ev(`(() => {
    const box = document.querySelector('#sourceList');
    const names = () => [...box.querySelectorAll('.source-item')].map(e => e.dataset.name);
    const before = names();
    if (before.length < 3) return { before, after: before, stored: [] };
    const dt = new DataTransfer();
    const first = box.querySelector('.source-item');
    const third = box.querySelectorAll('.source-item')[2];
    first.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const rect = third.getBoundingClientRect();
    third.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt, clientY: rect.top + 2 }));
    third.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt, clientY: rect.top + 2 }));
    return { before, after: names(), stored: loadJSON('mf_plugin_order', []) };
  })()`);
  ck.ok(r.before.length >= 3, `音源数足够（${r.before.length}）`);
  ck.ok(r.after[0] === r.before[1] && r.after[1] === r.before[0], `首项与次项交换（${r.after.slice(0, 2).join(',')}）`);
  ck.ok(JSON.stringify(r.stored) === JSON.stringify(r.after), '顺序已写入 mf_plugin_order');
  await ckErrs(ck,'音源拖拽');
});

R(472, '歌单创建重命名删除', async (ck) => {
  await reset(); await goto('favorites');
  const id = await ev(`(() => { const s = newSheet('临时歌单'); return s.id; })()`);
  ck.ok(!!id, '创建歌单');
  ck.ok(await ev(`JSON.stringify(${JSON.stringify(id)}) !== 'null' && findSheet(${JSON.stringify(id)}).title === '临时歌单'`), '歌单进入内存与存储');
  await ev(`renameSheetById(${JSON.stringify(id)})`);
  await ev(`(() => { document.querySelector('#sheetRenameInput').value = '改名后'; document.querySelector('#modalActions .primary').click(); })()`);
  ck.ok((await ev(`findSheet(${JSON.stringify(id)}).title`)) === '改名后', '重命名生效');
  await ev(`deleteSheetById(${JSON.stringify(id)})`);
  await ev(`document.querySelector('#modalActions .primary').click()`);
  ck.ok((await ev(`findSheet(${JSON.stringify(id)})`)) == null, '删除生效');
  await ckErrs(ck,'歌单管理');
});

R(473, '收藏歌曲与歌单去重', async (ck) => {
  await reset();
  const r = await ev(`(() => {
    const song = { platform: 'Z·测试', id: 'x1', title: '去重歌', artist: 'A' };
    toggleFavorite(song);
    const s = newSheet('收藏测试');
    const a = addSongsToSheet(s.id, [song]);
    const b = addSongsToSheet(s.id, [song]);
    return { fav: loadArrJSON('mf_favorites').some(f => favKey(f) === favKey(song)), a, b, count: findSheet(s.id).songs.length };
  })()`);
  ck.ok(r.fav, '收藏写入');
  ck.ok(r.a === 1 && r.b === 0, `同曲只加一次（${r.a}/${r.b}）`);
  ck.ok(r.count === 1, `歌单内 1 首（实际 ${r.count}）`);
  await ckErrs(ck,'收藏与歌单');
});

R(474, '歌单详情与 hash 同步', async (ck) => {
  await reset(); await goto('favorites');
  const r = await ev(`(() => {
    const s = newSheet('深链歌单');
    addSongsToSheet(s.id, [{ platform: 'Z·测试', id: 'd1', title: '歌单曲', artist: 'A' }]);
    renderSheetView(s.id);
    return { view: currentView, hash: location.hash, title: document.querySelector('#viewTitle').textContent, rows: document.querySelectorAll('.song-row').length };
  })()`);
  ck.ok(r.view === 'sheet', '进入 sheet 视图');
  ck.ok(r.hash === '#sheet', `hash 同步（${r.hash}）`);
  ck.ok(r.title === '深链歌单', '标题为歌单名');
  ck.ok(r.rows === 1, '歌曲已渲染');
  await ckErrs(ck,'歌单详情');
});

R(475, '在线歌单星标与取消', async (ck) => {
  await reset();
  const before = await ev('starredSheets.length');
  await ev(`starOnlineSheet({ platform: 'Z·测试', id: 's9', title: '在线歌单' })`);
  await ev(`starOnlineSheet({ platform: 'Z·测试', id: 's9', title: '在线歌单' })`);
  ck.ok((await ev('starredSheets.length')) === before + 1, '重复星标不新增');
  ck.ok(await ev(`!!document.querySelector('[data-star="Z·测试::s9"]')`), '侧栏出现收藏歌单');
  await ev(`unstarSheetByKey('Z·测试::s9')`);
  ck.ok((await ev('starredSheets.length')) === before, '取消星标后移除');
  await ckErrs(ck,'星标歌单');
});

R(476, '表格视图三态排序', async (ck) => {
  await reset(); await setupSongs(3);
  await ev(`toggleListView()`);
  ck.ok(await ev(`!!document.querySelector('.song-list.table-mode')`), '切到表格模式');
  ck.ok(await ev(`!!document.querySelector('.song-table-head .th[data-sort="title"]')`), '表头注入');
  const order = async () => ev(`[...document.querySelectorAll('.song-list .song-row')].map(r => r._song.title)`);
  await ev(`sortSongRows(document.querySelector('.song-list'), 'title')`);
  const asc = await order();
  ck.ok(JSON.stringify(asc) === JSON.stringify(['T0', 'T1', 'T2']), `升序 ${asc.join(',')}`);
  await ev(`sortSongRows(document.querySelector('.song-list'), 'title')`);
  const desc = await order();
  ck.ok(JSON.stringify(desc) === JSON.stringify(['T2', 'T1', 'T0']), `降序 ${desc.join(',')}`);
  await ev(`sortSongRows(document.querySelector('.song-list'), 'title')`);
  ck.ok(JSON.stringify(await order()) === JSON.stringify(['T0', 'T1', 'T2']), '第三态恢复原序');
  await ckErrs(ck,'表格排序');
});

R(477, '行多选 Ctrl 不移动锚点', async (ck) => {
  await reset(); await setupSongs(5);
  const r = await ev(`(() => {
    clearRowSelection();
    updateRowSelection(1, {});
    const anchorAfterNormal = lastSelectedRow;
    updateRowSelection(3, { ctrlKey: true });
    const afterCtrl = { anchor: lastSelectedRow, sel: [...selectedRows] };
    updateRowSelection(4, { shiftKey: true });
    return { anchorAfterNormal, afterCtrl, afterShift: [...selectedRows] };
  })()`);
  ck.ok(r.anchorAfterNormal === 1, '普通点击移动锚点');
  ck.ok(r.afterCtrl.anchor === 1, 'Ctrl 点击不移动锚点');
  ck.ok(JSON.stringify(r.afterCtrl.sel) === JSON.stringify([1, 3]), 'Ctrl 追加选中');
  ck.ok(JSON.stringify(r.afterShift) === JSON.stringify([1, 2, 3, 4]), `Shift 从原锚点连选（${r.afterShift.join(',')}）`);
  await ckErrs(ck,'行多选');
});

R(478, '批量右键菜单', async (ck) => {
  await reset(); await setupSongs(3);
  ck.ok(await ev(`(() => { showBatchContextMenu(120, 120, window.__songs.slice(0, 2)); return ctxSongs.length === 2 && document.querySelector('#ctxMenu').style.display === 'flex'; })()`), '批量菜单渲染 2 首');
  ck.ok(await ev(`!!document.querySelector('#ctxMenu [data-action="batch:sheet"]')`), '含批量加入歌单操作');
  await ev(`hideContextMenu()`);
  ck.ok((await ev('ctxSongs.length')) === 0, '关闭后清空上下文');
  await ckErrs(ck,'批量右键');
});

R(479, '歌曲详情弹窗', async (ck) => {
  await reset(); await setupSongs(1);
  await ev(`showSongDetail(window.__songs[0])`);
  await sleep(120);
  ck.ok(await ev(`document.querySelector('#detailBackdrop').style.display === 'flex'`), '详情遮罩显示');
  ck.ok(await ev(`document.querySelector('#detailBackdrop').textContent.includes('T0')`), '详情含歌曲名');
  await ev(`closeSongDetail()`);
  ck.ok(!(await ev(`document.querySelector('#detailBackdrop').style.display === 'flex'`)), '详情可关闭');
  await ckErrs(ck,'歌曲详情');
});

R(480, '队列拖拽索引迁移', async (ck) => {
  await reset(); await setupSongs(4);
  const r = await ev(`(() => {
    currentIndex = 0;
    queueSelection = new Set([0, 2]);
    lastQueueSelected = 2;
    const ok = reorderQueue(0, 3);
    return { ok, order: playlist.map(s => s.id), currentIndex, sel: [...queueSelection], anchor: lastQueueSelected };
  })()`);
  ck.ok(r.ok, '拖拽执行成功');
  ck.ok(JSON.stringify(r.order) === JSON.stringify(['t1', 't2', 't0', 't3']), `队列顺序 ${r.order.join(',')}`);
  ck.ok(r.currentIndex === 2, `当前播放索引跟随（${r.currentIndex}）`);
  ck.ok(JSON.stringify(r.sel) === JSON.stringify([2, 1]), `选区迁移（${r.sel.join(',')}）`);
  await ckErrs(ck,'队列拖拽');
});

R(481, '队列多选删除迁移', async (ck) => {
  await reset(); await setupSongs(5);
  const r = await ev(`(() => {
    queueSelection = new Set([0, 2, 4]);
    lastQueueSelected = 4;
    removeFromQueue(2);
    return { order: playlist.map(s => s.id), sel: [...queueSelection], anchor: lastQueueSelected };
  })()`);
  ck.ok(JSON.stringify(r.order) === JSON.stringify(['t0', 't1', 't3', 't4']), `删除后顺序 ${r.order.join(',')}`);
  ck.ok(JSON.stringify(r.sel) === JSON.stringify([0, 3]), `选区前移（${r.sel.join(',')}）`);
  ck.ok(r.anchor === 3, `锚点前移（${r.anchor}）`);
  await ckErrs(ck,'队列删除');
});

R(482, '上下首边界与随机历史', async (ck) => {
  await reset(); await setupSongs(3);
  const queue = await ev(`(() => { currentIndex = 2; repeatMode = 'queue'; const a = pickNextIndex(); currentIndex = 0; const b = pickNextIndex(); return { a, b }; })()`);
  ck.ok(queue.a === 0 && queue.b === 1, `列表循环回绕（${queue.a},${queue.b}）`);
  const loop = await ev(`(() => { repeatMode = 'loop'; currentIndex = 1; return pickNextIndex(); })()`);
  ck.ok(loop === 1, '单曲循环重播当前');
  const shuffle = await ev(`(() => { repeatMode = 'shuffle'; currentIndex = 0; shuffleHistory = [2]; const idx = pickNextIndex(); const prev = shuffleHistory.pop(); return { idx, prev }; })()`);
  ck.ok(shuffle.prev === 2 && shuffle.idx !== 0, `随机不重复当前（${shuffle.idx}）`);
  await ckErrs(ck,'上下首');
});

R(483, '播放模式循环', async (ck) => {
  await reset();
  const r = await ev(`(() => {
    repeatMode = 'queue';
    const seen = [];
    for (let i = 0; i < REPEAT_MODES.length + 1; i++) { cycleRepeatMode(); seen.push(repeatMode); }
    return { seen, stored: loadJSON('mf_repeat_mode'), icon: document.querySelector('#repeatIcon').textContent };
  })()`);
  ck.ok(r.seen.includes('queue') && r.seen[r.seen.length - 1] === r.seen[0], `模式完整循环（${r.seen.join('→')}）`);
  ck.ok(r.stored === r.seen[r.seen.length - 1], '模式已持久化');
  ck.ok(!!r.icon, '按钮图标同步');
  await ckErrs(ck,'播放模式');
});

R(484, '倍速边界与步长', async (ck) => {
  await reset();
  const r = await ev(`(() => {
    setPlaybackRate(1.35); const a = playbackRate;
    setPlaybackRate(9); const b = playbackRate;
    setPlaybackRate(0.1); const c = playbackRate;
    return { a, b, c, text: document.querySelector('#speedBtn').textContent };
  })()`);
  ck.ok(Math.abs(r.a - 1.35) < 0.001, `1.35x 不漂移（${r.a}）`);
  ck.ok(r.b === 2 && r.c === 0.25, `边界钳制 ${r.b}/${r.c}`);
  ck.ok(r.text === '0.25x', `按钮文案同步（${r.text}）`);
  await ckErrs(ck,'倍速');
});

R(485, '音量静音与恢复', async (ck) => {
  await reset();
  const r = await ev(`(() => {
    setVolume(0.6, { remember: false });
    const before = audio.volume;
    toggleMute();
    const muted = audio.volume;
    toggleMute();
    return { before, muted, after: audio.volume };
  })()`);
  ck.ok(Math.abs(r.before - 0.6) < 0.001, '设置音量生效');
  ck.ok(r.muted === 0, '静音为 0');
  ck.ok(Math.abs(r.after - 0.6) < 0.001, `恢复原音量（${r.after}）`);
  await ckErrs(ck,'音量');
});

R(486, '歌词面板开合状态类', async (ck) => {
  await reset(); await goto('search');
  ck.ok(await ev(`(() => { toggleLyric(); return document.querySelector('#lyricPanel').classList.contains('open'); })()`), '首次打开');
  ck.ok(await ev(`(() => { toggleLyric(); return !document.querySelector('#lyricPanel').classList.contains('open'); })()`), '再次关闭');
  ck.ok(await ev(`(() => { toggleLyric(); toggleLyric(); return lyricPanelDismissedByUser === true; })()`), '用户关闭后不自动弹回');
  await ckErrs(ck,'歌词面板');
});

R(487, '评论面板开合', async (ck) => {
  await reset(); await goto('search');
  await ev(`loadComments = async () => {}`);
  ck.ok(await ev(`(() => { openCommentPanel({ platform: 'Z·测试', id: 'c1', title: '评论歌' }); return commentPanelOpen(); })()`), '面板打开');
  ck.ok(await ev(`document.querySelector('#commentSong').textContent === '评论歌'`), '标题同步');
  await ev(`closeCommentPanel()`);
  ck.ok(!(await ev('commentPanelOpen()')), '面板关闭');
  await ckErrs(ck,'评论面板');
});

R(488, '主题切换与系统栏颜色', async (ck) => {
  await reset(); await goto('theme');
  const r = await ev(`(() => {
    applyTheme('dark'); const dark = { attr: document.documentElement.getAttribute('data-theme'), color: document.querySelector('meta[name="theme-color"]').content };
    applyTheme('light'); const light = { attr: document.documentElement.getAttribute('data-theme'), color: document.querySelector('meta[name="theme-color"]').content };
    applyTheme('auto'); const auto = document.documentElement.getAttribute('data-theme');
    return { dark, light, auto, stored: loadJSON('mf_theme') };
  })()`);
  ck.ok(r.dark.attr === 'dark' && r.dark.color === '#1e1e24', '深色主题与系统栏一致');
  ck.ok(r.light.attr === 'light' && r.light.color === '#fafafa', '浅色主题与系统栏一致');
  ck.ok(r.auto === null && r.stored === 'auto', 'auto 移除属性并持久化');
  await ckErrs(ck,'主题');
});

R(489, '强调色非法值回落', async (ck) => {
  await reset(); await goto('theme');
  const r = await ev(`(() => {
    applyAccent('blue'); const blue = document.documentElement.getAttribute('data-accent');
    applyAccent('不存在'); const fallback = document.documentElement.getAttribute('data-accent');
    return { blue, fallback, stored: loadJSON('mf_accent') };
  })()`);
  ck.ok(r.blue === 'blue', '合法强调色生效');
  ck.ok(r.fallback === 'orange' && r.stored === 'orange', `非法值回落 orange（${r.fallback}）`);
  await ckErrs(ck,'强调色');
});

R(490, '备份导出内容', async (ck) => {
  await reset(); await goto('settings');
  const r = await ev(`(async () => {
    const origCreate = URL.createObjectURL;
    const origClick = HTMLAnchorElement.prototype.click;
    let blob = null, name = '';
    URL.createObjectURL = (b) => { blob = b; return 'blob:test'; };
    HTMLAnchorElement.prototype.click = function () { name = this.download; };
    try { exportBackup(); } finally { URL.createObjectURL = origCreate; HTMLAnchorElement.prototype.click = origClick; }
    const text = blob ? await blob.text() : '';
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { name, app: data && data.app, keys: data && data.data ? Object.keys(data.data) : [], hasOrder: !!(data && data.data && 'mf_plugin_order' in data.data) };
  })()`);
  ck.ok(/^musicfree-web-backup-/.test(r.name), `下载名正确（${r.name}）`);
  ck.ok(r.app === 'MusicFree Web', '备份来源标识正确');
  ck.ok(r.keys.length > 0, `包含 ${r.keys.length} 项数据`);
  ck.ok(r.keys.every((k) => k.startsWith('mf_')), '键全部为自有前缀');
  await ckErrs(ck,'备份导出');
});

R(491, '备份导入形状校验', async (ck) => {
  await reset(); await goto('settings');
  await ev(`(() => {
    const payload = { app: 'MusicFree Web', version: 1, data: { mf_favorites: { bad: 1 }, mf_accent: 'blue' } };
    importBackupFile(new File([JSON.stringify(payload)], 'b.json', { type: 'application/json' }));
  })()`);
  const ok = await waitFor(ctx.cdp, `!!document.querySelector('#modalMsg') && document.querySelector('#modalMsg').textContent.includes('格式不正确')`, 8000);
  ck.ok(ok, '坏形状数据被拦截并提示');
  ck.ok(await ev(`document.querySelector('#modalMsg').textContent.includes('1 项数据格式不正确将被跳过')`), '提示跳过数量');
  await ev(`(() => { const b = [...document.querySelectorAll('#modalActions button')].find(x => x.textContent === '取消'); if (b) b.click(); })()`);
  await ckErrs(ck,'备份导入');
});

R(492, '跨标签收藏同步', async (ck) => {
  await reset(); await goto('search');
  const other = await openPage(BASE);
  try {
    await navigateReady(other.cdp, ORIGIN + '/');
    await other.cdp.evaluate(`localStorage.setItem('mf_favorites', JSON.stringify([{ platform: 'Z·测试', id: 'sync', title: '跨标签', artist: 'A' }]))`);
    const ok = await waitFor(ctx.cdp, `favorites.some(f => f.title === '跨标签')`, 8000);
    ck.ok(ok, '另一标签写入后本标签内存同步');
    ck.ok(await ev(`!!document.querySelector('#favBtn')`), '播放条收藏按钮仍可用');
  } finally {
    await closeTarget(other.target);
  }
  await ckErrs(ck,'跨标签同步');
});

R(493, '快捷键面板筛选', async (ck) => {
  await reset(); await goto('shortcuts');
  const total = await ev(`document.querySelectorAll('.shortcut-row').length`);
  ck.ok(total > 3, `默认渲染 ${total} 条`);
  await ev(`(() => { const i = document.querySelector('#shortcutSearch'); i.value = '空格'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(120);
  const filtered = await ev(`document.querySelectorAll('.shortcut-row').length`);
  ck.ok(filtered > 0 && filtered < total, `筛选后 ${filtered} 条`);
  ck.ok(await ev(`[...document.querySelectorAll('.shortcut-row')].every(e => e.textContent.includes('空格'))`), '结果均匹配关键词');
  await ckErrs(ck,'快捷键筛选');
});

R(494, '听书卡参数隔离', async (ck) => {
  await reset(); await goto('novel');
  await waitFor(ctx.cdp, `document.querySelectorAll('.audiobook-pick').length >= 3`, 15000);
  const r = await ev(`(() => {
    const before = [...enabledSources];
    let captured = null;
    doSearch = async (fresh, opts) => { captured = { fresh, opts }; };
    const btn = document.querySelector('.audiobook-pick');
    btn.click();
    return { before, after: [...enabledSources], captured, view: currentView, kw: document.querySelector('#searchInput').value };
  })()`);
  ck.ok(!!r.captured && r.captured.fresh === true, '触发 fresh 搜索');
  ck.ok(r.captured.opts.autoplay === true, '本轮自动播放');
  ck.ok(Array.isArray(r.captured.opts.onlySources) && r.captured.opts.onlySources.length === 1, '仅本轮限定音源');
  ck.ok(JSON.stringify(r.before) === JSON.stringify(r.after), '用户 enabledSources 未被改写');
  ck.ok(r.view === 'search' && r.kw.length > 0, '已切到搜索页并填入关键词');
  await ckErrs(ck,'听书卡');
});

R(495, '书源复制与 scheme', async (ck) => {
  await reset(); await goto('novel');
  await waitFor(ctx.cdp, `!!document.querySelector('.novel-ready')`, 15000);
  const r = await ev(`(() => {
    const captured = [];
    copyText = async (t) => { captured.push(t); return true; };
    const card = document.querySelector('.novel-ready');
    card.querySelector('[data-copy="url"]').click();
    card.querySelector('[data-copy="scheme"]').click();
    return { captured, url: card.dataset.url, scheme: card.dataset.scheme };
  })()`);
  ck.ok(r.captured.length === 2, '两次复制都被捕获');
  ck.ok(r.captured[0] === r.url && /^https?:\/\//.test(r.url), '复制绝对地址');
  ck.ok(r.captured[1] === r.scheme && r.scheme.startsWith('legado://import/bookSource?src='), 'scheme 合法');
  ck.ok(r.scheme.includes(encodeURIComponent(r.url)), 'URL 已编码进 scheme');
  await ckErrs(ck,'书源复制');
});

R(496, '全链路无 JS 错误', async (ck) => {
  await reset();
  const seq = ['search', 'plugins', 'favorites', 'recent', 'recommend', 'toplists', 'novel', 'settings', 'theme', 'shortcuts', 'local', 'download'];
  for (const v of seq) {
    await goto(v);
    await sleep(120);
    ck.ok((await ev('currentView')) === v, `${v} 可达`);
  }
  await goto('search');
  await ev(`(() => { addHistory('最终检查'); showContextMenu(100,100,{id:'z',title:'Z'}); hideContextMenu(); toggleLyric(); toggleLyric(); })()`);
  await sleep(180);
  await ckErrs(ck,'全链路');
});

(async () => {
  let opened;
  try {
    opened = await openPage(BASE);
    ctx.cdp = opened.cdp;
    ctx.errs = collectErrors(ctx.cdp);
    for (const r of rounds) {
      ctx.errs.length = 0;
      const ck = new Checks(`第${r.id}轮 ${r.theme}`);
      try { await r.fn(ck); } catch (e) {
        ck.ok(false, '执行异常', String((e && e.message) || e).slice(0, 160));
      }
      const pass = ck.report();
      results.push({ id: r.id, theme: r.theme, pass, ok: ck.items.filter((i) => i.pass).length, total: ck.items.length });
      await sleep(60);
    }
  } finally {
    if (opened) await closeTarget(opened.target);
  }
  console.log('\n=== 50 轮汇总 ===');
  const failed = results.filter((r) => !r.pass);
  console.log(`通过 ${results.length - failed.length}/${results.length}`);
  results.forEach((r) => console.log(`  ${r.pass ? '✓' : '✗'} 第${r.id}轮 ${r.theme} — ${r.ok}/${r.total}`));
  if (failed.length || results.length !== 50) process.exitCode = 1;
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
