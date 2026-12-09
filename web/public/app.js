const $ = (id) => document.getElementById(id);
const audio = $("audio");
let plugins = [];
let enabledSources = new Set();
let sourceStatus = loadObjJSON("mf_source_status"); // 音源实测状态：ok / fail / empty
loadFailsJSON(); // 启动即校验一次：坏计数表必须为后续写入让路
// 推荐音源种子：自动模式冷启动（无实测状态）时按此顺序优先选取。
// 搜索后 sourceStatus 会按真实结果更新，自动模式据此动态切换（失效源剔除、可用源纳入）。
const PREFERRED_SOURCES = ["Z·网易云", "Z·哔哩哔哩", "好听轻音乐", "猫耳FM"];
/**
 * 插件能力的中文标签。
 * 桌面端 plugin-table 直接显示英文方法名（supportedMethod），对普通用户不友好；
 * 这里给出中文说明，未知方法回退到原名（不隐藏信息）。
 */
const METHOD_LABELS = {
  search: "搜索",
  getMediaSource: "播放",
  getLyric: "歌词",
  getMusicComments: "评论",
  getTopLists: "榜单",
  getTopListDetail: "榜单详情",
  getMusicSheetInfo: "歌单",
  getRecommendSheetTags: "推荐分类",
  getRecommendSheetsByTag: "推荐歌单",
  getAlbumInfo: "专辑",
  getArtistWorks: "歌手作品",
  getMusicInfo: "歌曲信息",
  importMusicItem: "导入歌曲",
  importMusicSheet: "导入歌单",
  getFavoriteList: "收藏列表",
  getPlayListSong: "播放列表",
};
/** 能力标签：中文优先，未知方法保留原名 */
function methodLabels(methods) {
  const list = Array.isArray(methods) ? methods : [];
  return list.map((m) => METHOD_LABELS[m] || m);
}
const AUTO_SOURCE_LIMIT = 6;                            // 自动模式最多启用的音源数，避免全源搜索拖慢
const FAIL_THRESHOLD = 3;                               // 连续失败多少次判定音源失效（计数封顶在此值）
let autoSourceMode = loadJSON("mf_auto_sources", true); // 自动音源模式，默认开启
// 播放失败后的兜底策略：对齐桌面端 setting-view/PlayMusic 的 playError（pause / skip），
// web 额外保留 auto（自动换源，本站默认，比桌面端更积极）
const PLAY_ERROR_MODES = ["auto", "pause", "skip"];
let playErrorMode = PLAY_ERROR_MODES.includes(loadJSON("mf_play_error", "auto")) ? loadJSON("mf_play_error", "auto") : "auto";
// 自动加载更多：对齐桌面端 normal.autoLoadMore，滚到搜索结果底部自动翻下一页
let autoLoadMore = loadJSON("mf_auto_load_more", false) === true;
// 搜索大小写敏感：对齐桌面端 playMusic.caseSensitiveInSearch。
let caseSensitiveSearch = loadJSON("mf_case_sensitive", false) === true;
// 音质档位与缺失策略：对齐桌面端 defaultQuality / whenQualityMissing。
const QUALITY_ORDER = ["low", "standard", "high", "super"];
// 音质档位的显示文案。必须定义在使用点之前：原来它在文件末尾（6900+ 行），
// 而 resolveMediaUrl 在 1400+ 行就用到了 QUALITY_LABELS —— 靠函数延迟求值侥幸没炸，
// 一旦有人改成模块顶层立即调用就是 TDZ 报错。上移到 QUALITY_ORDER 旁边。
const QUALITY_LABELS = {
  low: { full: "低音质", short: "低" },
  standard: { full: "标准", short: "标" },
  high: { full: "高音质", short: "高" },
  super: { full: "无损", short: "无" },
};
const QUALITY_FALLBACK_MODES = ["lower", "higher", "skip"];
const savedQualityMissing = loadJSON("mf_quality_missing", "lower");
let qualityMissingMode = QUALITY_FALLBACK_MODES.includes(savedQualityMissing) ? savedQualityMissing : "lower";
// 点击歌曲列表的行为：对齐桌面端 playMusic.clickMusicList。
// normal = 追加到当前队列并播放；replace = 用整个列表替换队列（Web 原有默认）。
const CLICK_MODES = ["normal", "replace"];
const savedClickMode = loadJSON("mf_click_mode", "replace");
let clickMusicList = CLICK_MODES.includes(savedClickMode) ? savedClickMode : "replace";
// 触发放歌的鼠标动作：对齐桌面端「单击只选中、双击才播放」。
// Web 默认保留单击播放（触屏没有双击），但桌面端用户可以在设置里切到双击。
const PLAY_TRIGGER_MODES = ["single", "double"];
const savedPlayTrigger = loadJSON("mf_play_trigger", "single");
let playTriggerMode = PLAY_TRIGGER_MODES.includes(savedPlayTrigger) ? savedPlayTrigger : "single";
let playlist = [];
let currentIndex = -1;
// DOM 行索引与队列索引在「追加到队列」模式下会分叉：
// 当前歌在 playlist 末尾，但用户点击的是列表第 i 行，高亮/滚动必须跟 DOM 行。
let currentRowIndex = -1;
// ── 播放模式 / 倍速 / 队列：对齐桌面端 track-player 的 RepeatMode ──
// 桌面端三态：queue-repeat（列表循环）/ loop（单曲循环）/ shuffle（随机）。
// 持久化，刷新后保持；随机模式维护历史栈，让「上一首」仍能回到刚听过的那首。
const REPEAT_MODES = ["queue", "loop", "shuffle"];
const REPEAT_META = {
  queue: { icon: "🔁", label: "列表循环" },
  loop: { icon: "🔂", label: "单曲循环" },
  shuffle: { icon: "🔀", label: "随机播放" },
};
let repeatMode = loadJSON("mf_repeat_mode", "queue");
if (!REPEAT_MODES.includes(repeatMode)) repeatMode = "queue";
let shuffleHistory = [];
/** 随机播放的「上一首」历史按队列索引记录。队列结构变化（重排/删除/换列表/排序）
 *  必须同步迁移，否则索引还指向旧位置，manualPrev() 会跳到完全无关的歌。 */
function remapShuffleHistory(mapIndex) {
  shuffleHistory = shuffleHistory.map(mapIndex).filter((i) => Number.isInteger(i) && i >= 0);
}
/**
 * 队列被整体替换后，把所有「按索引存储」的派生状态一次性迁到新位置。
 * 按 favKey 认歌：被删掉的歌直接丢弃，剩下的按新下标重排。
 *
 * 之前每处改 playlist 的代码都各写一遍迁移，结果新加路径时反复漏掉
 * （随机历史 → 表格排序 → 删除本地歌，每轮都补一次）。统一到这里：
 * shuffleHistory / queueSelection / lastQueueSelected / selectedRows / lastSelectedRow
 * 都是同一份列表的索引视图，必须一起变。
 */
/**
 * 按「旧下标 → 新下标」迁移所有按索引存储的派生状态。
 * 队列重排/单删/批删是按位置搬动同一份数组（playlist 与 window.__songs 是同一个引用），
 * 列表行多选也指向这份数组 —— 只迁队列侧会让 selectedRows 指向别的歌，
 * 批量加入歌单/下载/删除就会作用在用户没选过的行上。统一走这里，不再逐点补漏。
 * mapIndex 返回 -1 表示该位置已被移除。
 */
function remapSelectionStates(mapIndex) {
  remapShuffleHistory(mapIndex);
  queueSelection = new Set([...queueSelection].map(mapIndex).filter((i) => i >= 0));
  if (lastQueueSelected >= 0) lastQueueSelected = mapIndex(lastQueueSelected);
  selectedRows = new Set([...selectedRows].map(mapIndex).filter((i) => i >= 0));
  if (lastSelectedRow >= 0) lastSelectedRow = mapIndex(lastSelectedRow);
}
function remapQueueIndexes(oldList, newList) {
  const positions = new Map();
  newList.forEach((s, i) => { const k = favKey(s); if (!positions.has(k)) positions.set(k, i); });
  const mapOld = (i) => {
    const old = oldList[i];
    if (!old) return -1;
    const k = favKey(old);
    return positions.has(k) ? positions.get(k) : -1;
  };
  remapSelectionStates(mapOld);
}
let playbackRate = Number(loadJSON("mf_playback_rate", 1));
if (!(playbackRate >= 0.25 && playbackRate <= 2)) playbackRate = 1;
// 桌面歌词独立窗口的通道状态必须放在文件顶部：syncPlayBtn() 在顶层启动代码里
// 就会调用广播函数，若变量声明留在后面的歌词段会触发 TDZ ReferenceError。
const DL_CHANNEL_NAME = "musicfree-desktop-lyric";
let dlChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(DL_CHANNEL_NAME) : null;
let dlWindow = null;
let dlTimer = 0;
// 迷你播放器：与桌面歌词不同的独立通道，避免两个窗口互相收到对方的消息
const MINI_CHANNEL_NAME = "musicfree-mini";
// BroadcastChannel 是同源广播，多个本站标签页共享同一频道。用实例 ID 给消息打归属，
// 迷你窗口只认打开它的那个主窗口的状态，避免两个标签页同时播歌时显示来回跳。
const MINI_TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36); // 本标签页实例 ID，桌面歌词与迷你窗口两个频道共用
let miniChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(MINI_CHANNEL_NAME) : null;
let miniWindow = null;
let miniTimer = 0;
// 列表视图：card（默认，紧凑卡片）/ table（对齐桌面端的可排序表格）
let listViewMode = loadJSON("mf_list_view", "card") === "table" ? "table" : "card";
// 表格隐藏列：对齐桌面端 normal.musicListColumnsShown 的 duration/platform 两项。
// 只认这两个值，坏配置（字符串/数字/嵌套对象）一律回退为空数组，避免 .includes 抛错。
const HIDABLE_COLS = ["duration", "platform"];
const HIDABLE_LABELS = { duration: "时长", platform: "音源" };
const savedHiddenCols = loadJSON("mf_hidden_cols", []);
let hiddenCols = Array.isArray(savedHiddenCols) ? savedHiddenCols.filter((c) => HIDABLE_COLS.includes(c)) : [];
// 当前播放的歌曲快照：onplay 事件里拿不到"是哪首歌"，
// 必须在这里存一份，才能在真正开始播放时记入最近播放。
let currentSong = null;
let lrcLines = [];
let lastLyric = -1;   // 当前高亮的歌词行索引：-1 = 未高亮
let lyricFollow = true; // 是否自动把当前歌词滚到视野中央：用户手动滚动时暂停
// 歌词字号：14px 为默认，范围 11~26px。用 CSS 变量下发到 .lyric-content，
// 字号变化不需要重渲染歌词 DOM。
const LYRIC_FONT_DEFAULT = 14;
const LYRIC_FONT_MIN = 8;
const LYRIC_FONT_MAX = 32;
let lyricFontSize = Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN,
  Number(loadJSON("mf_lyric_font", LYRIC_FONT_DEFAULT)) || LYRIC_FONT_DEFAULT));
// 歌词颜色与描边：对齐桌面端 Lyric 设置的 fontColor / strokeColor。
// 用 CSS 变量下发，改色不重渲染歌词 DOM（重渲染会丢滚动位置与高亮）。
// 颜色值必须是合法 hex：外部写入的坏值会让整条 CSS 声明失效，歌词退回默认色。
const LYRIC_COLOR_KEY = "mf_lyric_color";
const LYRIC_STROKE_KEY = "mf_lyric_stroke";
function normHexColor(v, fallback) {
  const s = String(v == null ? "" : v).trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}
let lyricColor = normHexColor(loadJSON(LYRIC_COLOR_KEY, ""), "#e8e8ef");
let lyricStroke = normHexColor(loadJSON(LYRIC_STROKE_KEY, ""), "transparent");
let currentView = "search";
let playToken = 0; // 防止并发播放解析竞态
let altSources = [];   // 试听片段的换源候选
let altIndex = -1;     // -1 = 当前原音源
let originalSource = null;
// 换源前的原歌快照：切到候选（翻唱/现场版）会覆盖 playlist 当前行与 currentSong，
// 切回原音源时必须能还原，否则「听着原音源的试听片段，收藏/最近播放记的却是候选版」。
let originalSongBeforeAlt = null;
let playRetryDone = false;  // 当前歌曲是否因音频加载失败强制刷新过（防无限重试）
let audioSrcToken = 0;      // 当前 audio.src 是在哪个 playToken 下设置的：
                            // 切歌后旧 URL 的加载失败也会触发 audio.onerror，
                            // 而 onerror 若直接用 currentIndex，就会把「上一首的失败」
                            // 算到「当前这一首」头上 —— 给好端端的源误标记为失效。
                            // 靠这个令牌把过期的错误挡在门外。
let hlsInstance = null;     // m3u8 音源（如猫耳FM）的 HLS 实例
let hlsWatchdog = null;     // HLS 加载兜底计时器：hls.js 的 fatal 事件可能丢失（worker/DRM），超时后必须主动换源
let mseUrl = null;          // fMP4 音源（如B站）的 MediaSource blob URL
let mseSource = null;       // 当前 MediaSource 实例：切歌/降级时必须显式关闭，否则内部缓冲不释放
let mseAbort = null;        // 当前 MSE 数据下载的 AbortController：切歌时中止，避免白下一整个音频
let msePending = false;     // MSE 正在异步加载中：此时 audio.onerror 不得触发 setAudioSource 重解析
                            // （setAudioSource 会 stopMse 移除 SourceBuffer，令进行中的 appendBuffer 抛错）
let mseReady = false;       // MSE 数据已 append 完成：此后播放期错误应交回 onerror 自动换源
let failedAltUrls = new Set(); // 已试失败的换源候选 URL：避免自动换源反复选中同一个坏源
let altFailTries = 0;       // 同一首歌的自动换源尝试次数：超过上限说明整条链路都不通，停止重试
let activeAlt = null;       // 当前实际在播的换源候选 {platform, song}：切音质时据此恢复，避免被悄悄切回原试听源
const ALT_MAX_TRIES = 3;
let searchSeq = 0;          // 搜索请求序号：旧响应不得覆盖新关键词结果
let listSeq = 0;            // 列表加载序号：快切视图后旧响应不得覆盖新页面
let altSearchSeq = 0;       // 换源搜索序号：同 token 下试听后台搜索与失败兜底搜索会并发，旧结果不得覆盖新结果
let searchHistory = loadArrJSON("mf_history");
let favorites = loadArrJSON("mf_favorites");
/**
 * 收藏/去重的键。
 *
 * 必须处理 id 缺失：部分插件返回的歌曲没有 id 字段，若直接拼成 `${platform}::${id}`，
 * 该源下的所有歌都会得到同一个键（"platform::undefined"）——
 * 收藏其中一首等于收藏全部，取消收藏会连带取消别的歌。
 * 缺 id 时退化成用「歌名+歌手+专辑」组合键，至少能区分不同的歌。
 *
 * 兼容旧数据：早期版本用 `${platform}::${id}` 且 id 缺失时得到 "platform::undefined"。
 * 新键带上 "name:" 前缀，与旧键不会碰撞 —— 旧的坏数据自然失效（它本来就是坏的）。
 */
/**
 * 歌曲的唯一键。
 *
 * 兜底分支（没有 id）只用 title + artist，与 sameSong 的判定规则**必须一致**：
 * 两个函数规则不同时会出现「同一首歌算出来是两个键」——
 * 比如收藏时用含 album 的键、收藏列表里那条记录没 album 字段，
 * 再点一次取消就取消不掉，变成重复收藏。
 *
 * 不用 album 是因为老数据（本次修复前存的收藏）没有这个字段，
 * 带上它会让那些收藏「消失」（key 变了）。title+artist 更稳。
 */
function favKey(s) {
  const platform = s?.platform || "";
  const id = s?.id;
  if (id !== undefined && id !== null && id !== "") return `${platform}::${id}`;
  const name = `${s?.title || ""}|${s?.artist || ""}`;
  return `${platform}::name:${name}`;
}
/**
 * 判断两首歌是不是同一首。
 * 与 favKey 同一套规则：id 缺失时不能只比 undefined（会把所有缺 id 的歌都当成同一首）。
 */
function sameSong(a, b) {
  if (!a || !b) return false;
  if (a.platform !== b.platform) return false;
  const aid = a.id, bid = b.id;
  const hasA = aid !== undefined && aid !== null && aid !== "";
  const hasB = bid !== undefined && bid !== null && bid !== "";
  // 一首有 id 一首没有：无法确定是同一首（id 缺失的那首可能是任意歌），判为不同
  if (hasA !== hasB) return false;
  if (hasA) return String(aid) === String(bid);
  // 两首都没有 id：只能靠歌名+歌手比对
  return (a.title || "") === (b.title || "") && (a.artist || "") === (b.artist || "");
}
// 最近播放：与"搜索历史"是两回事 —— 搜索历史记的是搜过什么，最近播放记的是放过什么。
// 播放器缺这一块时用户只能靠记忆回忆"上次那首叫什么"，换设备更是完全找不回。
const RECENT_MAX = 100;   // 上限 100 条：够回溯，又不至于把 localStorage 撑爆
let recentPlays = loadArrJSON("mf_recent_plays");
// 已下载标记：桌面端 MusicDownloaded 常驻在歌曲行操作区。
// 缓存成 Set 避免每渲染一行都遍历下载记录；写入下载记录时统一失效。
let downloadedKeys = null;
function downloadedKeysSet() {
  if (!downloadedKeys) {
    downloadedKeys = new Set(loadArrJSON("mf_downloads")
      .filter((d) => d && d.status === "done" && d.key).map((d) => d.key));
  }
  return downloadedKeys;
}
function invalidateDownloadedKeys() { downloadedKeys = null; }
/**
 * 单曲下载状态：对齐桌面端 MusicDownloaded 的三态图标。
 *   done    → ✓ 已下载
 *   pending → ⧗ 下载中（含等待解析与失败可重试）
 *   none    → ⬇ 可下载
 * 只看 status 为 done 的才算已下载；pending/fail 都还允许再点一次重下。
 *
 * 结果按 favKey 缓存：一次搜索 88 行，若每行都去 parse 一遍 localStorage，
 * 就是 88 次 JSON.parse + 数组过滤 —— 渲染耗时随行数线性放大。
 * 下载记录变化时（persistDownloads）统一失效缓存。
 */
let downloadStateCache = null;
let downloadStateRaw = null;
/**
 * 下载状态表：用「localStorage 原始字符串」做缓存键。
 * 只在 persistDownloads 里失效缓存是不够的 —— 备份导入、另一标签页写入、
 * 用户在 DevTools 里改值都会让缓存与存储不一致（行内标记与真实状态对不上）。
 * 原始字符串一变就重建缓存，既避免每行都 parse 一遍（88 行 = 88 次 JSON.parse），
 * 又保证外部改动立刻可见。
 */
function downloadStateMap() {
  let raw = "";
  try { raw = localStorage.getItem("mf_downloads") || ""; } catch { raw = ""; }
  if (!downloadStateCache || downloadStateRaw !== raw) {
    const map = new Map();
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        list.forEach((d) => {
          if (!d || !d.key) return;
          if (d.status === "done") map.set(d.key, "done");
          else if (!map.has(d.key)) map.set(d.key, d.status === "pending" || d.status === "waiting" || d.status === "downloading" ? "pending" : "none");
        });
      }
    } catch { /* 坏 JSON：按无下载处理 */ }
    downloadStateCache = map;
    downloadStateRaw = raw;
  }
  return downloadStateCache;
}
function downloadStateOf(song) {
  if (!song) return "none";
  return downloadStateMap().get(favKey(song)) || "none";
}

/** 统一切换当前歌曲列表：playlist 必须与界面展示的 __songs 同步，否则"下一首"会播放上一个视图的歌 */
function setCurrentList(songs) {
  const prev = playlist[currentIndex];
  // 过滤掉 null/undefined 等脏数据：插件偶发返回空项时，
  // 后续 s.id / s.platform 访问会抛 TypeError，整个列表渲染中断。
  const next = (Array.isArray(songs) ? songs : []).filter((s) => s && typeof s === "object");
  // 整份队列被替换：旧历史里的索引属于另一批歌，保留下来会让随机模式「上一首」
  // 按旧位置跳进新列表（甚至越界）。但同一批歌重渲染（切表格/卡片视图）不该
  // 丢掉历史，所以只在列表确实变化时清空。
  const sameList = next.length === playlist.length && next.every((s, i) => sameSong(s, playlist[i]));
  if (!sameList) shuffleHistory = [];
  playlist = next;
  window.__songs = playlist;
  // 队列被整个替换：多选是按索引存的，旧索引现在指向的是新列表里的别的歌，
  // 不清掉的话批量删除/加入歌单会作用到错误对象。
  clearQueueSelection();
  // 列表行多选同样按索引存：队列换了列表，行索引就指向别的歌了。
  // 只在换了的时候清 —— 同一个列表重播/重渲染不能被清掉。
  if (!sameList) clearRowSelection();
  // 队列面板开着时立即反映新列表，不用等下一次点击
  if ($("queuePanel") && $("queuePanel").classList.contains("open")) renderQueue();
  else if ($("queueCount")) $("queueCount").textContent = String(playlist.length);
  if (prev) {
    const idx = playlist.findIndex((s) => sameSong(s, prev));
    currentIndex = idx; // 当前歌不在新列表时置 -1，下次点"下一首"从新列表第 1 首开始
  } else {
    currentIndex = -1;
  }
  currentRowIndex = currentIndex;
}
// ── 播放模式 / 倍速 ───────────────────────────────────
function syncRepeatBtn() {
  const btn = $("repeatBtn");
  if (!btn) return;
  const meta = REPEAT_META[repeatMode];
  $("repeatIcon").textContent = meta.icon;
  btn.title = meta.label;
  btn.setAttribute("aria-label", `播放模式：${meta.label}`);
  // 非默认的两种模式给个激活态，一眼能看出当前不是列表循环
  btn.classList.toggle("on", repeatMode !== "queue");
}
function cycleRepeatMode() {
  repeatMode = REPEAT_MODES[(REPEAT_MODES.indexOf(repeatMode) + 1) % REPEAT_MODES.length];
  saveJSON("mf_repeat_mode", repeatMode);
  shuffleHistory = [];
  syncRepeatBtn();
  toast(`播放模式：${REPEAT_META[repeatMode].label}`);
}
function setPlaybackRate(rate) {
  // 步长 0.05：避免浮点累积出 1.3500000000000001 这种脏值
  playbackRate = Math.min(2, Math.max(0.25, Math.round(Number(rate) * 20) / 20));
  audio.playbackRate = playbackRate;
  saveJSON("mf_playback_rate", playbackRate);
  const text = playbackRate.toFixed(2) + "x";
  if ($("speedBtn")) { $("speedBtn").textContent = text; $("speedBtn").classList.toggle("on", playbackRate !== 1); }
  if ($("speedValue")) $("speedValue").textContent = text;
  if ($("speedRange")) $("speedRange").value = String(playbackRate);
  // 常用档按钮的选中态要跟着变，否则 1.25x 时没有按钮亮起
  document.querySelectorAll("#speedPresets .speed-preset").forEach((b) => {
    b.classList.toggle("active", Math.abs(playbackRate - Number(b.dataset.speed)) < 0.001);
  });
}

// ── 播放队列面板（对齐桌面端 Panel/PlayList）─────────────────
let queueDragFrom = -1;
let queueDropIndex = -1;
/** 拖拽重排：维持与桌面端 DragReceiver._onDrop 相同的插入语义 */
function reorderQueue(from, to) {
  const n = playlist.length;
  if (from < 0 || from >= n || to < 0 || to > n || from === to) return false;
  const insert = to > from ? to - 1 : to;
  if (insert === from) return false;
  const playingIndex = currentIndex;
  const moved = playlist.splice(from, 1)[0];
  // 正在播的歌没有重新解析，只是它在数组里的位置变了 —— 索引必须跟着走，
  // 否则「下一首」会从错误的位置开始，甚至重播/跳过当前歌。
  if (playingIndex === from) currentIndex = insert;
  else if (from < playingIndex && insert >= playingIndex) currentIndex--;
  else if (from > playingIndex && insert <= playingIndex) currentIndex++;
  playlist.splice(insert, 0, moved);
  // 多选是「按索引」存的，重排后必须跟着迁移到新位置，否则选中的是别的歌，
  // 批量删除/加入歌单会作用到错误对象；Shift 连选的锚点同理。
  const mapIndex = (i) => {
    if (i === from) return insert;
    if (from < i && i <= insert) return i - 1;
    if (from > i && i >= insert) return i + 1;
    return i;
  };
  remapSelectionStates(mapIndex);
  window.__songs = playlist;
  renderQueue();
  return true;
}
function clearQueueDropHint() {
  document.querySelectorAll("#queueList .drop-before, #queueList .drop-after")
    .forEach((el) => el.classList.remove("drop-before", "drop-after"));
}
function bindQueueDrag() {
  const list = $("queueList");
  if (!list || list._dragBound) return;
  list._dragBound = true;
  list.addEventListener("dragstart", (e) => {
    const row = e.target.closest && e.target.closest(".queue-row");
    if (!row) return;
    queueDragFrom = Number(row.dataset.i);
    queueDropIndex = queueDragFrom;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", String(queueDragFrom)); } catch {}
    }
    requestAnimationFrame(() => row.classList.add("dragging"));
  });
  list.addEventListener("dragover", (e) => {
    if (queueDragFrom < 0) return;
    e.preventDefault();
    const row = e.target.closest && e.target.closest(".queue-row");
    clearQueueDropHint();
    if (!row) { queueDropIndex = playlist.length; return; }
    const i = Number(row.dataset.i);
    const rect = row.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    queueDropIndex = after ? i + 1 : i;
    row.classList.add(after ? "drop-after" : "drop-before");
  });
  list.addEventListener("drop", (e) => {
    if (queueDragFrom < 0) return;
    e.preventDefault();
    const from = queueDragFrom;
    const to = queueDropIndex;
    queueDragFrom = -1;
    queueDropIndex = -1;
    clearQueueDropHint();
    if (reorderQueue(from, to)) toast("播放顺序已更新");
  });
  list.addEventListener("dragend", () => {
    queueDragFrom = -1;
    queueDropIndex = -1;
    clearQueueDropHint();
    document.querySelectorAll("#queueList .dragging").forEach((el) => el.classList.remove("dragging"));
  });
}
function renderQueue() {
  const list = $("queueList");
  if (!list) return;
  bindQueueDrag();
  $("queueCount").textContent = String(playlist.length);
  $("queueTotal").textContent = String(playlist.length);
  renderQueueCover();
  renderQueueBatchBar();
  if (!playlist.length) {
    list.innerHTML = `<div class="queue-empty">队列是空的 · 在歌曲列表里点「下一首播放」添加</div>`;
    return;
  }
  list.innerHTML = playlist.map((s, i) => `
    <div class="queue-row${i === currentIndex ? " playing" : ""}${queueSelection.has(i) ? " selected" : ""}" data-i="${i}" draggable="true" tabindex="0" role="button" aria-label="拖动排序；播放：${esc(s.title || "未命名")}"${queueSelection.has(i) ? ' aria-selected="true"' : ""}>
      <span class="q-index">${i === currentIndex ? "♪" : i + 1}</span>
      <div class="q-main">
        <div class="q-title">${esc(s.title || "未命名")}</div>
        <div class="q-artist">${esc(s.artist || "未知歌手")}${s.platform ? " · " + esc(s.platform) : ""}</div>
      </div>
      <button class="q-remove" data-remove="${i}" title="从队列移除" aria-label="从队列移除">✕</button>
    </div>`).join("");
}
/**
 * 队列封面头：对齐桌面端 Panel/PlayList 的 coverHeader。
 * 桌面端是面板上移盖住顶栏露出当前歌曲封面；Web 的队列面板是独立侧滑，
 * 等价做法是在面板顶部加一条当前歌曲信息（封面 + 歌名 + 歌手），让用户
 * 打开队列时立刻知道「现在在放哪首」，而不是只看到一串列表。
 */
function renderQueueCover() {
  const head = $("queueCoverHead");
  if (!head) return;
  const song = currentSong;
  if (!song) {
    head.hidden = true;
    return;
  }
  head.hidden = false;
  const art = song.artwork ? escUrl(proxy(song.artwork)) : "";
  const img = $("queueCoverArt");
  // 有封面才设 src；无封面时移除 src 并隐藏，否则残留的旧封面会误导用户
  if (art) { img.src = art; img.hidden = false; } else { img.removeAttribute("src"); img.hidden = true; }
  $("queueCoverTitle").textContent = song.title || "未命名";
  $("queueCoverSub").textContent = `${song.artist || "未知歌手"}${song.platform ? " · " + song.platform : ""}`;
}

// ── 队列多选（对齐桌面端 PlayList 的 Ctrl+A / Shift / Ctrl）────
// 队列索引与列表索引是两套，不能复用 selectedRows：
// 同一个歌可能在搜索结果里是第 3 行、在队列里是第 1 行。
let queueSelection = new Set();
let lastQueueSelected = -1;
function clearQueueSelection() { queueSelection = new Set(); lastQueueSelected = -1; }
function applyQueueSelection() {
  const list = $("queueList");
  if (!list) return;
  list.querySelectorAll(".queue-row").forEach((row) => {
    const on = queueSelection.has(Number(row.dataset.i));
    row.classList.toggle("selected", on);
    row.setAttribute("aria-selected", String(on));
  });
  renderQueueBatchBar();
}
function updateQueueSelection(i, evt) {
  if (i < 0 || i >= playlist.length) return;
  if (evt.shiftKey) {
    const start = lastQueueSelected >= 0 ? lastQueueSelected : i;
    queueSelection = new Set();
    for (let k = Math.min(start, i); k <= Math.max(start, i); k++) queueSelection.add(k);
  } else if (evt.ctrlKey || evt.metaKey) {
    if (queueSelection.has(i)) queueSelection.delete(i);
    else queueSelection.add(i);
    // 队列的普通点击是「播放该歌」（见 queueList.onclick），不是「选中」——
    // 所以锚点只能靠修饰键点击建立。若这里不更新锚点，
    // 队列的锚点永远是 -1，Shift 连选只能选中当前一行（功能退化）。
    // 列表侧则相反：普通点击是「选中+播放」，锚点由普通点击建立，Ctrl 不动它。
    // 两侧的点击语义本就不同，锚点来源自然不同 —— 都是「最后一次建立选择意图的行」。
    lastQueueSelected = i;
  } else {
    queueSelection = new Set([i]);
    lastQueueSelected = i;
  }
  applyQueueSelection();
}
/** 批量操作条：没有选中时隐藏 */
function renderQueueBatchBar() {
  const bar = $("queueBatchBar");
  if (!bar) return;
  const n = queueSelection.size;
  bar.hidden = n === 0;
  $("queueBatchCount").textContent = `已选 ${n} 首`;
  const all = $("queueSelectAll");
  if (all) all.textContent = n > 0 && n === playlist.length ? "取消全选" : "全选";
}
/** 取选中的队列条目（按索引升序） */
function selectedQueueSongs() {
  return [...queueSelection].filter((i) => i >= 0 && i < playlist.length).sort((a, b) => a - b).map((i) => playlist[i]);
}
function toggleQueuePanel(force) {
  const panel = $("queuePanel");
  if (!panel) return;
  const open = typeof force === "boolean" ? force : !panel.classList.contains("open");
  panel.classList.toggle("open", open);
  $("queueScrim").classList.toggle("show", open);
  if (open) {
    closeLyric(); // 与歌词面板互斥：两个都从右侧滑出会叠在一起
    renderQueue();
  }
}
function closeQueue() { toggleQueuePanel(false); }
/** 加入队列：供右键菜单「下一首播放」等入口复用，不打断当前播放 */
function addToQueue(songs, quiet = false) {
  const items = (Array.isArray(songs) ? songs : [songs]).filter((s) => s && typeof s === "object");
  if (!items.length) return;
  playlist.push(...items);
  window.__songs = playlist;
  renderQueue();
  // 列表点击「追加到队列」会紧接着播放这首，此时再弹一条「已加入队列」是噪音。
  if (!quiet) toast(`已加入播放队列 ${items.length} 首`);
}
function removeFromQueue(index) {
  if (index < 0 || index >= playlist.length) return;
  playlist.splice(index, 1);
  window.__songs = playlist;
  if (index < currentIndex) currentIndex--;
  else if (index === currentIndex) currentIndex = -1; // 正在播的那首被移除：不打断播放，但不再高亮
  // 多选是按索引存的，移除后后面所有项都前移一位，不迁移就会「选中的是别的歌」，
  // 批量删除/加入歌单会作用到错误对象。队列侧与列表侧（window.__songs 就是 playlist）
  // 必须一起迁，统一走 remapSelectionStates；被移除的那项本身要从选区里去掉。
  remapSelectionStates((i) => (i === index ? -1 : i > index ? i - 1 : i));
  renderQueue();
}
/** 自动下一首的目标索引；单曲循环由 onended 单独处理（-1 = 重播当前） */
function pickNextIndex() {
  if (!playlist.length) return -1;
  if (repeatMode === "loop") return currentIndex;
  if (repeatMode === "shuffle") {
    if (playlist.length === 1) return 0;
    let idx;
    do { idx = Math.floor(Math.random() * playlist.length); } while (idx === currentIndex);
    return idx;
  }
  return (currentIndex + 1) % playlist.length;
}
/** 手动下一首：随机模式记录历史，「上一首」才能原路返回 */
function manualNext() {
  if (!playlist.length) return;
  if (repeatMode === "shuffle" && currentIndex >= 0) shuffleHistory.push(currentIndex);
  playIndex(pickNextIndex());
}
function manualPrev() {
  if (!playlist.length) return;
  if (repeatMode === "shuffle" && shuffleHistory.length) {
    const idx = shuffleHistory.pop();
    if (idx >= 0 && idx < playlist.length) { playIndex(idx); return; }
  }
  const i = currentIndex < 0 ? 0 : (currentIndex - 1 + playlist.length) % playlist.length;
  playIndex(i);
}

/** 视图内异步加载的过期校验：切了视图或有更新的请求发出后，旧响应一律丢弃 */
function viewToken() { return { view: currentView, seq: ++listSeq }; }
function isViewStale(t) { return t.view !== currentView || t.seq !== listSeq; }

// ── 自动播放解锁：必须在用户手势中同步执行 ─────────────────
// 浏览器（尤其 Safari/Chrome）只允许在用户手势上下文中调用 play()。
// 点击歌曲后要异步解析音源，等 play() 时手势已失效 → 被拦截。
// 解法：在任意点击/按键的第一时间用静音音频解锁，之后异步 play() 即可通过。
let audioUnlocked = false;
let unlockCtx = null;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  // 用 data URI 的极短静音 WAV，避免网络请求；muted 保证用户听不到
  const silentSrc = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
  try {
    const tmp = new Audio(silentSrc);
    tmp.muted = true;
    tmp.volume = 0;
    tmp.play().catch(() => {});
  } catch (e) { /* 不支持时降级：靠显式按钮放行 */ }
  // Safari/iOS 还需要 AudioContext 在手势中 resume 一次（只建一次，避免累积）
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      unlockCtx = unlockCtx || new Ctx();
      if (unlockCtx.state === "suspended") unlockCtx.resume().catch(() => {});
    }
  } catch (e) { /* ignore */ }
}
// 捕获阶段监听，保证在任何业务逻辑（含异步前的同步代码）之前执行
["pointerdown", "keydown", "touchstart"].forEach((evt) => {
  document.addEventListener(evt, unlockAudio, { capture: true, passive: true });
});

/** 统一的播放入口：先确保已解锁，再 play；被拦截则显示显式放行按钮 */
async function safePlay(el) {
  // 注意：不要 await 解锁过程 —— 等待会让 play() 脱离手势上下文，反而被拦截
  unlockAudio();
  try {
    await (el || audio).play();
    hidePlayGate();
    return true;
  } catch (e) {
    // 自动播放被浏览器策略拦截 → 显示遮罩让用户点一次（这次是真实手势）
    if (e && e.name === "NotAllowedError") showPlayGate(el || audio);
    else toast("播放失败：" + (e?.message || "未知错误"), "error");
    return false;
  }
}

function showPlayGate(el) {
  const gate = $("playGate");
  if (!gate) return;
  const wasHidden = gate.style.display === "none";
  gate._target = el || audio;
  gate.style.display = "flex";
  // 全屏遮罩出现后 Tab 不能停留在背后的控件上；把焦点放到唯一的操作按钮。
  if (wasHidden) {
    gate._prevFocus = document.activeElement !== document.body ? document.activeElement : null;
    // 上一次拦截失败会把按钮改成「关闭遮罩」出口；再次弹出时必须恢复成可播放，
    // 否则用户只能关掉遮罩，永远没法从这里显式放行。
    resetPlayGateButton();
    if ($("playGateBtn")) $("playGateBtn").focus();
  }
}
function hidePlayGate() {
  const gate = $("playGate");
  if (!gate || gate.style.display === "none") return;
  gate.style.display = "none";
  const prev = gate._prevFocus;
  gate._prevFocus = null;
  if (prev && prev.isConnected) prev.focus();
}
// 遮罩按钮：这次点击是真实手势，直接对目标播放
async function playGateRetry() {
  unlockAudio();
  const target = $("playGate")._target || audio;
  try {
    await target.play();
    hidePlayGate();
    toast("已开始播放");
  } catch (e) {
    // 遮罩是全屏固定层（inset:0），不隐藏会把整个页面锁死，用户点不到任何东西。
    // 这里给出「关闭」出口：用户可关闭遮罩后自行换源/重试。
    toast("仍无法播放：" + (e?.message || "未知错误") + "，可关闭遮罩后换源重试", "error");
    const btn = $("playGateBtn");
    if (btn) {
      btn.textContent = "✕ 关闭遮罩";
      btn.onclick = () => { hidePlayGate(); toast("已关闭遮罩，可点击歌曲重试或使用「换源」"); };
    }
  }
}
/** 每次遮罩重新出现都把按钮复位成「允许播放」，不继承上一次失败的关闭态 */
function resetPlayGateButton() {
  const btn = $("playGateBtn");
  if (!btn) return;
  if (btn.textContent !== "▶ 允许播放") btn.textContent = "▶ 允许播放";
  btn.onclick = playGateRetry;
}
resetPlayGateButton();

function loadJSON(key, fallback) {
  // 不能用 `|| fallback`：会把 false / 0 / "" 这些合法值误判为缺失
  // （mf_auto_sources=false、volume=0 曾被吞掉，刷新后强制复原）
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
/** 读对象型持久化状态：数组/字符串/数字一律当作不存在。
 *  坏形状若混进计数表，`(fails[p] || 0) + 1` 会拼出 "abc1"，
 *  Math.min 得到 NaN，失败计数从此永不生效且再也自愈不了。 */
function loadObjJSON(key) {
  const v = loadJSON(key, {});
  if (v && typeof v === "object" && !Array.isArray(v)) return v;
  // 自愈：坏形状直接删掉，避免每次读取重复判断，也避免备份把坏值带到别的设备
  try { localStorage.removeItem(key); } catch { /* 隐私模式忽略 */ }
  return {};
}
/** 数组型状态（收藏/历史/歌单/下载/折叠组/缓存索引）同理：坏形状会让
 *  .map / .filter / new Set 直接抛错，整页脚本中断。 */
function loadArrJSON(key) {
  const v = loadJSON(key, []);
  if (Array.isArray(v)) return v;
  try { localStorage.removeItem(key); } catch { /* 隐私模式忽略 */ }
  return [];
}
/** 失败计数表：外层是对象还不够，每个值必须是非负有限数。
 *  {"猫耳FM":"abc"} 会让 (fails[p] || 0) + 1 拼成 "abc1"，Math.min 得到 NaN。 */
function loadFailsJSON() {
  const raw = loadObjJSON("mf_source_fails");
  const out = {};
  let dirty = false;
  for (const [k, v] of Object.entries(raw)) {
    if (Number.isFinite(v) && v >= 0) out[k] = v;
    else dirty = true;
  }
  if (dirty) saveJSON("mf_source_fails", out);
  return out;
}
/**
 * 写入 localStorage。
 * @returns {boolean} 是否真的写进去了
 *
 * 返回值不是多余的：配额写满时清了 API 缓存再重试，**第二次仍可能失败**
 * （隐私模式、单条数据本身超限）。原来这里静默吞掉异常，
 * 结果是：用户点收藏 → toast 显示「已收藏」→ 实际没存上，刷新就没了。
 * 调用方需要知道失败，才能给用户正确的提示。
 */
function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    // 配额写满（多由 API 缓存占满）时，先清掉 API 缓存再重试一次，
    // 否则收藏/历史会静默丢失，用户却看到"已收藏"提示。
    if (e && (e.name === "QuotaExceededError" || e.code === 22)) {
      try {
        clearApiCache();
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch { /* 隐私模式或仍然超限：交给调用方处理 */ }
    }
    return false;
  }
}

// ── 导航状态持久化：刷新后停留在上一个操作页面 ──────────────
// 保存当前视图 + 子页面（榜单详情 / 歌单歌曲 / 推荐分类）+ 搜索关键词。
// 刷新时由 restoreNav() 精确重建；恢复过程中用 navRestoring 抑制写回，避免覆盖。
const NAV_KEY = "mf_nav_state";
let navRestoring = false;
function saveNav(state) {
  if (navRestoring) return;
  try {
    // 合并写：整体覆盖会丢掉子页面状态（榜单详情/歌单歌曲），
    // 且新视图渲染完触发 scroll 时会把上一个视图的滚动位置写进来。
    const old = getNav() || {};
    const next = { ...old, ...state };
    // 显式置 null 才能覆盖掉旧值（JSON.stringify 会丢掉 undefined）
    for (const k of Object.keys(state)) if (state[k] === undefined) next[k] = null;
    localStorage.setItem(NAV_KEY, JSON.stringify(next));
  } catch { /* 隐私模式忽略 */ }
}
function getNav() {
  try { return JSON.parse(localStorage.getItem(NAV_KEY)); } catch { return null; }
}
// 滚动位置随导航状态一起保存（节流），刷新后滚回原处
// 按视图分别记录：单一 scrollY 会被上一个视图的位置污染，刷新后恢复到错误位置
let scrollSaveTimer = null;
window.addEventListener("scroll", () => {
  if (navRestoring) return;
  clearTimeout(scrollSaveTimer);
  scrollSaveTimer = setTimeout(() => {
    const nav = getNav();
    if (!nav) return;
    nav.scrollY = window.scrollY;
    nav.scrollByView = { ...(nav.scrollByView || {}), [currentView]: window.scrollY };
    try { localStorage.setItem(NAV_KEY, JSON.stringify(nav)); } catch { /* ignore */ }
  }, 150);
  // 自动加载更多的触发已改为 IntersectionObserver（见 bindAutoLoadMore）：
  // 靠 scroll 事件在「结果不足一屏、页面不可滚动」时永远不触发。
}, { passive: true });

/**
 * 轻提示。
 * @param {string} msg  文案
 * @param {string} type 类型（error/info 等，空为普通）
 * @param {number} ms   停留毫秒；0 表示常驻（调用方需自行移除），
 *                      用于「正在导入…」这类需要持续显示的进度提示。
 */
function toast(msg, type = "", ms = 2600) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show" + (type ? " toast-" + type : "");
  clearTimeout(toast._t);
  if (ms > 0) toast._t = setTimeout(() => t.classList.remove("show"), ms);
}

/**
 * 通用提示弹窗。用于音源自动降级 / 换源等需要用户明确感知的事件。
 * @param {Object}   opt
 * @param {string}   opt.icon     顶部图标（emoji）
 * @param {string}   opt.title    标题
 * @param {string}   opt.message  正文
 * @param {string}   opt.hint     次要说明（灰色小字，可空）
 * @param {Array}    opt.buttons  [{label, primary, onClick}]
 * @param {number}   opt.autoClose 毫秒，0 表示不自动关闭
 * @param {boolean}  opt.priority 高优先级：会覆盖已打开的弹窗。
 *   用户主动触发的确认框（清空收藏等）应为 true；
 *   系统自动弹的（音源降级）应为 false —— 否则自动弹窗会把用户正在看的
 *   确认框顶掉，用户点了「清空收藏」却看到「音源已降级」，确认框凭空消失。
 */
function showModal(opt) {
  const m = $("modal");
  if (!m) return;
  const isPriority = !!opt.priority;
  // 覆盖规则：
  //  - 没有弹窗打开 → 直接显示
  //  - 新弹窗是高优先级（用户主动点的确认框）→ 覆盖当前弹窗
  //  - 当前弹窗是高优先级 → 低优先级的自动弹窗不覆盖它，
  //    否则「音源降级」会把用户正在看的「确认清空收藏」顶掉，
  //    用户点了确认却什么都没发生（确认框凭空消失）。
  //    这种情况改用 toast 提示，不打断当前操作。
  //  - 双方都是低优先级 → 正常覆盖（同一个降级提示更新内容）
  if (m.style.display !== "none") {
    // 已经在提示同类信息就别刷屏
    if (showModal._lastTitle === opt.title) return;
    // 当前是高优先级弹窗（用户正在做确认），低优先级的自动弹窗不能覆盖它
    if (!isPriority && showModal._priority) {
      toast(opt.title || "提示", "error");
      return;
    }
  }
  showModal._priority = isPriority;
  showModal._lastTitle = opt.title;
  // 记录打开前的焦点，关闭后归还：否则键盘用户会被丢回 document.body，
  // 下一次 Tab 从页面顶部重新开始，找不到刚才的操作位置。
  // 弹窗已打开时不要覆盖——那时 activeElement 是弹窗内的按钮。
  if (m.style.display === "none" && document.activeElement && document.activeElement !== document.body) {
    showModal._prevFocus = document.activeElement;
  }
  $("modalIcon").textContent = opt.icon || "ℹ️";
  $("modalTitle").textContent = opt.title || "提示";
  $("modalMsg").innerHTML =
    `<div>${esc(opt.message || "")}</div>` +
    (opt.hint ? `<div class="modal-hint">${esc(opt.hint)}</div>` : "");
  const acts = $("modalActions");
  acts.innerHTML = "";
  (opt.buttons || [{ label: "知道了", primary: true }]).forEach((b) => {
    const btn = document.createElement("button");
    btn.textContent = b.label;
    if (b.primary) btn.className = "primary";
    btn.onclick = () => { hideModal(); if (b.onClick) b.onClick(); };
    acts.appendChild(btn);
  });
  m.style.display = "flex";
  // 焦点进入弹窗：直接聚焦首个按钮，键盘用户可立即 Enter 确认。
  // 没有按钮时聚焦卡片本身（tabindex=-1 由 HTML 提供）。
  const firstBtn = acts.querySelector("button") || $("modalCard");
  if (firstBtn) firstBtn.focus();
  // 点击遮罩空白处关闭（点卡片内部不关）
  if (!showModal._bound) {
    m.addEventListener("click", (ev) => { if (ev.target === m) hideModal(); });
    // Tab 焦点圈在弹窗内：否则 Tab 会跑到弹窗背后的页面上，
    // 用户看不见焦点在哪，还可能误操作被遮住的按钮。
    document.addEventListener("keydown", (ev) => {
      if (m.style.display === "none" || ev.key !== "Tab") return;
      const btns = [...acts.querySelectorAll("button")];
      if (!btns.length) return;
      const first = btns[0], last = btns[btns.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });
    showModal._bound = true;
  }
  clearTimeout(showModal._t);
  if (opt.autoClose) showModal._t = setTimeout(hideModal, opt.autoClose);
}
function hideModal() {
  const m = $("modal");
  if (!m || m.style.display === "none") return;
  m.style.display = "none";
  // 优先级标记要跟着弹窗一起清掉：否则下次弹出的自动弹窗会被当成
  // "要覆盖一个高优先级弹窗"而拒绝显示。
  showModal._priority = false;
  showModal._lastTitle = null;
  // 焦点归还给打开弹窗前的元素（若仍在 DOM 中）
  const prev = showModal._prevFocus;
  showModal._prevFocus = null;
  if (prev && prev.isConnected) prev.focus();
}

/**
 * 自定义弹窗（歌曲详情 / 歌词关联）共用的焦点与滚动管理。
 * 这两个弹窗是手写 display:flex，之前绕过了 showModal 的焦点约定：
 * 焦点进去后 Tab 会跑到被遮罩盖住的页面，关闭后也回不到原来的按钮。
 */
const CUSTOM_DIALOGS = ["detailBackdrop", "lyricLinkBackdrop"];
let dialogPrevFocus = null;
function openDialog(backdrop, focusEl) {
  if (!backdrop) return;
  if (backdrop.style.display === "none") {
    dialogPrevFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  }
  backdrop.style.display = "flex";
  document.body.classList.add("dialog-open");
  if (focusEl) focusEl.focus({ preventScroll: true });
}
function closeDialog(backdrop) {
  if (!backdrop || backdrop.style.display === "none") return;
  backdrop.style.display = "none";
  // 两个弹窗理论上互斥，但只要还有一个开着就不能解滚动锁/抢焦点。
  if (CUSTOM_DIALOGS.some((id) => { const el = $(id); return el && el.style.display !== "none"; })) return;
  document.body.classList.remove("dialog-open");
  const prev = dialogPrevFocus;
  dialogPrevFocus = null;
  if (prev && prev.isConnected && prev.offsetParent !== null) prev.focus({ preventScroll: true });
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  const open = CUSTOM_DIALOGS.map((id) => $(id)).find((el) => el && el.style.display !== "none");
  if (!open) return;
  const f = [...open.querySelectorAll('button, input, select, a[href], [tabindex="0"]')]
    .filter((el) => !el.disabled && el.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!open.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
});

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/**
 * URL 属性值转义：除了 HTML 实体，还要挡 javascript: / vbscript: / data: 这类伪协议。
 *
 * 为什么需要：esc() 只做 HTML 转义，esc("javascript:alert(1)") 原样输出。
 * 放进 href/src 时浏览器会执行它 —— 这是 XSS 的经典绕过路径。
 * 当前的 href 全是内部常量，但只要将来有人加一个外部链接就可能中招，
 * 所以在这里补一层纵深防御：不是 http/https/data:image/blob 的 URL 一律清空。
 */
function escUrl(u) {
  const s = String(u ?? "").trim();
  if (!s) return "";
  // 相对地址本站一律放行
  if (s.startsWith("/") || s.startsWith("#") || s.startsWith("?")) return esc(s);
  // 去空白与控制字符：\u0000-\u001f 里的字符会被浏览器忽略，
  // "java\tscript:" 这种靠插入控制字符绕过协议检查的写法必须一起挡掉。
  const lower = s.toLowerCase().replace(/[\s\u0000-\u001f]/g, "");
  if (/^(javascript|vbscript|file):/.test(lower)) return "";
  if (/^data:/.test(lower) && !/^data:image\//.test(lower)) return "";
  return esc(s);
}

/** 封面加载失败时换成与原来同尺寸的 ♪ 占位，而不是留一个 25% 透明度的碎图图标 */
function imageFallback(el, cls) {
  if (!el || !el.isConnected) return;
  const ph = document.createElement("div");
  ph.className = cls + " art-failed-ph";
  ph.textContent = "♪";
  ph.setAttribute("aria-hidden", "true");
  el.replaceWith(ph);
}
// HTML 里写的是内联 onerror="imageFallback(...)"，内联属性在全局作用域执行，
// 普通函数声明不在 window 上 → 抛 ReferenceError（图片加载失败时占位图不生效）。
window.imageFallback = imageFallback;
/**
 * 给容器里的封面 img 绑定加载失败兜底。
 *
 * 不用内联 onerror="imageFallback(...)"：内联属性在全局作用域执行，
 * 普通函数声明不在 window 上 → ReferenceError（占位图不生效）。
 * 而且内联属性是**事件监听器**：搜索结果 88 行就是 88 个内联监听器，
 * 每重绘一次就新建一批（旧节点等 GC 才回收），内存峰值与渲染成本都被放大。
 * 统一在这里用 addEventListener 绑定，同样能兜底，且不占内联监听器名额。
 */
function bindArtFallback(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll("img[data-art]").forEach((img) => {
    if (img._artFallbackBound) return;
    img._artFallbackBound = true;
    img.addEventListener("error", () => imageFallback(img, img.dataset.art), { once: true });
  });
}

/**
 * 秒 → "m:ss"。
 *
 * 边界处理：
 *  - 非有限值（NaN / Infinity）：audio.duration 在流式加载时是 Infinity → 显示 0:00
 *  - 负数：Math.floor(-30 % 60) = -30，padStart 补不出效果 → 会显示 "-1:-30" 这种鬼样子。
 *    插件返回的脏数据里确实有负时长，必须夹到 0。
 *  - 秒数取整：用 Math.round 而不是 floor —— floor 会把 59.9 秒显示成 0:59，
 *    进度条每秒跳一次时看起来"卡住不动"。round 让最后一秒的显示更贴近真实时间。
 */
function fmtTime(s) {
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return "0:00";
  const total = Math.round(n);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/**
 * 生成代理 URL。
 *
 * 不是所有图片/音频地址都该走代理：
 *  - data: URI（插件返回的内联 base64 图）走代理必然 400（服务端只收 http/https），
 *    但它本来就能直接用 —— 原样返回。
 *  - 已经是本站代理地址的，别再套一层（会出现 /api/proxy?url=/api/proxy?...）。
 *  - 相对路径同理，本地资源不需要代理。
 */
function proxy(url, referer) {
  const u = String(url || "");
  if (!u) return "";
  // 伪协议不进代理：服务端虽会 400 拒绝（无 XSS 风险），但这会产生无意义请求 +
  // console 错误。在生成代理 URL 的最上游挡掉，与 escUrl 形成纵深防御。
  // 判据必须放在 data: 直通之前：原实现先短路 data:，导致后面的「非图片 data: 返回空」
  // 永远执行不到 —— 文档/脚本型 data: URI 被赋给 a.href 会打开可执行页面。
  const lower = u.toLowerCase().replace(/[\s\u0000-\u001f]/g, "");
  if (/^(javascript|vbscript|file):/.test(lower)) return "";
  if (/^data:(text\/html|text\/javascript|application\/javascript|image\/svg\+xml)/.test(lower)) return "";
  // 内联图片/音频、本站代理地址与 blob 不需要再包一层；其它 data: 保持直通
  // （插件可能返回 data:audio/mpeg 内联音源，包进代理反而 400）。
  if (/^data:/i.test(u) || u.startsWith("/api/") || u.startsWith("blob:")) return u;
  return `/api/proxy?url=${encodeURIComponent(u)}${referer ? "&referer=" + encodeURIComponent(referer) : ""}`;
}

/**
 * hls.js 自定义 loader：把 m3u8 与所有分片请求都改走本地代理。
 * m3u8 里的分片是绝对 URL（如 bilivideo.com），浏览器直连会有 CORS + Referer 限制。
 */
class ProxyHlsLoader extends (window.Hls ? Hls.DefaultConfig.loader : class {}) {
  load(config) {
    try {
      const original = config.url;
      // 已经是代理地址则原样请求；否则转换为代理 URL 并带 referer
      if (!/^\/api\/proxy/.test(original)) {
        config.url = proxy(original, ProxyHlsLoader.referer);
      }
    } catch { /* 转换失败则用原 URL */ }
    return super.load(config);
  }
}
ProxyHlsLoader.referer = "https://www.missevan.com/";

/** 统一设置音频源：m3u8 用 hls.js，fMP4(m4s) 用 MSE，其余走原生 audio */
function setAudioSource(url, referer) {
  stopHls();
  stopMse();
  // 记录这个 src 属于哪个播放实例：audio.onerror 靠它区分「当前歌失败」与「上一歌失败」。
  audioSrcToken = playToken;
  const isM3U8 = /\.m3u8(\?|$|#)/i.test(url);
  const isM4S = /\.m4s(\?|$|#)/i.test(url);
  if (isM4S && window.MediaSource && MediaSource.isTypeSupported('audio/mp4; codecs="mp4a.40.2"')) {
    // B站等 DASH 音频：用 MSE 拼接 fMP4，绕过 <audio src> 对分段 MP4 的兼容问题
    // playFmp4 内部在数据就绪后自行调用 safePlay()
    playFmp4(url, referer);
    return true;
  }
  if (isM3U8 && window.Hls) {
    if (Hls.isSupported()) {
      ProxyHlsLoader.referer = referer || "https://www.missevan.com/";
      const hls = new Hls({ enableWorker: true, lowLatencyMode: false, loader: ProxyHlsLoader });
      // m3u8 与分片都经自定义 loader 走代理，保证同源、带 Referer、可缓存
      hls.loadSource(proxy(url, referer));
      hls.attachMedia(audio);
      const myToken = playToken; // 旧实例的延迟事件不得污染切歌后的新实例
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (myToken !== playToken) return;
        safePlay(); // 统一走 safePlay（含解锁逻辑），避免与 playIndex 的 safePlay 重复触发
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (myToken !== playToken) return;
        if (data.fatal) {
          hlsDegrade(hls, myToken, data.details || "未知错误");
        }
      });
      hlsInstance = hls;
      // 兜底：hls.js 的 fatal 事件并非总可靠（enableWorker 下 DRM/解密错误可能在 worker 内吞掉，
      // manifest 解析成功但分片永远加载不出来时也不会报错）。10 秒内没进入可播放状态就主动换源，
      // 否则用户只会看到「解析音源...」一直转圈、既无提示也无降级。
      clearHlsWatchdog();
      hlsWatchdog = setTimeout(() => {
        hlsWatchdog = null;
        if (myToken !== playToken || hlsInstance !== hls) return;
        if (audio.readyState >= 2 || audio.currentTime > 0) return; // 已在播，计时器自然失效
        hlsDegrade(hls, myToken, "加载超时或浏览器不支持该流的加密方式");
      }, 10000);
      return true; // 由 MANIFEST_PARSED 触发播放；返回 true 让调用方跳过外层 safePlay，避免重复 play()
    }
    if (audio.canPlayType("application/vnd.apple.mpegurl")) {
      audio.src = url; // Safari 原生支持 m3u8
      return;
    }
  }
  audio.src = proxy(url, referer);
}

function clearHlsWatchdog() {
  if (hlsWatchdog) {
    clearTimeout(hlsWatchdog);
    hlsWatchdog = null;
  }
}

/**
 * HLS 失败的统一降级路径。
 * 原实现只在 fatal 事件里 toast 一句 + 触发换源：DRM 流 / worker 内吞掉的错误
 * 会让用户永久停在「解析音源...」。这里统一释放实例、给出常驻说明、再找候选。
 */
function hlsDegrade(hls, token, reason) {
  if (token !== playToken || hlsInstance !== hls) return; // 只处理仍属于当前播放实例的 HLS
  clearHlsWatchdog();
  try { hls.destroy(); } catch { /* ignore */ }
  hlsInstance = null;
  // removeAttribute 而非赋空串：后者会被解析成文档 URL，触发一次无意义请求。
  audio.pause();
  audio.removeAttribute("src");
  setPlayLoading(false);
  const drm = /keySystem|license|encrypted|drm/i.test(String(reason));
  const msg = drm ? "当前音源受 DRM 保护，浏览器无法播放" : "HLS 音源加载失败：" + reason;
  showPlayError(msg);
  setTrialPanelTitle("failed");
  $("trialPanel").style.display = "block";
  $("trialPanelSub").textContent = "正在为你寻找其他可用音源...";
  const song = playlist[currentIndex];
  if (song) findAlternatives(song, token, true);
}

function stopHls() {
  clearHlsWatchdog();
  if (hlsInstance) {
    try { hlsInstance.destroy(); } catch { /* ignore */ }
    hlsInstance = null;
  }
}

/** 用 MediaSource 播放 fragmented MP4（B站 m4s 音频流） */
async function playFmp4(url, referer) {
  const token = playToken; // 捕获发起时的播放令牌：切歌/换源后丢弃过期回调，避免污染新歌
  mseReady = false;
  const ms = new MediaSource();
  const objUrl = URL.createObjectURL(ms);
  audio.src = objUrl;
  mseUrl = objUrl;
  mseSource = ms; // 记下来：stopMse 要显式关闭它，否则内部缓冲不释放
  msePending = true; // 异步 fetch+append 期间置位，阻止 audio.onerror 重解析移除 SourceBuffer
  let settled = false; // 防止超时兜底与 catch 重复触发降级
  const clearPending = () => { if (token === playToken) msePending = false; };
  // AbortController：切歌时中止下载。
  // 没有它，用户在 5MB 音频下载到一半时切歌，那半个文件仍然会下完 —— 白白浪费带宽和时间。
  const ac = new AbortController();
  mseAbort = ac;
  // 兜底：8 秒内未完成数据装载（如 sourceopen 不触发、失效源无响应）→ 自动降级
  const timeout = setTimeout(() => {
    if (settled || token !== playToken) return;
    settled = true;
    clearPending();
    degradeBiliToNormal(url, referer, "加载超时");
  }, 8000);
  ms.addEventListener("sourceopen", async () => {
    let buf = null;
    try {
      const sb = ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
      // 注意：msePending 必须保持到 appendBuffer 真正完成，期间 audio.onerror 若触发
      // 重解析会调用 setAudioSource→stopMse→移除 SourceBuffer，令 appendBuffer 抛错。
      const resp = await fetch(proxy(url, referer), { signal: ac.signal });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      buf = await resp.arrayBuffer();
      if (settled || token !== playToken) return; // 期间已切歌或超时降级，丢弃过期结果
      sb.addEventListener("updateend", () => {
        settled = true;
        clearTimeout(timeout);
        clearPending(); // 数据已 append 完成，解除加载期 onerror 屏蔽
        if (token !== playToken) return;
        mseReady = true; // 装载完成：此后播放期错误必须交回 onerror 自动换源，不能永久屏蔽
        try { if (ms.readyState === "open") ms.endOfStream(); } catch { /* ignore */ }
        safePlay(); // 数据就绪后再播放，避免空源 play() 报错
      }, { once: true });
      sb.appendBuffer(buf);
    } catch (e) {
      if (settled || token !== playToken) return;
      settled = true;
      clearTimeout(timeout);
      clearPending();
      // AbortError 是我们主动中止的（切歌/降级），不是真的失败：不要再弹降级提示
      if (e?.name === "AbortError") return;
      // B站高清源失败 → 弹窗明确告知 + 自动降级回普通播放
      degradeBiliToNormal(url, referer, e.message);
    }
  }, { once: true });
}

/**
 * B站 fMP4/MSE 失败后的统一降级：
 *  1) 弹窗告知用户发生了自动降级（不再是一闪而过的 toast）
 *  2) 回退到普通 <audio src> 直接播放
 *  3) 普通播放仍失败时，交给 audio.onerror 自动换源（playRetryDone 已置位）
 */
function degradeBiliToNormal(url, referer, reason) {
  stopMse();
  playRetryDone = true; // 普通播放若失败，onerror 直接进入自动换源，不再绕回重解析
  audio.src = proxy(url, referer);
  showModal({
    icon: "⚠️",
    title: "B站音源已自动降级",
    message: "哔哩哔哩高清音源暂时无法播放，已自动切换为普通播放模式。",
    hint: reason ? "原因：" + reason : "若仍无法播放，将自动为你寻找其他音源",
    buttons: [
      {
        label: "换其他音源",
        onClick: () => {
          const song = playlist[currentIndex];
          if (song) findAlternatives(song, playToken, true);
        },
      },
      { label: "继续播放", primary: true, onClick: () => safePlay() },
    ],
  });
  // 后台尝试普通播放；失败由 audio.onerror 捕获并自动换源
  safePlay();
}

/**
 * 停止并彻底释放 MSE 资源。
 *
 * 原实现只 revoke 了 blob URL —— 那只是让 URL 失效，MediaSource 本身还开着：
 *  - readyState 仍是 "open"，内部的 SourceBuffer 与已 append 的数据不释放
 *  - 每次切歌都新建一个 MediaSource，旧的一直挂着 → 内存持续增长
 *  - 进行中的 fetch 也不中止，用户切歌后那半个音频仍然会下完
 *
 * 现在三件事都做：中止下载 → 移除 SourceBuffer → 关闭 MediaSource → revoke URL。
 */
function stopMse() {
  msePending = false; // 切歌/换源/降级：一律解除 MSE 加载态
  mseReady = false;
  // 1) 中止进行中的下载
  if (mseAbort) {
    try { mseAbort.abort(); } catch { /* ignore */ }
    mseAbort = null;
  }
  // 2) 关闭 MediaSource（必须先移 SourceBuffer，否则 removeSourceBuffer 会抛）
  if (mseSource) {
    try {
      if (mseSource.readyState === "open") {
        // 移掉所有 SourceBuffer：不给它留缓冲
        const sbs = mseSource.sourceBuffers ? Array.from(mseSource.sourceBuffers) : [];
        for (const sb of sbs) {
          try { mseSource.removeSourceBuffer(sb); } catch { /* ignore */ }
        }
        mseSource.endOfStream();
      }
    } catch { /* ignore */ }
    // 3) close() 触发 ended 事件并真正释放底层资源
    try { if (mseSource.readyState !== "closed") mseSource.close(); } catch { /* ignore */ }
    mseSource = null;
  }
  // 4) 最后 revoke blob URL（MediaSource 关闭后再撤，否则可能影响正在结束的流）
  if (mseUrl) {
    try { URL.revokeObjectURL(mseUrl); } catch { /* ignore */ }
    mseUrl = null;
  }
}

/** 内容区整块替换时给读屏器一句播报；纯装饰的 spinner 读屏读不出来 */
function announce(text) {
  const el = $("contentStatus");
  if (!el) return;
  if (el.textContent === text) el.textContent = ""; // 同样文本重复出现时强制重新播报
  el.textContent = text;
}

/**
 * 统一加载态：对齐桌面端 Loading 组件（三条柱动画 + 最小高度 300px + 文案后跟省略号）。
 * 之前每个页面各写一份 loading-state/loading/spinner，样式不统一，
 * 有的整页跳成空白、有的没有最小高度，切页时高度忽高忽低。
 */
function loadingHtml(text) {
  return `<div class="loading-state" role="status" aria-live="polite">
    <div class="spinner-container" aria-hidden="true"><div></div><div></div><div></div></div>
    <span class="loading-text">${esc(text)}</span>
  </div>`;
}
function loading(text) {
  announce("加载中：" + text);
  $("content").innerHTML = loadingHtml(text);
}

/**
 * 统一空态组件：对齐桌面端 Empty 组件（居中 + 最小高度）。
 * 之前各页各写一套（empty-state / tree-empty / 裸 div），样式不统一、
 * 高度忽高忽低，看起来像没做完。统一走 empty()，列表内的小空态用 emptyInline()。
 */
function empty(icon, title, hint) {
  announce(title + (hint ? "，" + hint : ""));
  $("content").innerHTML = emptyHtml(icon, title, hint);
}
function emptyHtml(icon, title, hint) {
  return `<div class="empty-state" role="status">
    <div class="empty-icon" aria-hidden="true">${icon}</div>
    <div class="empty-title">${esc(title)}</div>
    ${hint ? `<div class="empty-hint">${esc(hint)}</div>` : ""}
  </div>`;
}
/** 列表内部的小空态（不是整页），保持紧凑 */
function emptyInline(text) {
  return `<div class="empty-inline">${esc(text)}</div>`;
}

/**
 * 「加载结果为空」的空状态：与 empty() 的区别是必须清空播放队列。
 * empty() 也用于切视图（搜索页初始提示），那时不该动播放队列；
 * 但数据加载完发现没有内容时，playlist 若还留着上一轮的歌，
 * 用户点「下一首」就会播放与当前界面完全无关的旧歌 —— 队列与界面脱节。
 *
 * backExpr（可选）：返回出口的表达式字符串。
 * 媒体详情页的「资源已失效」是常驻页，没有返回按钮用户就被困在这一页 ——
 * 只能靠侧边导航离开。详情页正常是有「← 返回」的，空态也该有。
 */
function emptyResult(icon, title, hint, backExpr, backLabel) {
  setCurrentList([]);
  if (!backExpr) return empty(icon, title, hint);
  announce(title + (hint ? "，" + hint : ""));
  const back = `<div class="back-bar"><button class="text-btn" onclick="${backExpr}">${esc(backLabel || "← 返回")}</button></div>`;
  $("content").innerHTML = back + `<div class="empty-state" role="status">
    <div class="empty-icon" aria-hidden="true">${icon}</div>
    <div class="empty-title">${esc(title)}</div>
    ${hint ? `<div class="empty-hint">${esc(hint)}</div>` : ""}
  </div>`;
}

/**
 * 媒体详情页的统一错误态。
 *
 * 之前四条路径（歌单/专辑/歌手/榜单/推荐）各写各的，行为不一致：
 *  - 有的只弹 toast（错误一闪而过，页面停在 loading 态或空白）
 *  - 有的给常驻空态但没有重试入口
 *  - 404 与 502 混为一谈：资源失效和临时故障需要不同的引导
 *
 * 这里统一成：常驻说明页 + 按状态码区分文案 + 可选重试按钮 + 返回出口。
 * retryExpr / backExpr 是内联 onclick 的表达式字符串（不是函数），由调用方保证可求值。
 *
 * status 传入后按语义分流：
 *  - 404（资源不存在）：重试没有意义 —— 再点一次还是 404。
 *    给「换个歌单/音源」的出路，不给「重试」。
 *  - 其它（502/504/网络）：给重试。
 *
 * backExpr 不能省：错误态是常驻页，没有返回按钮用户就被困在这一页，
 * 只能靠侧边导航离开 —— 媒体详情页正常是有「← 返回」的。
 */
function showMediaError(title, message, retryExpr, status, backExpr) {
  announce("加载失败：" + title + (message ? "，" + message : ""));
  // 错误态必须清空播放队列：界面显示的是错误，队列里却还留着上一轮的歌，
  // 用户点「下一首」会播放与当前界面完全无关的旧歌。
  setCurrentList([]);
  // 资源已失效时重试无意义：按钮只会让用户再等一次同样的失败。
  const canRetry = retryExpr && status !== 404;
  const retry = canRetry
    ? `<button class="retry-btn" onclick="${retryExpr}">重试</button>`
    : "";
  const tip = status === 404
    ? `<div class="empty-hint">${esc(message || "内容不存在或已被删除")}</div>
       <div class="empty-hint">换个歌单或换个音源试试</div>`
    : message ? `<div class="empty-hint">${esc(message)}</div>` : "";
  const back = backExpr
    ? `<div class="back-bar"><button class="text-btn" onclick="${backExpr}">← 返回</button></div>`
    : "";
  $("content").innerHTML = back + `<div class="error-state">
    <div>${esc(title)}</div>
    ${tip}
    ${retry}
  </div>`;
}

// ── API 本地缓存：避免重复请求音源后端 ─────────────────────
// 每个接口的缓存时长（毫秒）。榜单探测慢、歌词不变 → 长；播放签名有时效 → 短。
const API_TTL = {
  // 插件列表要「一改就生效」：服务端热重载后清了服务端缓存，但前端 localStorage 这层
  // 与代次无关，长 TTL 会让用户一直看到旧音源（插件页又没有手动刷新入口）。
  // 该接口极轻量（2KB / 几毫秒），短 TTL 足够。
  "/api/plugins": 30 * 1000,
  "/api/search": 10 * 60 * 1000,
  "/api/recommend-tags": 60 * 60 * 1000,
  "/api/recommend-sheets": 30 * 60 * 1000,
  "/api/sheet": 30 * 60 * 1000,
  "/api/latest": 10 * 60 * 1000,
  "/api/all-toplists": 30 * 60 * 1000,
  "/api/toplist": 30 * 60 * 1000,
  "/api/url": 5 * 60 * 1000,          // 网易云签名约 20 分钟有效，留足余量
  "/api/url-alt": 10 * 60 * 1000,
  "/api/lyric": 24 * 60 * 60 * 1000,
};
const CACHE_PREFIX = "mf_api_";
const CACHE_INDEX_KEY = "mf_api_index";
const CACHE_MAX_ENTRIES = 120;
function cachePath(url) { return url.split("?")[0]; }
function cacheKey(url, options) {
  return url + (options && options.body ? "::" + options.body : "");
}
/**
 * 缓存结果的结构校验。
 *
 * 只判断 d === undefined 是不够的：d 存在但**结构不对**时（比如旧版本缓存、
 * 异常写入、字段被裁剪），缓存照样当命中返回，调用方拿到的是残缺对象。
 *
 * 真实踩过的坑：/api/plugins 的缓存里存着 {data:[1]}（正确结构是 {plugins:[...]}），
 * init() 读 r.plugins 得到 undefined → plugins 变成空数组 →
 * **整个应用显示「共 0 个音源」，且因为缓存没过期，用户刷新多少次都救不回来**。
 *
 * 校验失败就当未命中并删掉条目，让下次请求重新拿一份好的。
 */
function isCacheShapeValid(url, d) {
  if (d === undefined || d === null) return false;
  switch (cachePath(url)) {
    case "/api/plugins": return Array.isArray(d.plugins);
    case "/api/search":
    case "/api/recommend-tags":
    case "/api/recommend-sheets":
    case "/api/sheet":
    case "/api/latest":
    case "/api/all-toplists":
    case "/api/toplist":
    case "/api/toplists":
      return Array.isArray(d.data);
    case "/api/lyric": return typeof d.lyric === "string" || typeof d.error === "string";
    default: return true;
  }
}
function cacheRead(url, options) {
  const ttl = API_TTL[cachePath(url)];
  if (!ttl) return null;
  const key = CACHE_PREFIX + cacheKey(url, options);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (!Number.isFinite(item?.t) || Date.now() - item.t > ttl) {
      dropCacheEntry(key);
      return null;
    }
    // d 缺失或为 undefined 说明缓存条目损坏：必须当未命中处理并清掉。
    // 否则 api() 会把 undefined 当成有效结果返回，调用方 r.data 直接抛 TypeError。
    if (item?.d === undefined) {
      dropCacheEntry(key);
      return null;
    }
    // 结构不对的缓存同样要丢掉：残缺数据会让应用进入无法自愈的状态
    // （如 plugins 缓存缺 plugins 字段 → 整个应用「0 个音源」且刷新救不回来）。
    if (!isCacheShapeValid(url, item.d)) {
      dropCacheEntry(key);
      return null;
    }
    return item.d;
  } catch { return null; }
}
/**
 * 删除一条缓存，并同步把它从索引里摘掉。
 *
 * 只删 localStorage 不动索引会留下幽灵 key：索引里记录着一条已不存在的条目，
 * 逐出逻辑拿到它却删不掉任何东西（removeItem 对不存在的 key 是空操作），
 * 真正该淘汰的条目反而留着 —— 逐出效率打折，索引还会无限虚长。
 */
function dropCacheEntry(key) {
  try {
    localStorage.removeItem(key);
    const idx = loadArrJSON(CACHE_INDEX_KEY);
    if (idx.includes(key)) {
      saveJSON(CACHE_INDEX_KEY, idx.filter((k) => k !== key));
    }
  } catch { /* 隐私模式忽略 */ }
}
function cacheWrite(url, options, data) {
  const ttl = API_TTL[cachePath(url)];
  // _allFailed 表示「找到候选但上游全挂了」，与 error 同理不能缓存：
  // 缓存它会让故障恢复后 10 分钟内点「候选切换」仍然拿到空列表。
  if (!ttl || data == null || data.error || data._allFailed) return;
  // 结构不对的数据不写进缓存：坏数据一旦落盘，会在 TTL 内一直生效，
  // 让应用进入「缓存自愈不了」的状态（用户刷新多少次都没用）。
  if (!isCacheShapeValid(url, data)) return;
  const key = CACHE_PREFIX + cacheKey(url, options);
  try {
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), d: data }));
    const idx = loadArrJSON(CACHE_INDEX_KEY).filter((k) => k !== key);
    idx.push(key);
    // 逐出策略：优先删「已经过期」的条目，再删最旧的。
    // 只按 FIFO 删会留下大量过期条目占着 localStorage 配额 ——
    // 全源搜索结果一条能到 40KB+，过期条目不清掉很快就把 5MB 配额撑满。
    while (idx.length > CACHE_MAX_ENTRIES) {
      let victim = idx.find((k) => isCacheExpired(k));
      if (victim === undefined) victim = idx[0]; // 没有过期的就删最旧的
      localStorage.removeItem(victim);
      idx.splice(idx.indexOf(victim), 1);
    }
    saveJSON(CACHE_INDEX_KEY, idx);
  } catch (e) {
    // localStorage 满：丢弃最旧的一半，保证后续缓存可用
    try {
      const idx = loadArrJSON(CACHE_INDEX_KEY);
      idx.slice(0, Math.ceil(idx.length / 2)).forEach((k) => localStorage.removeItem(k));
      saveJSON(CACHE_INDEX_KEY, idx.slice(Math.ceil(idx.length / 2)));
    } catch { /* 隐私模式忽略 */ }
  }
}
/** 缓存条目是否已过期（读不到或时间戳异常都算过期） */
function isCacheExpired(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return true;
    const item = JSON.parse(raw);
    // 从 key 反推接口路径："mf_api_/api/search?..." → "/api/search"
    const path = key.slice(CACHE_PREFIX.length).split("::")[0].split("?")[0];
    const ttl = API_TTL[path];
    if (!ttl) return true; // 索引里有、但 TTL 表里没有的条目 → 视为垃圾，清掉
    if (!Number.isFinite(item?.t)) return true;
    return Date.now() - item.t > ttl;
  } catch {
    return true; // 解析失败 → 当过期处理
  }
}
function clearApiCache() {
  try {
    (loadArrJSON(CACHE_INDEX_KEY) || []).forEach((k) => localStorage.removeItem(k));
    localStorage.removeItem(CACHE_INDEX_KEY);
  } catch { /* ignore */ }
}

/**
 * API 请求超时（毫秒）。
 *
 * 为什么必须有：浏览器发起的 fetch 可以无限期挂起（网络半开、代理不响应、
 * 服务端某一步卡住）。挂着不返回时，调用方的「解析中」状态永远不会结束，
 * 用户看不到失败提示、也点不了换源 —— 界面看起来像死了。
 *
 * 取值 45 秒：要大于服务端的最坏耗时，否则会出现「服务端刚好还在努力、
 * 前端已经放弃」的误报（用户看到超时，其实再等一会儿就能拿到地址）。
 * 服务端 /api/url 的串联上限是 插件 15s + 代理解析 12s + 音频探测 8s = 35s，
 * /api/url-alt 还要更久（多音源候选并发探测）。
 * 前端只负责兜底「彻底挂死」的情况，不该抢在服务端之前放弃。
 */
const API_TIMEOUT_MS = 45000;

async function api(url, options, opts = {}) {
  const cacheUrl = url;       // 缓存 key 始终用原始 URL，刷新后覆盖旧值
  const cacheOptions = options;
  if (!opts.fresh) {
    const hit = cacheRead(cacheUrl, cacheOptions);
    if (hit !== null) return hit;
  }
  let fetchUrl = url;
  // 所有 API JSON 请求都绕开浏览器 HTTP 缓存：客户端缓存统一由 localStorage 那层负责。
  // 旧实现只有 opts.fresh 才 no-store；而列表接口会回 `public, max-age=600`，
  // 用户点「清除接口缓存」清掉 localStorage 和服务端后，浏览器仍拿 10 分钟内的旧响应，
  // 表现为「清了缓存却还是旧数据」。`fresh` 另外加时间戳绕开服务端/中间层缓存。
  let fetchOptions = { ...(options || {}), cache: "no-store" };
  if (opts.fresh) {
    const sep = fetchUrl.includes("?") ? "&" : "?";
    fetchUrl = `${fetchUrl}${sep}_t=${Date.now()}`;
  }
  // fetch 必须带超时：浏览器发起的请求可以无限期挂起（网络半开、代理不响应、
  // 服务端某步卡住）。挂着不返回时，调用方的「解析中」状态永远不结束，
  // 用户既看不到失败提示也点不了换源 —— 界面像死了。
  // 超时用 AbortController 实现（fetch 原生支持 signal）。
  // **关键**：signal 要一直挂到 res.json() 读完 body 为止。
  // 早期只在 fetch 拿到响应头后 clearTimeout —— 服务端返回 200 但 body 半开
  // （代理卡在转发、连接被中间设备挂住）时，await res.json() 会无限等待，
  // 而超时早已失效。A/B 实测：这种请求 1.2s 后仍 pending、abort 调用数 0。
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  let res, data;
  try {
    res = await fetch(fetchUrl, { ...fetchOptions, signal: ctrl.signal });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { const d = await res.json(); msg = d.error || msg; } catch { /* ignore */ }
      // 把状态码带在错误对象上：前端才能区分"资源不存在"(404，该显示常驻说明页)
      // 与"临时故障"(502/504，该提示重试)。只靠文案区分不了。
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    data = await res.json();
  } catch (e) {
    // 超时要与「网络不通」区分开：AbortError 是我们自己主动中止的，
    // 报成「网络连接失败」会让用户去查网线，而真实原因是服务端太慢。
    if (e && (e.name === "AbortError" || e.code === 20)) {
      const err = new Error("请求超时，请稍后重试");
      err.status = 504;
      err.timeout = true;
      throw err;
    }
    // 已经带 status 的错误（上面 !res.ok 造的）原样抛，别包成网络失败。
    if (e && e.status) throw e;
    // fetch 抛错 = 网络层失败（断网/离线/DNS 失败/CORS），
    // 原样抛出的 "Failed to fetch" 对用户毫无意义。
    // 包成 Error 并带上 status=0，让调用方能区分「网络不通」与「资源失效(404)」。
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const err = new Error(offline ? "当前处于离线状态，请检查网络连接" : "网络连接失败，请检查网络后重试");
    err.status = 0;
    err.offline = offline;
    err.cause = e;
    throw err;
  } finally {
    clearTimeout(timer);
  }
  cacheWrite(cacheUrl, cacheOptions, data);
  return data;
}

/**
 * 获取播放地址，并在「该音质不存在」时按桌面端 whenQualityMissing 策略回退。
 * 只有 404（资源不存在）才回退：502/504 是临时故障，换音质重试只会放大上游压力。
 */
/**
 * 音质回退顺序 —— 对齐桌面端 src/common/media-util.ts 的 getQualityOrder。
 *
 * 桌面端语义（qualityKeys = [low, standard, high, super]）：
 *   skip   → [当前]
 *   higher → [当前, ...更高, ...更低(反序)]
 *   lower  → [当前, ...更低(反序), ...更高]
 *
 * Web 端原来的实现有两处偏差：
 *  1. 当前档位不在首位：lower 模式把「更低」排在当前之前，用户选的档位反而最后才试；
 *  2. 回退是单向的：higher 不会回头试更低、lower 不会回头试更高。
 *     桌面端是双向兜底 —— 先按偏好方向试，再回头试另一侧，保证最终能拿到可播音源。
 */
function getQualityOrder(qualityKey, sort) {
  if (sort === "skip") return [qualityKey];
  const idx = QUALITY_ORDER.indexOf(qualityKey);
  if (idx < 0) return [qualityKey];
  const left = QUALITY_ORDER.slice(0, idx);       // 比当前低
  const right = QUALITY_ORDER.slice(idx + 1);     // 比当前高
  if (sort === "higher") return [qualityKey, ...right, ...left.reverse()];
  return [qualityKey, ...left.reverse(), ...right];
}

async function resolveMediaUrl(song, opts = {}) {
  const selected = $("quality").value;
  const base = QUALITY_ORDER.includes(selected) ? selected : "standard";
  const candidates = getQualityOrder(base, qualityMissingMode);
  let lastErr = null;
  for (const q of candidates) {
    try {
      const r = await api("/api/url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: song.platform, song, quality: q }),
      }, opts);
      if (!r.error && r.url) {
        if (q !== base) toast(`当前音质不可用，已回退到「${QUALITY_LABELS[q]?.full || q}」`);
        return r;
      }
      lastErr = new Error(r.error || "未找到音源");
      lastErr.status = 404;
    } catch (e) {
      if (e && e.status === 404) { lastErr = e; continue; }
      throw e;
    }
  }
  throw lastErr || new Error("未找到音源");
}

/**
 * 自动音源选择：根据实测状态（sourceStatus）动态挑选稳定源，替代写死的 4 个默认源。
 *  - 推荐种子中未失效的优先保留
 *  - 其他实测有结果（ok）的源依次补充，最多 AUTO_SOURCE_LIMIT 个
 *  - 全部源都无实测数据时回退到推荐种子，再兜底取前 4 个
 */
function autoPickSources(searchable) {
  const names = searchable.map((p) => p.name);
  // 已明确失效的源一律剔除；其余源（推荐种子 → 其他源）按优先级补位。
  // 未探测过的源也会入选，这样自动模式才有机会发现新的可用源，实现真正的自动切换。
  const candidates = [...PREFERRED_SOURCES.filter((n) => names.includes(n)), ...names];
  const picked = [];
  for (const n of candidates) {
    if (sourceStatus[n] === "fail" || picked.includes(n)) continue;
    picked.push(n);
    if (picked.length >= AUTO_SOURCE_LIMIT) break;
  }
  if (!picked.length) picked.push(...PREFERRED_SOURCES.filter((n) => names.includes(n)));
  if (!picked.length) picked.push(...names.slice(0, 4));
  return new Set(picked);
}

/** 自动音源闭环：记录实测状态，自动模式下同步启停（失效源剔除、成功源纳入） */
function markSourceOk(platform) {
  if (!platform) return;
  sourceStatus[platform] = "ok";
  saveJSON("mf_source_status", sourceStatus);
  // 换源成功：清零失败计数，并把此前被误剔除的音源恢复回来
  const fails = loadFailsJSON();
  if (fails[platform]) { delete fails[platform]; saveJSON("mf_source_fails", fails); }
  if (autoSourceMode) {
    enabledSources.add(platform);
    saveJSON("mf_source_choice", [...enabledSources]);
    renderSources();
  }
}
// 单曲失败不等于音源失效（VIP/下架/网络抖动都可能），用连续失败计数避免误杀：
// 累计 3 次播放失败才剔除音源，期间任意一次换源成功即清零恢复。
function markSourceFail(platform) {
  if (!platform) return;
  const fails = loadFailsJSON();
  // 计数封顶在阈值：累计到 3 次就已经判定失效，这个源的"存活期"结束。
  // 继续累加毫无意义 —— 永久失效的源每搜一次就 +1，
  // 界面会显示出"连续失败 23/3 次"这种没人看得懂的数字。
  fails[platform] = Math.min(FAIL_THRESHOLD, (fails[platform] || 0) + 1);
  saveJSON("mf_source_fails", fails);
  // 累计 3 次才判定失效：首次失败就写 fail 会让 autoPickSources 立即剔除该源，
  // 3 次容错形同虚设（VIP/下架/网络抖动都可能让单曲失败）。
  if (fails[platform] >= FAIL_THRESHOLD) {
    sourceStatus[platform] = "fail";
    saveJSON("mf_source_status", sourceStatus);
  }
  if (autoSourceMode && fails[platform] >= FAIL_THRESHOLD) {
    enabledSources.delete(platform);
    saveJSON("mf_source_choice", [...enabledSources]);
    renderSources();
  }
}

// ── 初始化 ─────────────────────────────────────────────
async function init() {
  try {
    // 插件列表用 fresh 绕过前端缓存：
    // 服务端热重载后会清掉自己的缓存，但前端 localStorage 的旧副本与代次无关。
    // 不绕过的话，用户装了新插件/插件更新后，整个应用还是按旧音源列表跑
    // （新插件搜不到、旧插件已失效却还在列表里）。
    const r = await api("/api/plugins", undefined, { fresh: true });
    plugins = r.plugins || [];
    const searchable = plugins.filter((p) => p.methods.includes("search"));
    const hasChoice = loadJSON("mf_source_choice", null); // null=首次访问
    if (autoSourceMode) {
      // 自动模式：按实测状态动态选源，失效源自动剔除、可用源自动纳入
      enabledSources = autoPickSources(searchable);
    } else if (hasChoice === null) {
      // 手动模式首访：只启用推荐种子，避免全源搜索卡 15 秒
      enabledSources = new Set(searchable.filter((p) => PREFERRED_SOURCES.includes(p.name)).map((p) => p.name));
      if (!enabledSources.size) enabledSources = new Set(searchable.map((p) => p.name));
    } else {
      // mf_source_choice 可能因 localStorage 被外部改写而不是数组：
      //  new Set("Z·网易云") 会把歌名拆成 5 个单字，new Set({}) 直接抛 TypeError
      //  → 音源列表全空、整个 init 失败。必须先校验类型再构造。
      enabledSources = new Set(Array.isArray(hasChoice) ? hasChoice.filter((x) => typeof x === "string") : []);
      // 清掉「插件已不存在」的陈旧条目：用户卸载过插件后，mf_source_choice 里
      // 仍留着那个名字。它会连带出四个问题：
      //  ① 全选按钮拿 enabledSources.size 与 searchable.length 比较 → 文案与实际相反
      //  ② 「0 音源」拦截失效（size > 0 但实际一个都不存在）→ 搜索照发
      //  ③ 往服务端发了不存在的源名 → 搜不到任何东西，用户以为源都没结果
      //  ④ loading 文案里的「N 个音源」不准
      // 只在插件列表成功加载后清理（init 抛错时走 catch 分支，不清）。
      const aliveNames = new Set(searchable.map((p) => p.name));
      const stale = [...enabledSources].filter((n) => !aliveNames.has(n));
      if (stale.length) {
        enabledSources = new Set([...enabledSources].filter((n) => aliveNames.has(n)));
        saveJSON("mf_source_choice", [...enabledSources]);
      }
    }
    renderSources();
    fillToplistSources();
    fillRecommendSources();
    renderSearchHistory();
    renderSheetTree(); // 侧栏歌单树（本地歌单 + 收藏歌单），不依赖网络
    // 首屏播放条要处于「无歌」状态：播放/上一首/下一首都禁用，
    // 否则按钮看起来可点，点了只弹一句「请先选择歌曲」，像应用卡住了。
    resetPlayerUI();
    // 不再弹 toast（首屏气泡会干扰视觉），信息已在左侧音源列表体现
  } catch (e) {
    // 插件加载失败不能只弹 toast：toast 2.6 秒就消失，
    // 而此时整个应用是空的（侧边栏没音源、搜索无源可用）——
    // 用户看到的只是一个坏掉的界面，还不知道发生了什么。
    // 离线时尤其如此：fetch 直接 reject，错误文案是 "Failed to fetch" 这种天书。
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const msg = offline
      ? "当前处于离线状态，MusicFree 需要连接网络才能获取音源列表。"
      : "音源列表加载失败：" + (e && e.message ? e.message : "未知错误");
    $("content").innerHTML = emptyHtml(offline ? "📡" : "⚠️", offline ? "网络连接已断开" : "音源加载失败", `${msg} · 请检查网络后刷新页面重试`);
    toast(offline ? "当前离线，无法加载音源" : "插件加载失败", "error");
  }
}

/**
 * 音源顺序：对齐桌面端 private.pluginMeta 的 order 字段。
 * 用户拖拽调整的顺序要持久化，侧栏音源列表与音源管理页都按这个顺序显示。
 */
function pluginOrder() {
  const v = loadJSON("mf_plugin_order", []);
  if (!Array.isArray(v)) return [];
  return v.filter((x) => typeof x === "string");
}
/** 按用户顺序排序；未在顺序表里的音源排在后面，保持原有相对次序 */
function sortPluginsByOrder(list) {
  const order = pluginOrder();
  const idx = new Map(order.map((name, i) => [name, i]));
  return [...list].sort((a, b) => {
    const ia = idx.has(a.name) ? idx.get(a.name) : Infinity;
    const ib = idx.has(b.name) ? idx.get(b.name) : Infinity;
    if (ia === ib) return 0;
    return ia - ib;
  });
}
/** 把当前列表顺序写回持久化（只记用户拖过的音源） */
function persistPluginOrder(list) {
  const names = list.map((p) => (typeof p === "string" ? p : p.name)).filter((n) => typeof n === "string");
  if (!saveJSON("mf_plugin_order", names)) toast("音源顺序保存失败", "error");
}

function renderSources() {
  const box = $("sourceList");
  // 重绘会销毁当前聚焦的音源项：键盘用户按空格切换后焦点掉回 body，
  // 下一次 Tab 要从页面顶部重新走一遍。记下 data-name，重绘后补回焦点。
  const focusedSource = document.activeElement && document.activeElement.classList &&
    document.activeElement.classList.contains("source-item")
    ? document.activeElement.dataset.name : null;
  const searchable = sortPluginsByOrder(plugins.filter((p) => p.methods.includes("search")));
  // 推荐源排前面（用户没手动排过序时才生效）
  if (!pluginOrder().length) {
    searchable.sort((a, b) => (PREFERRED_SOURCES.includes(b.name) ? 1 : 0) - (PREFERRED_SOURCES.includes(a.name) ? 1 : 0));
  }
  // 自动模式：开关状态 + 顶部说明
  const autoBtn = $("autoSourcesBtn");
  if (autoBtn) {
    autoBtn.classList.toggle("active", autoSourceMode);
    autoBtn.textContent = autoSourceMode ? "自动✓" : "自动";
    autoBtn.title = autoSourceMode
      ? "自动模式已开：按实测状态自动切换稳定音源（点击关闭）"
      : "自动模式已关：点击开启自动切换";
  }
  const autoNote = autoSourceMode
    ? `<div class="auto-note">⚡ 自动模式：已按实测状态启用 ${enabledSources.size} 个音源，失效源会自动剔除</div>`
    : "";
  box.innerHTML = autoNote + searchable
    .map((p) => {
      const canPlay = p.methods.includes("getMediaSource");
      const preferred = PREFERRED_SOURCES.includes(p.name);
      const st = sourceStatus[p.name];
      const stLabel = st === "ok" ? " · 实测有结果" : st === "fail" ? " · 实测失效" : st === "empty" ? " · 该关键词无结果" : "";
      const dotClass = st === "ok" ? " dot-ok" : st === "fail" ? " dot-fail" : st === "empty" ? " dot-empty" : "";
      const enabled = enabledSources.has(p.name);
      // 音源项是开关：role=checkbox + aria-checked 让键盘/读屏用户知道当前开没开。
      return `<div class="source-item ${enabled ? "" : "off"}" data-name="${esc(p.name)}" draggable="true" title="${esc(p.name)}${preferred ? " · 推荐（实测稳定）" : canPlay ? " · 支持播放" : " · 仅搜索/歌词，无播放源"}${stLabel}" tabindex="0" role="checkbox" aria-checked="${enabled}" aria-label="${esc(p.name)}，${enabled ? "已启用" : "已关闭"}">
      <span class="source-dot${dotClass}"></span><span class="source-name">${esc(p.name)}</span>
      ${preferred ? '<span class="source-star" title="实测稳定">★</span>' : ""}
      ${st === "fail" ? '<span class="source-noplay" title="实测失效">⚠</span>' : canPlay ? "" : '<span class="source-noplay" title="无播放能力">♪̸</span>'}
    </div>`;
    })
    .join("");
  box.querySelectorAll(".source-item").forEach((el) => {
    el.onclick = () => {
      const name = el.dataset.name;
      if (autoSourceMode) {
        // 用户手动干预 → 关闭自动模式，完全尊重手动选择
        autoSourceMode = false;
        saveJSON("mf_auto_sources", false);
      }
      if (enabledSources.has(name)) enabledSources.delete(name);
      else enabledSources.add(name);
      saveJSON("mf_source_choice", [...enabledSources]);
      renderSources();
      if (currentView === "search" && $("searchInput").value.trim()) doSearch();
    };
    // 与歌曲行同理：div 开关必须自己处理 Enter/空格，并拦住全局快捷键。
    el.onkeydown = (e) => {
      if (e.key !== "Enter" && e.code !== "Space") return;
      e.preventDefault();
      e.stopPropagation();
      el.click();
    };
  });
  // 判定「是否全选」要用「实际存在且已启用」的交集，不能直接比 enabledSources.size：
  // 前者含已卸载插件的陈旧条目时，size 与 searchable.length 对不上，
  // 按钮文案会与实际状态相反（用户点「全选」结果全关）。
  const aliveEnabled = searchable.filter((p) => enabledSources.has(p.name)).length;
  $("toggleAllSources").textContent = aliveEnabled === searchable.length && searchable.length > 0 ? "全不选" : "全选";
  if (focusedSource) {
    const again = [...box.querySelectorAll(".source-item")].find((el) => el.dataset.name === focusedSource);
    if (again) again.focus();
  }
  bindSourceDrag();
}

/**
 * 侧栏音源拖拽排序：对齐桌面端 plugin-table 的拖拽重排 + order 持久化。
 * 只在用户主动拖动时改顺序；没拖过就不写持久化，避免覆盖「推荐源优先」的默认序。
 */
let sourceDragFrom = -1;
let sourceDropIndex = -1;
function bindSourceDrag() {
  const box = $("sourceList");
  if (!box || box._dragBound) return;
  box._dragBound = true;
  const items = () => [...box.querySelectorAll(".source-item")];
  box.addEventListener("dragstart", (e) => {
    const el = e.target.closest && e.target.closest(".source-item");
    if (!el) return;
    sourceDragFrom = items().indexOf(el);
    sourceDropIndex = sourceDragFrom;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", String(sourceDragFrom)); } catch {}
    }
    requestAnimationFrame(() => el.classList.add("dragging"));
  });
  box.addEventListener("dragover", (e) => {
    if (sourceDragFrom < 0) return;
    e.preventDefault();
    const list = items();
    clearSourceDropHint(list);
    const el = e.target.closest && e.target.closest(".source-item");
    if (!el) { sourceDropIndex = list.length; return; }
    const i = list.indexOf(el);
    const rect = el.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    // 拖到下半区 = 插到该元素之后 = 目标是下一个元素的下标。
    // 最后一项的下半区目标是 list.length（= 追加到末尾）；clamp 到 length-1
    // 会让它变回原下标，用户永远无法把音源拖到末尾。
    sourceDropIndex = after ? Math.min(i + 1, list.length) : i;
    el.classList.add(after ? "drop-after" : "drop-before");
  });
  box.addEventListener("drop", (e) => {
    if (sourceDragFrom < 0) return;
    e.preventDefault();
    const from = sourceDragFrom;
    const to = sourceDropIndex;
    sourceDragFrom = -1;
    sourceDropIndex = -1;
    clearSourceDropHint(items());
    const list = items();
    if (from < 0 || from >= list.length) return;
    // 插入点语义对齐桌面端 DragReceiver._onDrop：
    // to 是「目标下标」，被拖动元素插到原第 to 个元素之前。
    // 之前写成 list[insert]（insert = to>from?to-1:to），移除元素后索引左移，
    // 结果「拖到第 2 个之后」实际又插回原位 —— 顺序永远不变。
    const moved = list[from];
    if (to === from) return;
    const ref = list[to];
    list[from].remove();
    if (ref) box.insertBefore(moved, ref);
    else box.appendChild(moved);
    const ordered = items().map((el) => el.dataset.name);
    persistPluginOrder(ordered);
    renderSources();
    toast("音源顺序已保存");
  });
  box.addEventListener("dragend", () => {
    sourceDragFrom = -1;
    sourceDropIndex = -1;
    clearSourceDropHint(items());
    items().forEach((el) => el.classList.remove("dragging"));
  });
}
function clearSourceDropHint(list) {
  list.forEach((el) => el.classList.remove("drop-before", "drop-after"));
}
$("autoSourcesBtn").onclick = () => {
  autoSourceMode = !autoSourceMode;
  saveJSON("mf_auto_sources", autoSourceMode);
  const searchable = plugins.filter((p) => p.methods.includes("search"));
  if (autoSourceMode) {
    enabledSources = autoPickSources(searchable);
    toast("已开启自动音源：将按实测状态自动切换稳定源");
  } else {
    enabledSources = new Set(searchable.filter((p) => PREFERRED_SOURCES.includes(p.name)).map((p) => p.name));
    toast("已关闭自动音源：使用固定推荐源");
  }
  saveJSON("mf_source_choice", [...enabledSources]);
  renderSources();
  if (currentView === "search" && $("searchInput").value.trim()) doSearch();
};
$("resetSources").onclick = () => {
  autoSourceMode = false;
  saveJSON("mf_auto_sources", false);
  const searchable = plugins.filter((p) => p.methods.includes("search"));
  enabledSources = new Set(searchable.filter((p) => PREFERRED_SOURCES.includes(p.name)).map((p) => p.name));
  saveJSON("mf_source_choice", [...enabledSources]);
  renderSources();
  toast("已切换到推荐音源（手动模式）");
  if (currentView === "search" && $("searchInput").value.trim()) doSearch();
};
$("toggleAllSources").onclick = () => {
  autoSourceMode = false;
  saveJSON("mf_auto_sources", false);
  const searchable = plugins.filter((p) => p.methods.includes("search"));
  if (enabledSources.size === searchable.length) enabledSources.clear();
  else enabledSources = new Set(searchable.map((p) => p.name));
  saveJSON("mf_source_choice", [...enabledSources]);
  renderSources();
  if (currentView === "search" && $("searchInput").value.trim()) doSearch();
};

/**
 * 音源管理页。
 *
 * 原来这里只是一张只读列表，信息栏还写着"灰色表示该音源在搜索中被关闭"，
 * 但所有卡片长得一模一样 —— 用户根本看不出哪个源被关掉了。
 * 现在改成真正可管理的：每个音源一张卡，直接显示/切换启用状态、播放能力、
 * 实测结果，并把全部能力方法摊开（原来只显示前 3 个 + "..."，用户不知道省略了什么）。
 */
// 音源管理的视图：卡片 / 表格。对齐桌面端 plugin-manager-view 的表格视图。
let pluginViewMode = ["card", "table"].includes(loadJSON("mf_plugin_view", "card")) ? loadJSON("mf_plugin_view", "card") : "card";
function renderPluginList() {
  const fails = loadFailsJSON();
  const orderedPlugins = sortPluginsByOrder(plugins);
  const searchable = plugins.filter((p) => p.methods.includes("search"));
  const enabledCount = searchable.filter((p) => enabledSources.has(p.name)).length;
  // 状态标签：实测优先于「是否支持播放」
  const statusOf = (p) => {
    const st = sourceStatus[p.name];
    const label = st === "ok" ? "实测有结果" : st === "fail" ? "实测失效" : st === "empty" ? "上次无结果" : "未探测";
    const cls = st === "ok" ? "st-ok" : st === "fail" ? "st-fail" : st === "empty" ? "st-empty" : "st-unknown";
    return { label, cls };
  };
  const badgeOf = (p) => {
    const s = statusOf(p);
    const failCount = fails[p.name] || 0;
    return `<span class="plugin-badge ${s.cls}">${s.label}</span>` +
      (failCount ? `<span class="plugin-badge st-fail">连续失败 ${failCount}/${FAIL_THRESHOLD} 次</span>` : "") +
      (p.methods.includes("search") ? "" : '<span class="plugin-badge st-unknown">不支持搜索</span>');
  };
  const toggleOf = (p) => {
    const enabled = enabledSources.has(p.name);
    if (!p.methods.includes("search")) {
      return '<span class="plugin-locked" title="该音源不支持搜索，无法加入搜索范围">—</span>';
    }
    return `<button class="switch" role="switch" aria-checked="${enabled}" aria-label="${esc(p.name)}：${enabled ? "已启用" : "已关闭"}" data-toggle="${esc(p.name)}"></button>`;
  };

  let body;
  if (pluginViewMode === "table") {
    // 表格视图：对齐桌面端 plugin-table 的 # / 音源 / 版本 / 作者 / 能力 / 操作
    body = `<div class="plugin-table-wrap">
      <table class="plugin-table">
        <thead><tr>
          <th style="width:48px">#</th>
          <th style="width:200px">音源</th>
          <th style="width:90px">版本</th>
          <th style="width:120px">作者</th>
          <th style="width:120px">状态</th>
          <th>能力</th>
          <th style="width:90px">启用</th>
        </tr></thead>
        <tbody>${orderedPlugins.map((p, i) => {
          const enabled = enabledSources.has(p.name);
          const preferred = PREFERRED_SOURCES.includes(p.name);
          return `<tr class="plugin-row${enabled ? "" : " off"}" data-name="${esc(p.name)}">
            <td class="pt-idx">${i + 1}</td>
            <td class="pt-name" title="${esc(p.name)}">${esc(p.name)}${preferred ? ' <span class="source-star" title="推荐音源（实测稳定）">★</span>' : ""}</td>
            <td class="pt-ver">v${esc(p.version || "-")}</td>
            <td class="pt-author" title="${esc(p.author || "")}">${esc(p.author || "未知作者")}</td>
            <td class="pt-status">${badgeOf(p)}</td>
            <td class="pt-methods" title="${esc(p.methods.join(", "))}">${methodLabels(p.methods).map((m) => `<span class="method-chip">${esc(m)}</span>`).join("")}</td>
            <td class="pt-toggle">${toggleOf(p)}</td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`;
  } else {
    body = orderedPlugins.map((p) => {
      const canSearch = p.methods.includes("search");
      const canPlay = p.methods.includes("getMediaSource");
      const enabled = enabledSources.has(p.name);
      const preferred = PREFERRED_SOURCES.includes(p.name);
      return `<div class="plugin-card${enabled ? "" : " off"}" data-name="${esc(p.name)}">
        <div class="plugin-icon">${canPlay ? "🎵" : "🔍"}</div>
        <div class="plugin-info">
          <div class="plugin-name">${esc(p.name)}${preferred ? ' <span class="source-star" title="推荐音源（实测稳定）">★</span>' : ""}</div>
          <div class="plugin-meta">v${esc(p.version || "-")} · ${p.methods.length} 个能力 · ${canPlay ? "支持播放" : "仅搜索/歌词"}</div>
          <div class="plugin-badges">${badgeOf(p)}</div>
        </div>
        <div class="plugin-methods" title="${esc(p.methods.join(", "))}">${methodLabels(p.methods).map((m) => `<span class="method-chip">${esc(m)}</span>`).join("")}</div>
        ${toggleOf(p)}
      </div>`;
    }).join("");
  }

  $("content").innerHTML =
    `<div class="info-bar">共 <b>${plugins.length}</b> 个音源 · 已启用 <b>${enabledCount}</b>/${searchable.length} 个可搜索音源` +
    `${autoSourceMode ? " · <span class=\"muted-note\">自动模式已开启，搜索时会自动剔除失效源</span>" : ""}` +
    `<button class="text-btn" id="pluginRefreshBtn">↻ 刷新</button>` +
    `<button class="text-btn" id="pluginViewBtn" style="margin-left:auto">${pluginViewMode === "table" ? "▤ 表格" : "▦ 卡片"}</button></div>` +
    body;

  const viewBtn = $("pluginViewBtn");
  if (viewBtn) viewBtn.onclick = () => {
    pluginViewMode = pluginViewMode === "table" ? "card" : "table";
    if (!saveJSON("mf_plugin_view", pluginViewMode)) toast("保存失败", "error");
    renderPluginList();
  };

  // 手动刷新音源列表：装了新插件 / 插件更新后不用等缓存过期。
  // 用 fresh 绕过前端与服务端两层缓存，否则「刷新」拿到的还是旧列表。
  const refreshBtn = $("pluginRefreshBtn");
  if (refreshBtn) refreshBtn.onclick = async () => {
    refreshBtn.disabled = true;
    refreshBtn.textContent = "刷新中…";
    try {
      const r = await api("/api/plugins", undefined, { fresh: true });
      const next = Array.isArray(r.plugins) ? r.plugins : [];
      const changed = next.length !== plugins.length ||
        next.some((p, i) => !plugins[i] || p.name !== plugins[i].name || p.hash !== plugins[i].hash);
      plugins = next;
      // 列表变了：侧栏音源、下拉框都要跟着重建
      renderSources();
      fillToplistSources();
      fillRecommendSources();
      renderPluginList();
      toast(changed ? `音源列表已更新（${next.length} 个）` : `已是最新（${next.length} 个音源）`);
    } catch (e) {
      toast("刷新失败：" + (e.message || "未知错误"), "error");
      refreshBtn.disabled = false;
      refreshBtn.textContent = "↻ 刷新";
    }
  };

  // 开关交互：与侧栏音源项共用同一份 enabledSources，改动后两边立即同步。
  $("content").querySelectorAll("[data-toggle]").forEach((btn) => {
    btn.onclick = () => {
      const name = btn.dataset.toggle;
      // 手动干预 → 退出自动模式，完全尊重用户选择（与侧栏逻辑一致）
      if (autoSourceMode) {
        autoSourceMode = false;
        saveJSON("mf_auto_sources", false);
      }
      if (enabledSources.has(name)) enabledSources.delete(name);
      else enabledSources.add(name);
      saveJSON("mf_source_choice", [...enabledSources]);
      renderSources();
      renderPluginList();
      // renderPluginList 重建了整个 DOM，焦点已丢到 body —— 键盘用户 Tab 到开关
      // 按 Enter 后会失去位置。侧栏 renderSources 有 focusedSource 恢复，这里必须同样恢复。
      const again = [...$("content").querySelectorAll("[data-toggle]")].find((b) => b.dataset.toggle === name);
      if (again) again.focus();
      announce(`${name} 已${enabledSources.has(name) ? "启用" : "关闭"}`);
    };
  });
  announce(`音源管理，共 ${plugins.length} 个音源`);
}

/**
 * 小说书源中心（只展示清单，不解释书源规则）。
 * 每次渲染都带代次号：切换视图/重复点击时，先返回的旧请求不能覆盖新页面。
 */
let novelRenderToken = 0;
/**
 * 听书页点书：切到搜索视图，限定可播的公开有声书音源，搜完直接播第一条。
 * 不修改用户自己选的音源（enabledSources），只在本轮搜索里覆盖。
 */
async function playAudiobook(keyword, platform) {
  if (typeof keyword !== "string" || !keyword.trim()) return;
  if (typeof platform !== "string" || !platform.trim()) return toast("听书音源暂不可用", "error");
  $("searchInput").value = keyword;
  switchView("search");
  await doSearch(true, { keyword, onlySources: [platform], autoplay: true });
}

async function renderNovelSources(opts = {}) {
  const token = ++novelRenderToken;
  $("content").innerHTML = '<div class="loading">听书与书源清单加载中…</div>';
  let data, books;
  try {
    [data, books] = await Promise.all([
      api("/api/novel/sources", undefined, opts),
      api("/api/novel/audiobooks", undefined, opts).catch(() => null),
    ]);
  } catch (e) {
    if (token !== novelRenderToken || currentView !== "novel") return;
    $("content").innerHTML = `<div class="error-state"><div class="empty-icon">📚</div>` +
      `<div class="empty-title">书源清单加载失败</div>` +
      `<div class="empty-hint">${esc(e.message || "请稍后重试")}</div>` +
      `<button class="text-btn" id="novelRetryBtn" style="margin-top:14px">↻ 重试</button></div>`;
    const retry = $("novelRetryBtn");
    if (retry) retry.onclick = () => renderNovelSources({ fresh: true });
    return;
  }
  // 服务端常量清单，仍按形状过滤：外层数组 + 元素字段都要校验，
  // 一个坏元素不能让整页渲染抛异常（错误语义：正常空 ≠ 临时故障）。
  const sources = (Array.isArray(data.sources) ? data.sources : []).filter((s) =>
    s && typeof s.name === "string" && typeof s.url === "string" &&
    /^https?:\/\//i.test(s.url) && typeof s.scheme === "string" &&
    s.scheme.startsWith("legado://import/bookSource?src="));
  if (token !== novelRenderToken || currentView !== "novel") return;

  const verifiedAt = typeof data.verifiedAt === "string" ? data.verifiedAt : "未知";
  // 免配置直用清单：用 location.origin 拼绝对地址，手机上的阅读 App 不能解析相对路径。
  // scheme 与「复制地址」一样必须 encodeURIComponent，否则 URL 里的 ? & 会串进 scheme 参数。
  const ready = data.ready && typeof data.ready.path === "string" ? data.ready : null;
  const readyAbs = ready ? new URL(ready.path, location.origin).href : "";
  const readyScheme = ready ? `legado://import/bookSource?src=${encodeURIComponent(readyAbs)}` : "";
  const readyCard = ready && Number.isFinite(ready.count) && ready.count > 0
    ? `<div class="novel-card novel-ready" data-url="${esc(readyAbs)}" data-scheme="${esc(readyScheme)}">
      <div class="novel-icon">✅</div>
      <div class="novel-info">
        <div class="novel-name">免配置直用清单 <span class="novel-count">${esc(ready.count)} 源</span></div>
        <div class="novel-url">${esc(readyAbs)}</div>
        <div class="novel-note">已剔除需登录、需手填 Cookie、响应慢、重复的源，导入即可用</div>
      </div>
      <div class="novel-actions">
        <button class="mini-btn" data-copy="url" title="复制免配置清单的导入地址">复制地址</button>
        <button class="mini-btn" data-copy="scheme" title="一键导入免配置清单">一键导入</button>
      </div>
    </div>` : "";
  const cards = sources.map((s) => {
    const count = Number.isFinite(s.count) && s.count >= 0 ? s.count : "—";
    return `<div class="novel-card" data-url="${esc(s.url)}" data-scheme="${esc(s.scheme)}">
      <div class="novel-icon">📖</div>
      <div class="novel-info">
        <div class="novel-name">${esc(s.name)} <span class="novel-count">${esc(count)} 源</span></div>
        <div class="novel-url">${esc(s.url)}</div>
        <div class="novel-note">${esc(typeof s.note === "string" ? s.note : "")}</div>
      </div>
      <div class="novel-actions">
        <button class="mini-btn" data-copy="url" title="复制网络导入地址">复制地址</button>
        <button class="mini-btn" data-copy="scheme" title="复制阅读 App 一键导入链接">一键导入</button>
      </div>
    </div>`;
  }).join("");
  const pickPlatform = books && typeof books.platform === "string" ? books.platform : "";
  const picks = books && Array.isArray(books.picks) ? books.picks.filter((p) =>
    p && typeof p.keyword === "string" && typeof p.label === "string") : [];
  // 按平台分组渲染：国际组放真能播的书卡，本地区只列平台（加密音频网页端播不了，
  // 不放点了没声音的按钮）。老接口没有 groups 时回退成单组，避免旧服务端白屏。
  const rawGroups = books && Array.isArray(books.groups) ? books.groups : [];
  const groups = rawGroups.length
    ? rawGroups.filter((g) => g && typeof g.id === "string" && typeof g.label === "string").map((g) => ({
      id: g.id,
      label: g.label,
      tag: typeof g.tag === "string" ? g.tag : "",
      platform: typeof g.platform === "string" ? g.platform : "",
      picks: Array.isArray(g.picks) ? g.picks.filter((p) =>
        p && typeof p.keyword === "string" && typeof p.label === "string") : [],
      platforms: Array.isArray(g.platforms) ? g.platforms.filter((n) => typeof n === "string") : [],
      hint: typeof g.hint === "string" ? g.hint : "",
    }))
    : (pickPlatform && picks.length
      ? [{ id: "international", label: "🎧 在线听书", tag: "点一下直接播 · 公开有声书 · 无需登录",
        platform: pickPlatform, picks, platforms: [],
        hint: "音频来自公开馆藏音源，以英文有声书为主；播放走本站代理，支持倍速。" }]
      : []);
  const pickCards = groups.map((g) => {
    const cards = g.platform && g.picks.length
      ? `<div class="audiobook-grid">${g.picks.map((p) =>
        `<button class="audiobook-pick" data-kw="${esc(p.keyword)}" data-platform="${esc(g.platform)}" title="搜索并播放：${esc(p.label)}">
          <span class="audiobook-label">${esc(p.label)}</span>
          <span class="audiobook-note">${esc(typeof p.note === "string" ? p.note : "")}</span>
        </button>`).join("")}</div>`
      : "";
    const chips = g.platforms.length
      ? `<div class="audiobook-platforms">${g.platforms.map((n) =>
        `<span class="audiobook-platform">${esc(n)}</span>`).join("")}</div>` : "";
    return `<div class="audiobook-section" data-group="${esc(g.id)}">
      <div class="audiobook-head">${esc(g.label)} <span class="audiobook-sub">${esc(g.tag)}</span></div>
      ${cards || chips || '<div class="empty-inline">暂无可用内容</div>'}
      <div class="audiobook-hint">${esc(g.hint)}</div>
    </div>`;
  }).join("") +
    (groups.length ? `<div class="audiobook-hint audiobook-footnote">下方书源清单用于阅读 App「看小说」，与在线听书不要混用。</div>` : "");
  $("content").innerHTML = pickCards +
    `<div class="info-bar">阅读 / Legado 书源订阅 · 核验于 <b>${esc(verifiedAt)}</b> · 共 <b>${sources.length}</b> 条` +
    `<button class="text-btn" id="novelRefreshBtn" style="margin-left:auto">↻ 刷新</button></div>` +
    `<div class="novel-guide">阅读 App → 我的 → 书源管理 → 右上角 ⋮ → 网络导入，粘贴「复制地址」；` +
    `手机浏览器点「一键导入」可直接跳转阅读 App。书源由阅读 App 解析，本站不抓取、不解释规则。</div>` +
    readyCard + (cards || '<div class="empty-inline">暂无可用书源</div>');

  $("content").querySelectorAll(".audiobook-pick").forEach((btn) => {
    btn.onclick = () => playAudiobook(btn.dataset.kw, btn.dataset.platform);
  });

  const refresh = $("novelRefreshBtn");
  if (refresh) refresh.onclick = () => renderNovelSources({ fresh: true });
  $("content").querySelectorAll("[data-copy]").forEach((btn) => {
    btn.onclick = async () => {
      const card = btn.closest(".novel-card");
      if (!card) return;
      const text = btn.dataset.copy === "scheme" ? card.dataset.scheme : card.dataset.url;
      const ok = await copyText(text);
      toast(ok ? (btn.dataset.copy === "scheme" ? "一键导入链接已复制" : "网络导入地址已复制") : "复制失败，请手动选择地址", ok ? "" : "error");
    };
  });
  announce(`小说书源，共 ${sources.length} 条`);
}

/** 复制到剪贴板：HTTPS 用 Clipboard API，本地 http 降级到 execCommand */
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  } catch {
    return false;
  }
}

function fillToplistSources() {
  $("toplistSource").innerHTML = `<option value="">全部音源</option>` +
    plugins.filter((p) => p.methods.includes("getTopLists"))
      .map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("");
}

function fillRecommendSources() {
  $("recommendSource").innerHTML = plugins
    .filter((p) => p.methods.includes("getRecommendSheetsByTag"))
    .map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("");
}

// ── 搜索历史 ───────────────────────────────────────────
// 对齐桌面端 setting-view/Normal 的 maxHistoryLength（默认 30，可选 15/30/50/100/200）。
// 存储与展示必须用同一个上限，否则存了却点不到。
const HISTORY_MAX_OPTIONS = [15, 30, 50, 100, 200];
function historyMax() {
  const n = Number(loadJSON("mf_history_max", 30));
  return HISTORY_MAX_OPTIONS.includes(n) ? n : 30; // 坏配置自愈，不能让 0/NaN 清空历史
}
let historyIndex = -1;  // 键盘高亮的下拉项索引：-1 = 未进入列表
function renderSearchHistory() {
  const box = $("searchHistory");
  // 清空/删光后必须收起下拉，否则留下一个带边框的空白浮层挡住内容
  if (!searchHistory.length) { box.innerHTML = ""; box.classList.remove("show"); historyIndex = -1; return; }
  box.innerHTML = `<div class="history-title">最近搜索 <button id="clearHistory">清空</button></div>` +
    // 展示上限与存储上限保持一致：存 20 条只显示 8 条时，第 9~20 条永远点不到
    `<div class="history-list" role="listbox" aria-label="最近搜索">` +
    searchHistory.slice(0, historyMax()).map((k, i) => `<div class="history-item" role="option" id="history-opt-${i}" data-k="${esc(k)}" aria-selected="false" tabindex="-1"><span class="history-text">${esc(k)}</span><button class="history-del" data-del="${esc(k)}" title="删除这条记录" aria-label="删除搜索记录：${esc(k)}">✕</button></div>`).join("") +
    `</div>`;
  box.querySelectorAll(".history-item").forEach((el) => {
    el.onclick = (e) => {
      // 点删除按钮不触发搜索
      if (e.target.closest(".history-del")) return;
      $("searchInput").value = el.dataset.k;
      closeHistory();
      doSearch();
    };
  });
  // 单条删除：对齐桌面端 SearchHistory 的 removeSearchHistory
  box.querySelectorAll(".history-del").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const k = btn.dataset.del;
      const items = [...box.querySelectorAll(".history-item")];
      const idx = items.indexOf(btn.closest(".history-item"));
      // 与 addHistory 同理：写前重读，别让别的标签页刚加的记录被旧副本吞掉
      const next = loadArrJSON("mf_history").filter((x) => x !== k);
      if (!saveJSON("mf_history", next)) {
        toast("删除失败：浏览器存储不可用", "error");
        return;
      }
      searchHistory = next;
      renderSearchHistory();
      // 重建 DOM 后焦点会掉到 body，键盘用户得从头 Tab；把焦点交给相邻的删除按钮
      const after = [...box.querySelectorAll(".history-del")];
      if (after.length) after[Math.min(idx, after.length - 1)].focus();
      else $("searchInput").focus();
      toast(`已删除「${k}」`);
    };
  });
  $("clearHistory").onclick = (e) => {
    e.stopPropagation();
    if (!saveJSON("mf_history", [])) { toast("清空失败：浏览器存储不可用", "error"); return; }
    searchHistory = [];
    renderSearchHistory();
    $("searchInput").focus();
  };
}
/** 关闭历史下拉并把焦点还给输入框 */
function closeHistory() {
  const box = $("searchHistory");
  if (box) box.classList.remove("show");
  historyIndex = -1;
  const inp = $("searchInput");
  if (inp && document.activeElement !== inp && document.activeElement !== document.body) inp.focus();
}
/** 高亮第 i 条历史（-1 取消高亮），并把它滚进视野 */
function highlightHistory(i) {
  const box = $("searchHistory");
  if (!box) return;
  const items = [...box.querySelectorAll(".history-item")];
  if (!items.length) return;
  historyIndex = Math.max(-1, Math.min(i, items.length - 1));
  items.forEach((el, idx) => {
    const on = idx === historyIndex;
    el.classList.toggle("active", on);
    el.setAttribute("aria-selected", String(on));
  });
  if (historyIndex >= 0) {
    items[historyIndex].scrollIntoView({ block: "nearest" });
    // 焦点跟着高亮走，读屏用户才能听到当前选到哪一条
    items[historyIndex].focus({ preventScroll: true });
  }
}
function addHistory(kw) {
  // 写前重读：内存副本可能过期（另一个标签页刚加过词），直接覆盖会丢数据
  const next = [kw, ...loadArrJSON("mf_history").filter((k) => k !== kw)].slice(0, historyMax());
  // 写失败就回滚，避免界面显示一条实际没存下的历史记录
  if (!saveJSON("mf_history", next)) {
    toast("搜索历史保存失败：浏览器存储不可用", "error");
    return;
  }
  searchHistory = next;
  renderSearchHistory();
}
$("searchInput").onfocus = () => { if (searchHistory.length) $("searchHistory").classList.add("show"); };
// 失焦延时关闭会让「Tab 进历史项」时焦点已经落到一个正在消失的元素上，
// 浏览器把焦点丢回 body，键盘用户根本选不了历史词。改成用焦点进出判断：
// 焦点还在搜索框或历史下拉内部时不关闭。
$("searchInput").onblur = () => {
  setTimeout(() => {
    const active = document.activeElement;
    const box = $("searchHistory");
    const stillInside = active && (active.id === "searchInput" || (box && box.contains(active)));
    if (!stillInside && box) box.classList.remove("show");
  }, 150);
};
$("clearSearch").onclick = () => {
  $("searchInput").value = "";
  $("searchInput").focus();
  // focus 会触发 onfocus 重新弹出历史下拉，这里再关掉
  $("searchHistory").classList.remove("show");
  empty("🎵", "输入关键词开始搜索", "结果按音源分组，点击歌曲即可播放");
};

// ── 导航 ───────────────────────────────────────────────
/**
 * 移动端侧边栏的开关。侧边栏与遮罩必须同步：
 * 只切侧边栏的 .open 类，遮罩不知道面板开没开 → 点击主区域关不掉，
 * 或者遮罩一直挡着界面。统一走这两个函数保证两者状态一致。
 */
function openSidebar() {
  const sb = $("sidebar");
  sb.classList.add("open");
  // 抽屉式侧栏（窄屏）打开时锁住背景滚动：否则在遮罩上滑动会连带滚动背后的列表，
  // 关掉侧栏后用户已经不在原来的阅读位置。CSS 只在窄屏断点里真正生效。
  document.body.classList.add("nav-open");
  const scrim = $("sidebarScrim");
  if (scrim) scrim.classList.add("show");
  // 打开后焦点必须进到面板里：否则键盘用户还停在被遮住的页面上，
  // Tab 会一路走到看不见的地方，也不知道面板已经打开。
  const first = sb.querySelector(".nav-item") || sb.querySelector("button");
  if (first) {
    openSidebar._prevFocus = document.activeElement;
    first.focus({ preventScroll: true });
  }
}
function closeSidebar() {
  const sb = $("sidebar");
  const wasOpen = sb.classList.contains("open");
  sb.classList.remove("open");
  document.body.classList.remove("nav-open");
  const scrim = $("sidebarScrim");
  if (scrim) scrim.classList.remove("show");
  // 关闭时把焦点还给打开它的按钮，否则焦点会停在已被隐藏的侧栏里。
  if (wasOpen) {
    const prev = openSidebar._prevFocus;
    openSidebar._prevFocus = null;
    if (prev && prev.isConnected && prev.offsetParent !== null) prev.focus({ preventScroll: true });
  }
}
function toggleSidebar() {
  if ($("sidebar").classList.contains("open")) closeSidebar();
  else openSidebar();
}
const sidebarScrim = $("sidebarScrim");
if (sidebarScrim) sidebarScrim.onclick = closeSidebar;
// 抽屉打开时 Tab 只能在侧栏内循环：否则焦点会跑到遮罩背后看不见的按钮上，
// 用户按 Enter 会误触发被盖住的操作。与 showModal 的焦点圈约定一致。
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  const sb = $("sidebar");
  if (!sb || !sb.classList.contains("open")) return;
  const f = [...sb.querySelectorAll('button, input, select, a[href], [tabindex="0"]')]
    .filter((el) => !el.disabled && el.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!sb.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
});

function switchView(view, opt = {}) {
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  // 离开搜索视图要断开自动加载观察器：它绑在旧 DOM 上，
  // 留着会在别的视图里误触发 loadMoreSearch（页面已重建，按钮已不存在）。
  if (autoLoadObserver) { try { autoLoadObserver.disconnect(); } catch { /* ignore */ } autoLoadObserver = null; }
  currentView = view;
  $("searchBox").style.display = view === "search" ? "flex" : "none";
  $("searchTabs").style.display = view === "search" ? "flex" : "none";
  $("toplistSource").style.display = view === "toplists" ? "block" : "none";
  $("recommendSource").style.display = view === "recommend" ? "block" : "none";
  syncNavNavigator();
  $("viewTitle").textContent = {
    search: "搜索音乐", favorites: "我的收藏", recent: "最近播放", recommend: "推荐歌单", latest: "最新歌曲",
    toplists: "排行榜", plugins: "音源管理", novel: "小说书源", settings: "设置", shortcuts: "快捷键",
    sheet: "本地歌单", starredSheet: "收藏歌单", download: "下载管理", local: "本地音乐", theme: "主题外观",
  }[view];
  closeSidebar();
  // 同步 URL hash（可分享、可后退），并持久化视图；opt.restore 时跳过避免覆盖子页面状态
  // 用 pushState 而不是 replaceState：replaceState 不会新增历史记录，
  // 用户点导航切页后按浏览器"后退"会直接离开本站，而不是退回上一个视图 ——
  // 注释里写的"可后退"必须真的成立。
  // opt.restore / 首次进入时不写历史（避免刷新一次就多一条记录）。
  // opt.noHash：详情类视图（album/artist）没有对应的侧边栏入口，不是可分享的顶层视图，
  // 改 hash 会破坏「刷新回到详情页」——刷新后 hash 与 nav.view 不一致，
  // init() 里的深链判断会让 hash 赢，详情页就被冲掉了。
  // （当前 album/artist 的恢复路径不走 switchView，而是手工铺视图状态；
  //  这个开关是留给将来「详情视图改走 switchView」的。）
  const hashChanged = location.hash.slice(1) !== view;
  if (hashChanged && !opt.noHash) {
    if (opt.restore || opt.silent) history.replaceState(null, "", "#" + view);
    else history.pushState(null, "", "#" + view);
  }
  if (!opt.restore) saveNav({ view });
  // 恢复子页面时跳过默认加载，避免与子页面加载并发、互相覆盖
  if (opt.skipLoad) {
    if (view === "search") empty("🎵", "输入关键词开始搜索", "结果按音源分组，点击歌曲即可播放");
    return;
  }
  if (view === "toplists") loadToplists();
  else if (view === "recommend") loadRecommendTags();
  else if (view === "latest") loadLatest();
  else if (view === "sheet") { if (navSheetId && findSheet(navSheetId)) renderSheetView(navSheetId); else switchView("favorites"); }
  else if (view === "starredSheet") { if (navSheetId) openStarredSheet(navSheetId); else switchView("recommend"); }
  else if (view === "plugins") renderPluginList();
  else if (view === "novel") renderNovelSources();
  else if (view === "download") renderDownloads();
  else if (view === "local") renderLocalMusic();
  else if (view === "favorites") renderFavorites();
  else if (view === "recent") renderRecent();
  else if (view === "settings") renderSettings();
  else if (view === "theme") renderTheme();
  else if (view === "shortcuts") renderShortcuts();
  else if (view === "search") {
    // 与 backToSearch() 一致：搜索结果留在内存里，从其它视图切回来不该清空。
    // 桌面端 SearchResult 由全局 store 保留，Web 这边对应 searchMoreState。
    if (searchMoreState) renderSearchResult(searchMoreState);
    else empty("🎵", "输入关键词开始搜索", "结果按音源分组，点击歌曲即可播放");
  }
  else empty("🎵", "输入关键词开始搜索", "结果按音源分组，点击歌曲即可播放");
}
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.onclick = () => { switchView(btn.dataset.view); pushNavHistory(btn.dataset.view); };
});

// ── 前进/后退（对齐桌面端 Header 的 Navigator）─────────────────
// 桌面端用 history.state.idx / history.length 判断能否前进后退；
// Web 的 hash 路由没有 idx，只能自己维护一份「本次会话内的视图历史栈」。
const navHistoryStack = [];
let navHistoryIndex = -1;
let navHistoryRestoring = false;
/** 记录一次视图跳转；同一视图重复点击不产生新记录 */
function pushNavHistory(view) {
  if (navHistoryRestoring) return;
  if (navHistoryStack[navHistoryIndex] === view) return;
  // 新跳转：截断「前进」方向的历史，否则会出现「后退又前进到未来视图」的怪事
  navHistoryStack.length = navHistoryIndex + 1;
  navHistoryStack.push(view);
  navHistoryIndex = navHistoryStack.length - 1;
  syncNavNavigator();
}
function syncNavNavigator() {
  const back = $("navBackBtn");
  const fwd = $("navForwardBtn");
  if (!back || !fwd) return;
  const canBack = navHistoryIndex > 0;
  const canFwd = navHistoryIndex < navHistoryStack.length - 1;
  back.disabled = !canBack;
  fwd.disabled = !canFwd;
  back.title = canBack ? "后退" : "已经是第一页";
  fwd.title = canFwd ? "前进" : "已经是最后一页";
  back.setAttribute("aria-disabled", String(!canBack));
  fwd.setAttribute("aria-disabled", String(!canFwd));
}
function navGo(delta) {
  const target = navHistoryIndex + delta;
  if (target < 0 || target >= navHistoryStack.length) return;
  const view = navHistoryStack[target];
  if (!view || !document.querySelector(`.nav-item[data-view="${view}"]`)) return;
  navHistoryIndex = target;
  navHistoryRestoring = true;
  // 用 replaceState：不把「后退」本身再记成一条新历史，否则再点前进会原地打转
  switchView(view, { silent: true });
  navHistoryRestoring = false;
  syncNavNavigator();
}
$("navBackBtn").onclick = () => navGo(-1);
$("navForwardBtn").onclick = () => navGo(1);

// hash 路由监听：地址栏 hash 变了要跟着切视图。
// 原先只在 init 时读一次 hash（深链首次打开有效），
// 后果是「把分享链接粘到已打开的标签页」毫无反应 ——
// hash 变成 #settings 了，界面还停在原页面。
// 同时监听 popstate：浏览器前进/后退也会改 hash，两者都会触发 hashchange，
// 但 popstate 更早，用它做兜底能覆盖 hash 没变、只有历史记录变化的情况。
window.addEventListener("hashchange", () => {
  const v = location.hash.replace("#", "");
  if (!v || v === currentView) return;
  // 未知 hash 不切视图（避免手输 #foo 把界面清空）
  if (!document.querySelector(`.nav-item[data-view="${v}"]`)) return;
  switchView(v, { silent: true });
  pushNavHistory(v);
});
window.addEventListener("popstate", () => {
  const v = location.hash.replace("#", "");
  if (!v || v === currentView) return;
  if (!document.querySelector(`.nav-item[data-view="${v}"]`)) return;
  switchView(v, { silent: true });
  pushNavHistory(v);
});
$("recommendSource").onchange = () => { if (currentView === "recommend") loadRecommendTags(); };
$("toplistSource").onchange = () => { if (currentView === "toplists") loadToplists(); };
$("menuBtn").onclick = () => toggleSidebar();
// 搜索分类切换：切完立即用当前关键词重新搜，避免 tab 变了结果还是上一类
function selectSearchType(type, tab) {
  if (!type || type === searchType) return;
  searchType = type;
  document.querySelectorAll(".search-tab").forEach((b) => {
    const on = b.dataset.type === searchType;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
    // roving tabindex：只有当前 tab 留在 Tab 序列里，方向键在 tablist 内移动
    b.tabIndex = on ? 0 : -1;
  });
  if (tab && tab.focus) tab.focus({ preventScroll: true });
  const kw = $("searchInput").value.trim();
  if (kw) doSearch();
  else {
    searchMoreState = null;
    empty("🔍", `切换到${{ album: "专辑", artist: "歌手", sheet: "歌单" }[searchType]}搜索`, "输入关键词开始搜索");
  }
}
$("searchTabs").addEventListener("click", (e) => {
  const tab = e.target.closest(".search-tab");
  if (!tab) return;
  selectSearchType(tab.dataset.type, tab);
});
// ARIA tabs 模式：方向键在 tab 间移动（对齐桌面端 Tab.Group 的键盘行为）
$("searchTabs").addEventListener("keydown", (e) => {
  const tab = e.target.closest(".search-tab");
  if (!tab) return;
  const tabs = [...$("searchTabs").querySelectorAll(".search-tab")];
  const idx = tabs.indexOf(tab);
  let next = -1;
  if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
  else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = tabs.length - 1;
  else return;
  e.preventDefault();
  // 不冒泡：document 上的全局方向键是「上一首/下一首」，
  // 之前在分类 Tab 上按 → 会一边切分类一边跳歌。
  e.stopPropagation();
  selectSearchType(tabs[next].dataset.type, tabs[next]);
});
/** 给一组 tab 绑定方向键导航（roving tabindex） */
function bindTablistKeys(tablist, onSelect) {
  if (!tablist) return;
  tablist.addEventListener("keydown", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (!tab) return;
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const idx = tabs.indexOf(tab);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    // 与搜索分类 Tab 同理：方向键属于 tablist，不能冒泡成全局切歌。
    e.stopPropagation();
    tabs[next].focus({ preventScroll: true });
    if (onSelect) onSelect(tabs[next]);
  });
}

// ── 搜索 ───────────────────────────────────────────────
// 搜索分页状态：首次搜索与「加载更多」共用，切到别的视图后自然失效
let searchMoreState = null;
// 搜索分类：桌面端 SearchResult 支持 music / album / artist / sheet 四类
let searchType = "music";

async function doSearch(fresh = false, opts = {}) {
  const kw = typeof opts.keyword === "string" ? opts.keyword.trim() : $("searchInput").value.trim();
  if (!kw) return toast("请输入关键词");
  // 听书页可以限定单一音源（如 Internet Archive），且搜完自动播第一条。
  // 不写进 enabledSources：用户自己选的音源不能被听书页悄悄改掉。
  const only = Array.isArray(opts.onlySources) && opts.onlySources.length ? opts.onlySources : null;
  // 0 音源必须拦截：空 platform 会被服务端当成「未指定」→ 反而搜索全部音源。
  // 「全不选」或自动模式剔除全部失效源后点搜索，用户意图（只搜启用的源）
  // 会被完全反转，且 loading 文案写「0 个音源」实际却是全源请求。
  // 用「实际存在且已启用」的源数，而不是 enabledSources.size：
  // 后者可能含已卸载插件的陈旧条目 → 拦截失效 → 往服务端发不存在的源名 → 搜不到东西。
  const liveSources = (only || [...enabledSources]).filter((n) =>
    plugins.some((p) => p.name === n && p.methods.includes("search")));
  if (!liveSources.length) {
    toast("没有启用的音源，请先到「音源管理」开启", "error");
    if (currentView !== "plugins") switchView("plugins");
    return;
  }
  const seq = ++searchSeq; // 并发搜索时只让最后一次的结果落盘
  // 还要看视图归属：搜索飞行中用户点了左侧「音源管理」，旧响应回来后
  // 只比 seq 是过不了关的（seq 没变），结果会直接画到音源管理页上。
  const vt = viewToken();
  $("searchHistory").classList.remove("show");
  addHistory(kw);
  saveNav({ view: "search", keyword: kw, searchType });
  loading(`正在搜索「${kw}」· ${liveSources.length} 个音源...`);
  const sources = liveSources.map(encodeURIComponent).join(",");
  try {
    const r = await api(`/api/search?keyword=${encodeURIComponent(kw)}&page=1&platform=${sources}&type=${searchType}`, undefined, { fresh });
    if (seq !== searchSeq || isViewStale(vt)) return;
    const groups = r.data || [];
    // **按侧栏音源顺序排列分组**：
    // 多音源是并行请求，服务端按响应完成顺序返回分组 → 顺序每次都不一样
    // （实测 Audius 有时排在哔哩哔哩前面）。用户看到的分组顺序应该跟左侧
    // 音源列表一致，否则同一个位置每次刷新是不同的音源。
    // 排序键用侧栏音源列表的顺序；不在列表里的（理论上没有）排到末尾。
    {
      const order = new Map();
      document.querySelectorAll("#sourceList .source-item").forEach((el, i) => {
        if (el.dataset.name) order.set(el.dataset.name, i);
      });
      const rank = (name) => (order.has(name) ? order.get(name) : Number.MAX_SAFE_INTEGER);
      groups.sort((a, b) => rank(a?.platform) - rank(b?.platform));
    }
    // 记录各音源本次搜索状态：ok / fail / empty，用于左侧音源列表标记 + 结果分组提示
    const reqSources = new Set([...liveSources, ...groups.map((g) => g.platform)]);
    // 需要清零失败计数的音源（本次搜索有结果说明该源可用）
    const resetFails = [];
    reqSources.forEach((name) => {
      const g = groups.find((x) => x.platform === name);
      const hasData = g && g.data.length > 0;
      sourceStatus[name] = !g || !hasData ? "empty" : "ok";
      // 单次搜索错误不等于音源失效：交给 markSourceFail 累计 3 次才剔除，避免瞬时抖动永久误杀
      if (g && g.error && !hasData) markSourceFail(name);
      if (hasData) resetFails.push(name);
    });
    saveJSON("mf_source_status", sourceStatus);
    // 清零失败计数必须在 markSourceFail 写盘之后、基于最新值进行：
    // 若沿用循环前读到的旧快照写回，会把 markSourceFail 刚累加的计数覆盖回旧值，
    // 导致「累计 3 次才剔除」的容错永远达不到。
    if (resetFails.length) {
      const fails = loadFailsJSON();
      let changed = false;
      resetFails.forEach((name) => { if (fails[name]) { delete fails[name]; changed = true; } });
      if (changed) saveJSON("mf_source_fails", fails);
    }
    // 自动模式：把本次实测结果反馈到启用列表（失效源剔除、新可用源纳入），下次搜索自动切换
    if (autoSourceMode) {
      const searchable = plugins.filter((p) => p.methods.includes("search"));
      enabledSources = autoPickSources(searchable);
      saveJSON("mf_source_choice", [...enabledSources]);
    }
    renderSources();
    if (!groups.length) { searchMoreState = null; return emptyResult("😔", "没有找到结果", "试试其他关键词，或检查左侧音源筛选"); }
    // allEnd 来自服务端顶层信号：空结果的分组被服务端过滤后，
    // 它们携带的 isEnd:true 只能靠这个字段传过来。
    searchMoreState = { kw, page: 1, groups, sources, type: searchType, allEnd: r.allEnd === true };
    renderSearchResult(searchMoreState);
    // 听书页：搜索到结果后直接播第一条。playlist 已由 renderSearchResult 铺好。
    // 必须是真实用户点击触发的这条链，autoplay 政策才放行；这里正是。
    if (opts.autoplay) {
      const first = playlist.findIndex((s) => s && s.id);
      if (first >= 0) playIndex(first);
      else toast("这本书暂时没有可播放的音频", "error");
    }
  } catch (e) {
    if (seq !== searchSeq || isViewStale(vt)) return;
    announce("搜索失败：" + e.message);
    $("content").innerHTML = `<div class="error-state"><div>搜索失败</div><div class="empty-hint">${esc(e.message)}</div><button class="retry-btn" onclick="doSearch(true)">重试</button></div>`;
  }
}

/**
 * 渲染搜索结果分组（首次搜索与「加载更多」共用）。
 * 服务端已经返回 isEnd 并支持 page 参数，但前端以前硬编码 page=1 且忽略 isEnd，
 * 用户想听第一页之后的歌完全没有入口。
 */
/** 媒体卡片的点击/键盘事件：委托到内容容器，避免每次搜索叠加监听器 */
function bindMediaCards() {
  const root = $("content");
  if (!root) return;
  // 封面兜底每次渲染都要重新绑定（新节点是全新的）
  bindArtFallback(root);
  if (root._mediaCardsBound) return;
  root._mediaCardsBound = true;
  const open = (card) => {
    const item = (window.__mediaItems || [])[+card.dataset.i];
    if (!item) return;
    if (window.__mediaType === "album") loadAlbumDetail(item);
    else if (window.__mediaType === "artist") loadArtistDetail(item);
    else loadSheetSongs(item);
  };
  root.addEventListener("click", (e) => {
    const card = e.target.closest(".media-card");
    if (card) open(card);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.code !== "Space") return;
    const card = e.target.closest(".media-card");
    if (card) { e.preventDefault(); e.stopPropagation(); open(card); }
  });
}

/**
 * 媒体卡片角标：对齐桌面端 MusicSheetlikeItem 的 album-play-info。
 * 桌面端显示创建日期与播放量；不同插件字段名不统一，这里做多字段兜底。
 */
function mediaBadge(item) {
  const parts = [];
  // 创建时间：createAt / createTime / createDate，毫秒或秒都要能认
  const raw = item.createAt || item.createTime || item.createDate;
  const ts = typeof raw === "number" ? raw : Number(raw);
  if (Number.isFinite(ts) && ts > 0) {
    const ms = ts < 1e11 ? ts * 1000 : ts; // 秒级时间戳乘回毫秒
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      parts.push(`<span class="media-badge-date">${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}</span>`);
    }
  }
  // 播放量：playCount / playcount / listenCount
  const plays = item.playCount ?? item.playcount ?? item.listenCount;
  const n = Number(plays);
  if (Number.isFinite(n) && n > 0) {
    const text = n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, "") + " 万" : String(Math.floor(n));
    parts.push(`<span class="media-badge-plays">🎧 ${esc(text)}</span>`);
  }
  return parts.join("");
}

/** 搜索结果底部状态：对齐桌面端 BottomLoadingState 的 加载更多/加载中/已到底 三态 */
function bottomLoadingState(st, hasMore, count, unit = "首") {
  if (st.error) return `<div class="load-more-wrap"><div class="bottom-loading-state error">
    加载失败：${esc(st.error)} <button class="retry-btn" onclick="loadMoreSearch()">重试</button>
  </div></div>`;
  if (st.loading) return `<div class="load-more-wrap"><div class="bottom-loading-state">
    <span class="bottom-spinner" aria-hidden="true"></span>正在加载第 ${st.page + 1} 页...
  </div></div>`;
  if (hasMore) return `<div class="load-more-wrap"><button class="load-more-btn" onclick="loadMoreSearch()">加载更多 · 第 ${st.page + 1} 页</button></div>`;
  return `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${count} ${unit}</div></div>`;
}
/**
 * 自动加载更多的触发器：对齐桌面端 BottomLoadingState 的 IntersectionObserver。
 *
 * 为什么不用 scroll 事件：桌面端观察底部加载条，只要它进入视口就触发。
 * Web 端原来靠 scroll + 阈值，但「结果不足一屏」时页面不可滚动 → 根本不产生
 * scroll 事件 → 底部按钮明明在视口里（用户看得见、可点），自动加载却永远不触发。
 * 用户必须手动点一下「加载更多」才能继续 —— 功能在特定布局下静默失效。
 *
 * 每次渲染都会重建 DOM，观察器要跟着重新绑定：断开旧的再观察新的。
 */
let autoLoadObserver = null;
function bindAutoLoadMore() {
  if (autoLoadObserver) { try { autoLoadObserver.disconnect(); } catch { /* ignore */ } autoLoadObserver = null; }
  if (!autoLoadMore || currentView !== "search") return;
  const st = searchMoreState;
  if (!st || st.loading) return;
  const btn = document.querySelector(".load-more-btn");
  // 没有按钮 = 已到底 / 加载失败 / 正在加载，都不需要观察
  if (!btn) return;
  if (!("IntersectionObserver" in window)) return;
  autoLoadObserver = new IntersectionObserver((entries) => {
    const hit = entries.some((e) => e.isIntersecting);
    if (!hit) return;
    const cur = searchMoreState;
    if (!cur || cur.loading) return;
    if (!document.querySelector(".load-more-btn")) return; // 观察期间状态变了（已到底）
    loadMoreSearch();
  }, { rootMargin: "0px 0px 160px 0px" });
  autoLoadObserver.observe(btn);
}

function renderSearchResult(st) {
  const { kw } = st;
  // 大小写敏感只在展示层过滤：上游插件大多自己做模糊搜索，
  // 我们不能把「区分大小写」塞进 /api/search 的 URL 里指望它们都懂。
  // 保留 st.groups 原样，加载更多仍能拿到完整分页数据。
  const groups = caseSensitiveSearch
    ? st.groups.map((g) => {
      if (g.error) return g;
      const data = (g.data || []).filter((item) => {
        const fields = [item.title, item.name, item.artist, item.album, item.description];
        return fields.some((v) => String(v ?? "").includes(kw));
      });
      return { ...g, data };
    })
    : st.groups;
  // 专辑/歌手/歌单：桌面端 SearchResult 的卡片视图，不是歌曲列表
  if (st.type && st.type !== "music") {
    const label = { album: "专辑", artist: "歌手", sheet: "歌单" }[st.type] || "结果";
    window.__mediaItems = [];
    window.__mediaType = st.type;
    const cards = groups.map((g) => {
      if (g.error && !g.data.length) return `<div class="media-group-title">${esc(g.platform)} <span class="source-state-badge">暂不可用</span>${g.error ? ` <span class="source-error">${esc(g.error)}</span>` : ""}</div>`;
      return `<div class="media-group"><div class="media-group-title">${esc(g.platform)} · ${g.data.length} 个${label}</div>
        <div class="media-grid">${g.data.map((item) => {
          const i = window.__mediaItems.push({ ...item, platform: g.platform }) - 1;
          const art = item.artwork ? escUrl(proxy(item.artwork)) : "";
          const title = st.type === "artist" ? (item.name || item.title) : (item.title || "未命名");
          const sub = st.type === "album" ? (item.artist || "未知歌手") : st.type === "sheet" ? (item.artist || "在线歌单") : "歌手";
          // 角标信息：对齐桌面端 MusicSheetlikeItem 的 album-play-info（创建时间 + 播放量）
          const badge = mediaBadge(item);
          return `<div class="media-card ${st.type}" data-i="${i}" tabindex="0" role="button" aria-label="打开${label}：${esc(title)}">
            <div class="media-art-wrap">
              ${art ? `<img class="media-art" src="${art}" alt="" loading="lazy" data-art="media-art">` : `<div class="media-art media-art-ph">♪</div>`}
              ${badge ? `<div class="media-badge-info">${badge}</div>` : ""}
            </div>
            <div class="media-card-title" title="${esc(title)}">${esc(title)}</div>
            <div class="media-card-sub" title="${esc(sub)}">${esc(sub)}</div>
          </div>`;
        }).join("")}</div></div>`;
    }).join("");
    // 当前启用的音源大多不支持 sheet 搜索（只有少数插件实现），
    // 空结果要给明确出路，否则用户会以为搜索坏了。
    if (!window.__mediaItems.length) {
      const tip = st.type === "sheet" ? "当前音源不支持歌单搜索，推荐歌单页有更多发现" : "换个关键词，或到音源管理启用更多音源";
      $("content").innerHTML = emptyHtml("🔍", `没有找到${label}结果`, tip) +
        (st.type === "sheet" ? `<div class="settings-actions" style="justify-content:center;margin-top:14px"><button class="text-btn" onclick="switchView('recommend')">去推荐歌单 →</button></div>` : "") + `</div>`;
      setCurrentList([]);
      return;
    }
    const hasMore = st.allEnd !== true && groups.some((g) => g.isEnd === false);
    // bindAutoLoadMore() 是副作用函数（返回 undefined），不能拼进 innerHTML：
    // 旧写法把它当成字符串拼接，页面尾部出现字面量 "undefined"，而真正的
    // 底部分页状态（加载更多/加载中/已到底/失败重试）被当成一条独立语句丢掉。
    // 顺序也必须和歌曲分支一致：先写 DOM，再绑定卡片与观察器，否则
    // bindAutoLoadMore() 查不到刚生成的 .load-more-btn。
    $("content").innerHTML = `<div class="info-bar">搜索「<b>${esc(kw)}</b>」· ${window.__mediaItems.length} 个${label}结果</div>${cards}` +
      bottomLoadingState(st, hasMore, window.__mediaItems.length, "个结果");
    bindMediaCards();
    bindAutoLoadMore();
    setCurrentList([]); // 非歌曲结果不该让「下一首」播放上一次的列表
    return;
  }
  let idx = 0;
  const failCount = groups.filter((g) => g.error && !g.data.length).length;
  // 分组可折叠：一次搜索可能返回十几个音源 × 几十首，页面会长到要滚动好几屏。
  // 让用户能只展开关心的音源，而不是被迫一路滚到底。
  // 折叠状态按音源名记忆（localStorage），下次搜同一个词还保持原样。
  const collapsed = new Set(loadArrJSON("mf_collapsed_groups"));
  const hasMore = st.allEnd !== true && groups.some((g) => g.isEnd === false);
  $("content").innerHTML = `<div class="info-bar">搜索「<b>${esc(kw)}</b>」· ${groups.reduce((n, g) => n + g.data.length, 0)} 首结果${failCount ? ` · <span class="muted-note">${failCount} 个音源暂不可用</span>` : ""}</div>` +
    groups.map((g, gi) => {
      if (g.error && !g.data.length) return `<div class="source-group source-group-failed"><div class="source-group-header"><span>${esc(g.platform)} <span class="source-state-badge">暂不可用</span></span><span class="source-error">${esc(g.error)}</span></div></div>`;
      const isCollapsed = collapsed.has(g.platform);
      // aria-controls 是 IDREFS（空格分隔）：音源名含空格（如 "Internet Archive"）会被
      // 拆成两个 id，辅助技术无法关联。用分组序号生成稳定、合法的 id。
      const gid = `grp-${gi}`;
      // 折叠头做成按钮：可聚焦、可回车触发，键盘用户也能展开/收起
      return `<div class="source-group${isCollapsed ? " collapsed" : ""}" data-group="${esc(g.platform)}">
        <button class="source-group-header group-toggle" aria-expanded="${!isCollapsed}" aria-controls="${gid}">
          <span class="group-caret" aria-hidden="true">${isCollapsed ? "▸" : "▾"}</span>
          <span>${esc(g.platform)}</span><span class="source-badge">${g.data.length} 首</span>
        </button>
        <div class="song-list" id="${gid}"${isCollapsed ? " hidden" : ""}>${g.data.map((s) => songRow(s, idx++)).join("")}</div>
      </div>`;
    }).join("") +
    bottomLoadingState(st, hasMore, groups.reduce((n, g) => n + (g.data || []).length, 0));
  setCurrentList(groups.flatMap((g) => g.data || []));
  bindSongRows();
  bindGroupToggles();
  bindAutoLoadMore();
}

/** 追加下一页：按 platform 合并到已有分组，不能丢掉第一页结果 */
async function loadMoreSearch() {
  const st = searchMoreState;
  if (!st || st.loading) return;
  st.loading = true;
  st.error = null;
  renderSearchResult(st); // 底部立刻切成「加载中」，别让按钮看起来还能再点一次
  // 捕获发起时的搜索序号：翻页请求飞行中用户可能搜了新词（doSearch 递增 searchSeq
  // 并换掉 searchMoreState）。若不校验，旧翻页回来后会用旧 st 重绘 content，
  // 把用户刚看到的新搜索结果整个覆盖回旧词——界面凭空倒退。
  const seq = searchSeq;
  // 翻页飞行中切到别的页面时，searchMoreState 仍是同一个对象，
  // 只比 state 引用挡不住 —— 用视图 token 判断这次响应是否还属于当前页面。
  const vt = viewToken();
  const next = st.page + 1;
  try {
    const r = await api(`/api/search?keyword=${encodeURIComponent(st.kw)}&page=${next}&platform=${st.sources}&type=${st.type || "music"}`, undefined, { fresh: true });
    // 新搜索已发起 或 状态对象已被换掉（视图切换等）：丢弃这次过期结果，
    // 绝不能重绘——否则旧词的结果会盖掉用户正在看的新词结果。
    if (seq !== searchSeq || searchMoreState !== st || isViewStale(vt)) return;
    let freshCount = 0;
    (r.data || []).forEach((g) => {
      const old = st.groups.find((x) => x.platform === g.platform);
      if (!old) { st.groups.push(g); freshCount += (g.data || []).length; return; }
      // 去重：部分插件不同页会重复返回同一首歌
      const seen = new Set(old.data.map(favKey));
      // 追加时同步写入 seen：上游可能在同一页里重复返回同一首歌，
      // 只用原始集合过滤会让页内重复整批通过（跨页去重有效、页内失效）。
      const fresh = (g.data || []).filter((s) => {
        const k = favKey(s);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      old.data.push(...fresh);
      freshCount += fresh.length;
      if (g.isEnd !== undefined) old.isEnd = g.isEnd;
    });
    st.page = next;
    st.allEnd = r.allEnd === true || freshCount === 0;
    st.loading = false;
    renderSearchResult(st);
    toast(`已加载第 ${next} 页`);
  } catch (e) {
    if (seq !== searchSeq || searchMoreState !== st || isViewStale(vt)) return; // 过期请求的失败也不该弹给用户
    st.loading = false;
    st.error = e.message || "加载失败";
    renderSearchResult(st); // 底部保留「加载失败 + 重试」，不能只靠一闪而过的 toast
    toast("加载更多失败：" + e.message, "error");
  } finally {
    st.loading = false; // 旧对象即使过期也要解锁，避免它永远停在 loading 态（虽然已被丢弃）
  }
}
$("searchBtn").onclick = () => doSearch(); // 不能直接绑定：事件对象会被当成 fresh 参数，导致每次都绕过缓存
$("searchInput").onkeydown = (e) => {
  // 中文输入法还在组合拼音时按回车，是"选定当前候选词"，不是"提交搜索"。
  // 此时 e.isComposing 为 true，必须放行给输入法，否则会触发一次半成品搜索
  //（搜的是没选完的拼音），再选完词又搜一次，用户看到两次结果来回跳。
  if (e.isComposing || e.keyCode === 229) return;
  const box = $("searchHistory");
  const hasHistory = box && box.classList.contains("show") && box.querySelectorAll(".history-item").length;
  if (hasHistory && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    // ↓ 从输入框进入列表第一项；已在列表中则上下移动；到顶/底后回到输入框
    const step = e.key === "ArrowDown" ? 1 : -1;
    const next = historyIndex < 0 ? (step > 0 ? 0 : 0) : historyIndex + step;
    if (next < 0) { highlightHistory(-1); $("searchInput").focus(); }
    else highlightHistory(next);
    return;
  }
  if (hasHistory && e.key === "Escape") {
    e.preventDefault();
    closeHistory();
    return;
  }
  if (e.key === "Enter") {
    // 已经用方向键选中了某条历史，直接用它搜索，不用输入框里的文字
    if (hasHistory && historyIndex >= 0) {
      const sel = box.querySelectorAll(".history-item")[historyIndex];
      if (sel) {
        e.preventDefault();
        $("searchInput").value = sel.dataset.k;
        closeHistory();
        doSearch();
        return;
      }
    }
    doSearch();
  }
};
// 历史列表项自身的键盘操作（焦点已在列表内时）
document.addEventListener("keydown", (e) => {
  const box = $("searchHistory");
  if (!box || !box.classList.contains("show")) return;
  const item = e.target && e.target.closest && e.target.closest(".history-item");
  if (!item) return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    // 必须 stopImmediatePropagation：全局快捷键监听器也挂在 document 上，
    // 普通 stopPropagation 只阻止冒泡到 document 之外，挡不住同一个元素上的另一个监听器。
    e.stopImmediatePropagation();
    $("searchInput").value = item.dataset.k;
    closeHistory();
    doSearch();
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    e.stopImmediatePropagation();
    const items = [...box.querySelectorAll(".history-item")];
    const idx = items.indexOf(item);
    const next = e.key === "ArrowDown" ? idx + 1 : idx - 1;
    if (next < 0) { highlightHistory(-1); $("searchInput").focus(); }
    else highlightHistory(next);
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeHistory();
  }
});

function songRow(s, i, opt = {}) {
  const fav = favorites.some((f) => favKey(f) === favKey(s));
  // 表格专用的列（歌手/专辑/时长/音源）在卡片视图用不上：
  // 每行少渲染 4 个节点，88 行就是 352 个节点 —— 搜索结果反复重绘时能明显省下内存与时间。
  const tableCols = opt.tableCols !== undefined ? opt.tableCols : listViewMode === "table";
  // 可聚焦 + 显式 button 语义：播放列表原本是 div+onclick，键盘用户完全无法选歌。
  // aria-label 带上歌手，避免屏幕阅读器只读出「01 晴天」而分不清同名歌曲。
  // opt.time 用于最近播放页：把播放时间显示在歌名下方，而不是占用时长列
  // （最近播放没有可靠时长，用"3 分钟前"比空白列更有信息量）。
  const metaExtra = opt.time ? " · " + esc(opt.time) : "";
  // data-key = 歌曲身份（favKey）。刷新时长要靠它定位行：
  // 各页面的 data-i 索引空间并不一致（收藏页/最近播放页用各自的列表，
  // 搜索页用跨分组连续编号），靠 window.__songs[data-i] 反查会取到别的歌。
  return `<div class="song-row" data-i="${i}" data-key="${esc(favKey(s))}"
    data-title="${esc(s.title || "")}" data-artist="${esc(s.artist || "")}"
    data-album="${esc(s.album || "")}" data-duration="${Number(s.duration) || 0}"
    data-platform="${esc(s.platform || "")}"
    tabindex="0" role="button" aria-label="播放：${esc(s.title)} - ${esc(s.artist || "未知歌手")}">
    <div class="song-index">${String(i + 1).padStart(2, "0")}</div>
    ${s.artwork ? `<img class="song-art" src="${escUrl(proxy(s.artwork))}" alt="" loading="lazy" data-art="song-art">` : `<div class="song-art song-art-ph">♪</div>`}
    <div class="song-main">
      <div class="song-title">${esc(s.title)}</div>
      <div class="song-meta">${esc(s.artist)}${s.album ? " · " + esc(s.album) : ""}${metaExtra}</div>
    </div>
    ${tableCols ? `<span class="cell-artist">${esc(s.artist || "")}</span>
    <span class="cell-album">${esc(s.album || "")}</span>
    <div class="song-duration">${s.duration ? fmtTime(s.duration) : ""}</div>
    <span class="cell-platform">${esc(s.platform || "")}</span>` : ""}
    <div class="song-ops">
      ${(() => {
        // 对齐桌面端 MusicDownloaded：可下载 ⬇ / 下载中 ⧗ / 已下载 ✓
        const st = s._local ? "done" : downloadStateOf(s);
        if (st === "done") {
          return `<span class="row-downloaded" title="已下载到本地" aria-label="已下载到本地">✓</span>`;
        }
        if (st === "pending") {
          return `<span class="row-downloaded pending" title="下载中" aria-label="下载中">⧗</span>`;
        }
        return `<button class="row-download-btn" data-dl="${i}" title="下载到本地" aria-label="下载到本地：${esc(s.title)}">⬇</button>`;
      })()}
      <button class="row-fav ${fav ? "faved" : ""}" data-fav="${i}" title="收藏" aria-label="${fav ? "取消收藏" : "收藏"}：${esc(s.title)}" aria-pressed="${fav}">${fav ? "♥" : "♡"}</button>
    </div>
    <div class="play-hint">▶</div>
  </div>`;
}

// ── 列表多选（对齐桌面端 MusicList 的 Ctrl+A / Shift / Ctrl）──────
// 桌面端用 activeItems:Set<rowIndex> 管理选中态。Web 没有虚拟列表，
// 但同一份数据可能被渲染成卡片/表格两种 DOM，所以选中态只存索引，
// 每次通过 applyRowSelection 同步到当前 DOM，避免 DOM 节点换掉后状态丢失。
let selectedRows = new Set();
let lastSelectedRow = -1;
function clearRowSelection() { selectedRows = new Set(); lastSelectedRow = -1; }
function applyRowSelection() {
  document.querySelectorAll("#content .song-row:not(.download-row)").forEach((row) => {
    const on = selectedRows.has(Number(row.dataset.i));
    row.classList.toggle("selected", on);
    row.setAttribute("aria-selected", String(on));
  });
}
function updateRowSelection(i, evt) {
  const songs = window.__songs || [];
  if (i < 0 || i >= songs.length) return;
  if (evt.shiftKey) {
    // 桌面端以 lastActiveIndex 为锚点做区间选择；没有锚点时退化为当前行。
    const start = lastSelectedRow >= 0 ? lastSelectedRow : i;
    selectedRows = new Set();
    for (let k = Math.min(start, i); k <= Math.max(start, i); k++) selectedRows.add(k);
  } else if (evt.ctrlKey || evt.metaKey) {
    // macOS 上 Command 与 Windows 的 Ctrl 等价，别让 Mac 用户没法多选。
    if (selectedRows.has(i)) selectedRows.delete(i);
    else selectedRows.add(i);
    // 桌面端（MusicList/index.tsx）Ctrl 分支不更新 lastActiveIndexRef：
    // 锚点只在「无修饰键点击」时移动。Ctrl 点选后再 Shift 连选，
    // 区间是从最后一次普通点击的那行算起，而不是最后 Ctrl 选中的行。
    // 之前这里更新了锚点，与桌面端不一致，Shift 连选范围会差一截。
  } else {
    selectedRows = new Set([i]);
    lastSelectedRow = i;
  }
  applyRowSelection();
}
function selectedSongs() {
  const songs = window.__songs || [];
  return [...selectedRows].filter((i) => i >= 0 && i < songs.length).sort((a, b) => a - b).map((i) => songs[i]);
}

// ── 歌曲右键菜单（对齐桌面端 showMusicContextMenu）───────────
let ctxSong = null;
let ctxSongs = [];
let ctxExtra = [];
function placeContextMenu(menu, x, y) {
  // 记住是谁触发的菜单：关闭后要把焦点还回去，否则键盘用户按 Esc 会掉到 body，
  // 下次 Tab 从页面顶部重新开始（与 showModal/侧栏抽屉的焦点约定保持一致）。
  // 菜单已打开时不覆盖——那时 activeElement 可能已经在菜单项上。
  if (menu.style.display === "none" && document.activeElement && document.activeElement !== document.body) {
    menu._prevFocus = document.activeElement;
  }
  menu.style.display = "flex";
  // 贴边时向内收，避免菜单超出视口被裁切
  const rect = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) + "px";
  const first = menu.querySelector(".ctx-item");
  if (first) first.focus();
}

/**
 * 子菜单：对齐桌面端 ContextMenu 的 subMenu。
 * 桌面端是「悬浮展开」的二级菜单；Web 用同一套 DOM（#ctxSubMenu），
 * 悬停父项时显示、移出时隐藏，键盘可用 →/← 进入与返回。
 */
let ctxSubItems = null; // 当前子菜单的候选项
function ctxShowSubMenu(anchor, items) {
  const sub = $("ctxSubMenu");
  if (!sub) return;
  ctxSubItems = items;
  sub.innerHTML = items.map((it, i) =>
    `<button class="ctx-item" role="menuitem" data-sub="${i}"><span class="ctx-icon">${esc(it.icon || "•")}</span>${esc(it.label)}</button>`
  ).join("");
  sub.style.display = "flex";
  // 贴着父项右侧；右侧放不下就翻到左侧
  const a = anchor.getBoundingClientRect();
  const r = sub.getBoundingClientRect();
  let left = a.right - 4;
  if (left + r.width > window.innerWidth - 8) left = Math.max(8, a.left - r.width + 4);
  sub.style.left = left + "px";
  sub.style.top = Math.max(8, Math.min(a.top - 6, window.innerHeight - r.height - 8)) + "px";
}
function ctxHideSubMenu() {
  const sub = $("ctxSubMenu");
  if (sub) sub.style.display = "none";
  ctxSubItems = null;
}

function showContextMenu(x, y, song, extra = []) {
  if (!song) return;
  ctxSong = song;
  ctxSongs = [];
  ctxExtra = extra;
  const menu = $("ctxMenu");
  const fav = favorites.some((f) => favKey(f) === favKey(song));
  // 「添加到歌单」做成子菜单：直接列出本地歌单，省掉再开一个选择器
  const sheetItems = localSheets.length
    ? localSheets.map((s) => ({ label: s.title, icon: "♪", sheetId: s.id }))
    : [];
  sheetItems.push({ label: "新建歌单…", icon: "＋", openPicker: true });
  menu.innerHTML = `
    <div class="ctx-head">
      <div class="ctx-title">${esc(song.title || "未命名")}</div>
      <div class="ctx-sub">${esc(song.artist || "未知歌手")}${song.album ? " · " + esc(song.album) : ""}</div>
    </div>
    <button class="ctx-item" role="menuitem" data-action="next"><span class="ctx-icon">⏭</span>下一首播放</button>
    <button class="ctx-item ctx-item-parent" role="menuitem" aria-haspopup="true" aria-expanded="false" data-action="sheet-sub"><span class="ctx-icon">＋</span>添加到歌单<span class="ctx-caret">▸</span></button>
    <button class="ctx-item" role="menuitem" data-action="fav"><span class="ctx-icon">${fav ? "♥" : "♡"}</span>${fav ? "取消收藏" : "收藏歌曲"}</button>
    <div class="ctx-divider"></div>
    <button class="ctx-item" role="menuitem" data-action="detail"><span class="ctx-icon">ⓘ</span>歌曲详情</button>
    <button class="ctx-item" role="menuitem" data-action="search"><span class="ctx-icon">🔍</span>搜索同名歌曲</button>
    <button class="ctx-item" role="menuitem" data-action="copy"><span class="ctx-icon">⧉</span>复制歌曲信息</button>
    ${song._local ? "" : `<button class="ctx-item" role="menuitem" data-action="download"><span class="ctx-icon">⬇</span>下载到本地</button>`}
    ${extra.map((it) => `<button class="ctx-item" role="menuitem" data-action="${esc(it.action)}"><span class="ctx-icon">${esc(it.icon || "•")}</span>${esc(it.label)}</button>`).join("")}`;
  // 子菜单项的点击数据
  window.__ctxSheetItems = sheetItems;
  placeContextMenu(menu, x, y);
}
/** 批量右键：菜单项与桌面端 showMusicContextMenu(array) 保持一致 */
function showBatchContextMenu(x, y, songs) {
  const items = songs.filter((s) => s && s.title);
  if (!items.length) return;
  ctxSong = items[0];
  ctxSongs = items;
  ctxExtra = [];
  const menu = $("ctxMenu");
  menu.innerHTML = `
    <div class="ctx-head">
      <div class="ctx-title">已选中 ${items.length} 首歌曲</div>
      <div class="ctx-sub">批量操作 · Ctrl/⌘ 点选，Shift 连选</div>
    </div>
    <button class="ctx-item" role="menuitem" data-action="batch:next"><span class="ctx-icon">⏭</span>下一首播放</button>
    <button class="ctx-item" role="menuitem" data-action="batch:sheet"><span class="ctx-icon">＋</span>添加到歌单</button>
    <button class="ctx-item" role="menuitem" data-action="batch:download"><span class="ctx-icon">⬇</span>下载到本地</button>
    <div class="ctx-divider"></div>
    <button class="ctx-item" role="menuitem" data-action="batch:clear"><span class="ctx-icon">✕</span>取消选择</button>`;
  placeContextMenu(menu, x, y);
}
/** 侧栏树等非歌曲对象的右键菜单：只显示传入的操作，不混入播放/收藏项 */
function showSimpleContextMenu(x, y, title, items) {
  if (!items.length) return;
  ctxSong = { title: String(title || "") };
  ctxSongs = [];
  ctxExtra = items;
  const menu = $("ctxMenu");
  menu.innerHTML = `<div class="ctx-head"><div class="ctx-title">${esc(title || "")}</div></div>` +
    items.map((it) => `<button class="ctx-item" role="menuitem" data-action="${esc(it.action)}"><span class="ctx-icon">${esc(it.icon || "•")}</span>${esc(it.label)}</button>`).join("");
  placeContextMenu(menu, x, y);
}
function hideContextMenu() {
  const menu = $("ctxMenu");
  if (menu && menu.style.display !== "none") {
    menu.style.display = "none";
    // 归还焦点：触发元素可能已被重绘移除，必须先检查 isConnected。
    const prev = menu._prevFocus;
    menu._prevFocus = null;
    if (prev && prev.isConnected && prev.offsetParent !== null) prev.focus({ preventScroll: true });
  }
  ctxHideSubMenu();
  ctxSong = null;
  ctxSongs = [];
  ctxExtra = [];
}
// ── 歌单体系（对齐桌面端 MusicSheet / MySheets / StarredSheets）──
// 本地歌单存 localStorage。只存播放必需的字段，避免 artwork/base64 把 5MB 配额撑爆。
let localSheets = loadArrJSON("mf_sheets");
let starredSheets = loadArrJSON("mf_starred_sheets");
function persistSheets() {
  if (!saveJSON("mf_sheets", localSheets)) toast("歌单保存失败：本地存储已满", "error");
}
function persistStarred() {
  if (!saveJSON("mf_starred_sheets", starredSheets)) toast("收藏歌单保存失败：本地存储已满", "error");
}
/**
 * 写前重新读存储（与 toggleFavorite 同一套约定）。
 * storage 事件在另一个标签页到达有先后，靠事件同步不足以消除 read-modify-write 竞态：
 * 两个标签页同时往歌单加歌，后写的那个会把先写的整份数组覆盖掉。
 */
function reloadSheetsFromStorage() {
  localSheets = loadArrJSON("mf_sheets");
  starredSheets = loadArrJSON("mf_starred_sheets");
}
/**
 * 歌曲的「标准字段」：这些由宿主统一维护，其余字段一律当作插件私有字段。
 * 私有字段是音源定位资源的必需品，丢了歌就播不了：
 *   - B 站：bvid / cid（字幕按「视频 + 分P」维度，只给 bvid 会挑错分P）
 *   - 网易云：_songId（宿主转换 id 后仍要原始 id）
 *   - Internet Archive：fileName / fileDir / servers（直链靠这三个拼）
 */
const STANDARD_SONG_FIELDS = new Set([
  "platform", "id", "title", "artist", "album", "artwork", "duration",
  "_local", "_size",
  // "at" 是最近播放记录的时间戳，不是歌曲属性：跟着歌对象到处传会让
  // renderRecent 还原出来的歌也带上时间戳，白占字段。
  "at",
]);
/**
 * 提取歌曲的插件私有字段。
 *
 * 不能硬编码白名单：插件多、字段杂（bvid/cid/aid/_songId/fileDir/servers/mediaId…），
 * 写死清单的话新插件一装就漏 —— 症状是「收藏的歌点开没声音」「最近播放里那首播不了」。
 * 改成「标准字段之外全留」，但要挡掉可能撑爆 localStorage 的大值：
 * 只留标量与短字符串数组，对象/长文本/长数组一律不存。
 */
function songExtras(s) {
  const out = {};
  if (!s || typeof s !== "object" || Array.isArray(s)) return out;
  for (const [k, v] of Object.entries(s)) {
    if (STANDARD_SONG_FIELDS.has(k)) continue;
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    if (v === null || v === undefined) continue;
    const t = typeof v;
    if (t === "string") {
      if (v.length > 512) continue; // 长文本（歌词、简介）对播放没用，别占配额
      out[k] = v;
    } else if (t === "number" || t === "boolean") {
      out[k] = v;
    } else if (Array.isArray(v)) {
      if (v.length > 32) continue;
      if (!v.every((x) => typeof x === "string" || typeof x === "number" || typeof x === "boolean")) continue;
      out[k] = v;
    }
  }
  return out;
}
function slimSong(s) {
  return { platform: s.platform, id: s.id, title: s.title, artist: s.artist,
    album: s.album, artwork: s.artwork, duration: s.duration, ...songExtras(s) };
}
function newSheet(title) {
  reloadSheetsFromStorage();
  const sheet = {
    id: "s_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: String(title || "新建歌单").slice(0, 30),
    songs: [], createdAt: Date.now(),
  };
  localSheets.push(sheet);
  persistSheets();
  renderSheetTree();
  return sheet;
}
function findSheet(id) { return localSheets.find((s) => s.id === id); }
function addSongsToSheet(sheetId, songs) {
  reloadSheetsFromStorage();
  const sheet = findSheet(sheetId);
  if (!sheet) return 0;
  const items = (Array.isArray(songs) ? songs : [songs]).filter((s) => s && s.title);
  const keys = new Set(sheet.songs.map(favKey));
  let added = 0;
  for (const s of items) {
    const k = favKey(s);
    if (keys.has(k)) continue;
    keys.add(k);
    sheet.songs.push(slimSong(s));
    added++;
  }
  if (added) { persistSheets(); renderSheetTree(); }
  return added;
}
function removeFromSheet(sheetId, key) {
  reloadSheetsFromStorage();
  const sheet = findSheet(sheetId);
  if (!sheet) return;
  sheet.songs = sheet.songs.filter((s) => favKey(s) !== key);
  persistSheets();
  renderSheetTree();
}
function starOnlineSheet(sheet) {
  if (!sheet || !sheet.id) return;
  reloadSheetsFromStorage();
  const key = `${sheet.platform}::${sheet.id}`;
  if (starredSheets.some((s) => `${s.platform}::${s.id}` === key)) {
    return toast("这张歌单已经收藏过了");
  }
  starredSheets.push({ platform: sheet.platform, id: sheet.id,
    title: sheet.title || "未命名歌单", artwork: sheet.artwork, coverImgUrl: sheet.coverImgUrl,
    at: Date.now() });
  persistStarred();
  renderSheetTree();
  toast("已收藏歌单");
}
function unstarSheet(platform, id) {
  reloadSheetsFromStorage();
  starredSheets = starredSheets.filter((s) => !(s.platform === platform && String(s.id) === String(id)));
  persistStarred();
  renderSheetTree();
  toast("已取消收藏");
}
/** 侧栏树右键：桌面端 MySheets / StarredSheets 都有 onContextMenu */
function bindTreeContextMenu(box, resolve) {
  if (!box || box._ctxBound) return;
  box._ctxBound = true;
  box.addEventListener("contextmenu", (e) => {
    const item = e.target.closest && e.target.closest(".tree-item");
    if (!item) return;
    e.preventDefault();
    resolve(item, e.clientX, e.clientY);
  });
  // 键盘用户用 Menu / Shift+F10 打开同一菜单
  box.addEventListener("keydown", (e) => {
    if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
    const item = e.target.closest && e.target.closest(".tree-item");
    if (!item) return;
    e.preventDefault();
    const rect = item.getBoundingClientRect();
    resolve(item, rect.left + 24, rect.top + 20);
  });
}
function renderSheetTree() {
  const box = $("sheetList");
  if (!box) return;
  box.innerHTML = localSheets.length
    ? localSheets.map((s) => `<div class="tree-item${currentView === "sheet" && navSheetId === s.id ? " active" : ""}" data-sheet="${esc(s.id)}" tabindex="0" role="button" title="${esc(s.title)}"><span class="tree-icon">${s.id === "__favorites__" ? "♥" : "♪"}</span><span class="tree-name">${esc(s.title)}</span><span class="tree-count">${s.songs.length}</span></div>`).join("")
    : `<div class="tree-empty">还没有本地歌单 · 点上方 ＋ 新建</div>`;
  bindTreeContextMenu(box, (item, x, y) => {
    const id = item.dataset.sheet;
    const sheet = findSheet(id);
    if (!sheet || id === "__favorites__") return; // 桌面端默认收藏歌单不提供重命名/删除
    showSimpleContextMenu(x, y, sheet.title, [
      { action: "custom:renameSheet", icon: "✎", label: "重命名歌单", onClick: () => renameSheetById(id) },
      { action: "custom:deleteSheet", icon: "🗑", label: "删除歌单", onClick: () => deleteSheetById(id) },
    ]);
  });
  const starBox = $("starredList");
  if (starBox) {
    starBox.innerHTML = starredSheets.length
      ? starredSheets.map((s) => `<div class="tree-item${currentView === "starredSheet" && navSheetId === `${s.platform}::${s.id}` ? " active" : ""}" data-star="${esc(`${s.platform}::${s.id}`)}" tabindex="0" role="button" title="${esc(s.title)}"><span class="tree-icon">✦</span><span class="tree-name">${esc(s.title)}</span></div>`).join("")
      : `<div class="tree-empty">还没有收藏的歌单</div>`;
    bindTreeContextMenu(starBox, (item, x, y) => {
      const key = item.dataset.star;
      const sheet = starredSheets.find((s) => `${s.platform}::${s.id}` === key);
      if (!sheet) return;
      showSimpleContextMenu(x, y, sheet.title, [
        { action: "custom:unstarSheet", icon: "✕", label: "取消收藏歌单", onClick: () => unstarSheetByKey(key) },
      ]);
    });
  }
}
let navSheetId = null; // 当前打开的歌单 id（本地歌单或 platform::id）

/**
 * 侧栏树上直接点击歌单进入子页面时，同步地址栏 hash 与导航高亮。
 * switchView 覆盖的是从导航按钮进入的路径，树上点击进入不会经过它 ——
 * 结果 hash 停在上一页，复制出来的分享链接打开后是完全不同的页面。
 */
function syncTreeNav(view) {
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  // 刷新恢复期间不写历史，否则每刷新一次就多一条记录
  if (!navRestoring && location.hash.slice(1) !== view) history.pushState(null, "", "#" + view);
}

/** 重命名本地歌单：详情页按钮与侧栏右键菜单共用同一份逻辑 */
function renameSheetById(id) {
  reloadSheetsFromStorage();
  const sheet = findSheet(id);
  if (!sheet) return;
  showModal({ title: "重命名歌单", message: "给歌单起个新名字", priority: true,
    hint: `当前名称：${sheet.title}`,
    buttons: [{ label: "取消" }, { label: "保存", primary: true, onClick: () => {} }] });
  // showModal 的按钮不支持输入，用内联输入框替换说明区
  const msg = $("modalMsg");
  msg.innerHTML = `<input id="sheetRenameInput" maxlength="30" value="${esc(sheet.title)}" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--panel);color:var(--text)">`;
  const ok = $("modalActions").querySelector(".primary");
  ok.onclick = () => {
    const v = $("sheetRenameInput").value.trim();
    if (!v) return toast("名称不能为空", "error");
    // 弹窗打开期间另一标签页可能删了/改了这张歌单：按 id 重新取，
    // 不能改弹窗打开时捕获的对象引用（它已经脱离本地数组，改了也不会写回）。
    const target = findSheet(id);
    if (!target) { hideModal(); return toast("歌单已被删除", "error"); }
    target.title = v.slice(0, 30);
    persistSheets(); renderSheetTree(); hideModal();
    // 只有当前正打开这张歌单时才重绘详情页；从侧栏右键改名不该跳走用户当前页面。
    if (currentView === "sheet" && navSheetId === id) renderSheetView(id);
    toast("已重命名");
  };
}
function deleteSheetById(id) {
  reloadSheetsFromStorage();
  const sheet = findSheet(id);
  if (!sheet) return;
  showModal({ title: "删除歌单", message: `确定删除「${sheet.title}」？歌曲本身不会从其他歌单移除。`, priority: true,
    buttons: [{ label: "取消" }, { label: "删除", primary: true, onClick: () => {
      localSheets = localSheets.filter((s) => s.id !== id);
      persistSheets();
      if (navSheetId === id) navSheetId = null;
      renderSheetTree();
      if (currentView === "sheet") switchView("favorites");
      toast("歌单已删除");
    } }] });
}
function unstarSheetByKey(key) {
  const [platform, ...rest] = key.split("::");
  const id = rest.join("::");
  if (!platform || !id) return;
  unstarSheet(platform, id);
  if (navSheetId === key) { navSheetId = null; switchView("favorites"); }
}

// 歌单详情（本地）
function renderSheetView(id) {
  const sheet = findSheet(id);
  if (!sheet) { empty("📁", "歌单不存在", "可能已经被删除了"); return; }
  navSheetId = id;
  currentView = "sheet";
  syncTreeNav("sheet");
  saveNav({ view: "sheet", sub: { type: "sheet", id } });
  // hash 要跟着走：本地歌单是详情页，不改 hash 的话刷新时 hash 仍是上一个视图
  // （例如 #favorites）—— init() 里「hash 深链优先」会让 hash 赢，
  // 用户被甩回收藏列表，刚才打开的本地歌单就丢了。
  if (location.hash.slice(1) !== "sheet") {
    history.replaceState(null, "", "#sheet");
  }
  $("viewTitle").textContent = sheet.title;
  setCurrentList(sheet.songs);
  $("content").innerHTML = `
    <div class="sheet-toolbar">
      <button class="text-btn" id="sheetPlayAll">▶ 播放全部</button>
      <button class="text-btn" id="sheetRename">✎ 重命名</button>
      <button class="text-btn" id="sheetDelete">🗑 删除歌单</button>
    </div>
    <div class="sheet-desc">共 ${sheet.songs.length} 首 · 本地歌单，数据只存在这台设备上</div>
    <div class="song-list">${sheet.songs.map((s, i) => songRow(s, i)).join("")}</div>`;
  bindSongRows();
  renderSheetTree();
  $("sheetPlayAll").onclick = () => { if (sheet.songs.length) playIndex(0); else toast("歌单是空的"); };
  $("sheetRename").onclick = () => renameSheetById(id);
  $("sheetDelete").onclick = () => deleteSheetById(id);
}

// 收藏歌单详情：用保存的 sheet 对象重新走在线加载
async function openStarredSheet(key) {
  const s = starredSheets.find((x) => `${x.platform}::${x.id}` === key);
  if (!s) return empty("✦", "歌单不存在", "可能已取消收藏");
  navSheetId = key;
  currentView = "starredSheet";
  syncTreeNav("starredSheet");
  $("viewTitle").textContent = s.title;
  renderSheetTree();
  saveNav({ view: "starredSheet", sub: { type: "starredSheet", key } });
  // hash 要跟着走：收藏歌单是详情页，不改 hash 的话刷新时 hash 仍是上一个视图
  // （例如 #favorites）—— init() 里「hash 深链优先」会让 hash 赢，
  // 用户被甩回收藏列表，刚才那张收藏歌单就丢了。
  // 用 replaceState：它是详情页，不该在浏览器历史里多一条。
  if (location.hash.slice(1) !== "starredSheet") {
    history.replaceState(null, "", "#starredSheet");
  }
  await loadSheetSongs(s);
}

// 添加到歌单选择器
let pickerSongs = [];
function openAddToSheet(song) {
  pickerSongs = (Array.isArray(song) ? song : [song]).filter((s) => s && s.title);
  if (!pickerSongs.length) return toast("没有可添加的歌曲", "error");
  if (pickerSongs.some((s) => s._local)) return toast("本地音乐请用「本地音乐」页管理，不能加入在线歌单", "error");
  $("pickerSub").textContent = `${pickerSongs.length} 首 · ${pickerSongs[0].title}${pickerSongs.length > 1 ? " 等" : ""}`;
  $("pickerNewName").value = "";
  renderPickerList();
  $("sheetPicker").style.display = "flex";
  $("pickerNewName").focus();
}
function closePicker() { $("sheetPicker").style.display = "none"; pickerSongs = []; }
function renderPickerList() {
  const box = $("pickerList");
  box.innerHTML = localSheets.length
    ? localSheets.map((s) => `<button class="picker-item" data-sheet="${esc(s.id)}"><span>${esc(s.title)}</span><span class="p-count">${s.songs.length} 首</span></button>`).join("")
    : `<div class="tree-empty">还没有本地歌单 · 在下方输入名称新建</div>`;
}
function createAndAdd() {
  const name = $("pickerNewName").value.trim();
  if (!name) return toast("请输入歌单名称", "error");
  const sheet = newSheet(name);
  const count = pickerSongs.length;
  addSongsToSheet(sheet.id, pickerSongs);
  closePicker();
  toast(count ? `已创建「${sheet.title}」并添加 ${count} 首` : `已创建「${sheet.title}」`);
}

/**
 * 新建本地歌单（独立入口）。
 * 之前唯一的创建入口藏在右键菜单「添加到歌单 → 新建歌单…」与侧栏「＋」里，
 * 但收藏页没有入口 —— 用户一个歌单都没有时根本找不到地方建歌单。
 * 这里复用侧栏同一个 picker 弹窗，保证只有一套创建流程。
 */
function promptNewSheet() {
  pickerSongs = [];
  $("pickerSub").textContent = "创建一个本地歌单";
  $("pickerNewName").value = "";
  renderPickerList();
  $("sheetPicker").style.display = "flex";
  $("pickerNewName").focus();
}

// ── 歌曲详情弹窗（对齐桌面端 MusicDetail）───────────────────
let detailSong = null;
function showSongDetail(song) {
  if (!song) return;
  detailSong = song;
  const art = song.artwork ? escUrl(proxy(song.artwork)) : "";
  if (art) $("detailArt").src = art; else $("detailArt").removeAttribute("src");
  $("detailTitle").textContent = song.title || "未命名";
  $("detailSub").textContent = `${song.artist || "未知歌手"}${song.album ? " · " + song.album : ""}`;
  const meta = [song.platform, song.duration ? fmtTime(song.duration) : null,
    song.id ? `ID: ${String(song.id).slice(0, 24)}` : null].filter(Boolean);
  $("detailMeta").innerHTML = meta.map((x) => `<span>${esc(String(x))}</span>`).join("");
  const fav = favorites.some((f) => favKey(f) === favKey(song));
  $("detailFav").textContent = fav ? "♥ 已收藏" : "♡ 收藏";
  $("detailDownload").style.display = song._local ? "none" : "";
  openDialog($("detailBackdrop"), $("detailClose"));
}
function closeSongDetail() { closeDialog($("detailBackdrop")); detailSong = null; }

// ── 表格视图与列排序（对齐桌面端 MusicList 的 6 列可排序表头）────────
const SORT_LABELS = { title: "标题", artist: "歌手", album: "专辑", duration: "时长", platform: "音源" };
const SORT_COLUMNS = Object.keys(SORT_LABELS);

function updateListViewBtn() {
  const btn = $("listViewBtn");
  if (!btn) return;
  const full = btn.querySelector(".btn-full");
  const mini = btn.querySelector(".btn-mini");
  if (full) full.textContent = listViewMode === "table" ? "表格" : "卡片";
  if (mini) mini.textContent = listViewMode === "table" ? "▦" : "▤";
  btn.title = listViewMode === "table" ? "当前表格视图（点表头排序），点击切回卡片" : "当前卡片视图，点击切换为表格";
}

/** 把隐藏列状态同步到所有已渲染的表头与列表（CSS 负责实际收列，DOM 保持完整以免排序索引错位） */
function applyHiddenCols() {
  document.querySelectorAll(".song-table-head, .song-list").forEach((el) => {
    el.classList.toggle("hide-duration", hiddenCols.includes("duration"));
    el.classList.toggle("hide-platform", hiddenCols.includes("platform"));
  });
}

function injectTableHead(list) {
  // content.innerHTML 重渲染会销毁旧表头，所以要检查 isConnected 而不能只看引用
  if (list._tableHead && list._tableHead.isConnected && list._tableHead.nextElementSibling === list) {
    applyHiddenCols();
    return;
  }
  const head = document.createElement("div");
  head.className = "song-table-head";
  head.setAttribute("role", "row");
  head.setAttribute("data-table-head", "");
  head.innerHTML = `<span>#</span><span></span>` + SORT_COLUMNS.map(
    (c) => `<button class="th" type="button" role="columnheader" data-sort="${c}" aria-label="按${SORT_LABELS[c]}排序">${SORT_LABELS[c]} <i>⇅</i></button>`,
  ).join("") + `<span class="th-actions">收藏</span><span></span>`;
  head.onclick = (e) => {
    const th = e.target.closest && e.target.closest(".th[data-sort]");
    if (th) sortSongRows(list, th.dataset.sort);
  };
  list.parentNode.insertBefore(head, list);
  list._tableHead = head;
  applyHiddenCols();
  // 表头在重新渲染后是新建的，恢复上一次的排序方向显示
  const st = list._sortState;
  if (st && st.dir) {
    head.querySelectorAll(".th").forEach((th) => {
      const s = th.dataset.sort === st.col ? st.dir : 0;
      th.dataset.state = s === 1 ? "asc" : s === -1 ? "desc" : "none";
      const icon = th.querySelector("i");
      if (icon) icon.textContent = s === 1 ? "↑" : s === -1 ? "↓" : "⇅";
    });
  }
}

/**
 * 排序后重算全局 data-i，让点击/收藏仍命中正确的歌曲；同步播放顺序与当前索引。
 *
 * 多分组场景（搜索结果按音源分组、最新歌曲按音源分组）有多个 .song-list，
 * 每个 list 的行 data-i 是 window.__songs 的**连续切片**。
 * 只排其中一个 list 时，别的 list 的 DOM 顺序没变 —— 若像旧实现那样
 * 跨 list 累加重排 data-i，没被排序的分组就会指向别的歌
 * （表现为「点第一个分组的歌，播的是另一首」）。
 *
 * 正确做法：先把被排序 list 的新顺序映射回 window.__songs 的对应切片，
 * 再按「各 list 当前 DOM 顺序」统一重新编号 —— data-i 与 window.__songs 始终一致。
 */
function renumberAfterSort(sortedList) {
  const lists = [...document.querySelectorAll(".song-list")];
  // 先收集每个 list 当前的歌曲顺序（_song 是行上挂的权威引用）
  const perList = lists.map((list) =>
    [...list.querySelectorAll(".song-row")]
      .filter((row) => !row.classList.contains("download-row"))
      .map((row) => row._song),
  );
  const total = perList.reduce((n, x) => n + x.length, 0);
  const songs = [];
  for (const group of perList) for (const s of group) songs.push(s);
  // 条数与当前播放列表一致才回写：下载页等场景不该污染播放队列
  const canRewrite = songs.length > 0 && songs.length === (window.__songs || []).length;
  if (canRewrite) {
    // 表格排序就地重排了 playlist：所有索引派生状态按歌曲身份迁到新位置，
    // 否则「上一首」会跳到别的歌、批量操作会作用于没被选中的行。
    remapQueueIndexes(playlist, songs);
    window.__songs = songs;
    playlist = songs;
    const ni = songs.findIndex((s) => s && currentSong && favKey(s) === favKey(currentSong));
    if (ni >= 0) currentIndex = ni;
    if ($("queuePanel") && $("queuePanel").classList.contains("open")) renderQueue();
  }
  // 按各 list 当前 DOM 顺序重新编号
  let idx = 0;
  lists.forEach((list, li) => {
    list.querySelectorAll(".song-row").forEach((row) => {
      if (row.classList.contains("download-row")) return; // 下载记录不是可播放歌曲
      row.dataset.i = String(idx);
      if (row._song === undefined) row._song = (window.__songs || [])[idx];
      const fav = row.querySelector(".row-fav");
      if (fav) fav.dataset.fav = String(idx);
      const num = row.querySelector(".song-index");
      if (num) num.textContent = String(idx + 1).padStart(2, "0");
      idx++;
    });
  });
}

function sortSongRows(list, column) {
  const rows = [...list.querySelectorAll(".song-row")].filter((r) => !r.classList.contains("download-row"));
  if (rows.length < 2) return;
  rows.forEach((r) => {
    if (r._song === undefined) {
      r._song = (window.__songs || [])[+r.dataset.i];
      r._origIndex = +r.dataset.i;
    }
  });
  const st = list._sortState || (list._sortState = { col: "", dir: 0 });
  // 三态循环：升序 → 降序 → 原序 → 升序（原序后再点必须能重新升序，否则永久卡在原序）
  // 与桌面端 getToggleSortingHandler 一致。
  if (st.col === column) st.dir = st.dir === 1 ? -1 : st.dir === -1 ? 0 : 1;
  else { st.col = column; st.dir = 1; }
  if (st.dir === 0) {
    // 恢复原序：按首次渲染的位置排。
    // 用 Number.isFinite 显式判 NaN —— `|| 0` 会把 NaN 静默变成 0，
    // 让所有 _origIndex 异常的行都挤到最前面，且没有任何报错线索。
    const orig = (r) => (Number.isFinite(r._origIndex) ? r._origIndex : 0);
    rows.sort((a, b) => orig(a) - orig(b));
  } else {
    const numeric = column === "duration";
    rows.sort((a, b) => {
      const va = a._song ? a._song[column] : a.dataset[column];
      const vb = b._song ? b._song[column] : b.dataset[column];
      const c = numeric
        ? (Number(va) || 0) - (Number(vb) || 0)
        : String(va || "").localeCompare(String(vb || ""), "zh-CN", { numeric: true });
      return c * st.dir;
    });
  }
  rows.forEach((r) => list.appendChild(r)); // DOM 重排，保留行上挂的歌曲引用与监听器
  // 表头是 list 的前兄弟节点（injectTableHead 用 insertBefore 插在 list 外），
  // 不在 list.querySelectorAll(".th") 范围内 —— 必须从 _tableHead 取，否则排序生效但箭头/高亮永不更新。
  const ths = list._tableHead ? list._tableHead.querySelectorAll(".th") : [];
  ths.forEach((th) => {
    const s = th.dataset.sort === st.col ? st.dir : 0;
    th.dataset.state = s === 1 ? "asc" : s === -1 ? "desc" : "none";
    const icon = th.querySelector("i");
    if (icon) icon.textContent = s === 1 ? "↑" : s === -1 ? "↓" : "⇅";
  });
  renumberAfterSort(list);
  announce(`已按${SORT_LABELS[column]}${st.dir === 1 ? "升序" : st.dir === -1 ? "降序" : "恢复原顺序"}`);
}

function applyListView() {
  document.querySelectorAll(".song-list").forEach((list) => {
    list.classList.toggle("table-mode", listViewMode === "table");
    if (listViewMode === "table") injectTableHead(list);
    else if (list._tableHead) {
      if (list._tableHead.isConnected) list._tableHead.remove();
      list._tableHead = null;
      list._sortState = null;
    }
    // 每次渲染后重挂引用：innerHTML 换掉的行是新节点，没有 _song 会导致排序读到 undefined
    list.querySelectorAll(".song-row").forEach((row) => {
      if (row._song === undefined) {
        row._song = (window.__songs || [])[+row.dataset.i];
        row._origIndex = +row.dataset.i;
      }
    });
  });
}

function toggleListView() {
  listViewMode = listViewMode === "table" ? "card" : "table";
  saveJSON("mf_list_view", listViewMode);
  // 表格列是否渲染随视图模式变化（卡片视图不渲染表格专用列以省节点），
  // 所以切换必须重建列表，否则切到表格后列不会出现。
  rerenderCurrentList();
  updateListViewBtn();
  toast(listViewMode === "table" ? "已切换为表格视图，点击表头可排序" : "已切换为卡片视图");
}
/** 按当前视图重新渲染列表（切换列表视图模式后行结构会变，必须重建） */
function rerenderCurrentList() {
  if (currentView === "search") {
    if (searchMoreState) renderSearchResult(searchMoreState);
    return;
  }
  if (currentView === "favorites") { renderFavorites(); return; }
  if (currentView === "recent") { renderRecent(); return; }
  if (currentView === "sheet" && navSheetId) { renderSheetView(navSheetId); return; }
  if (currentView === "local") { renderLocalMusic(); return; }
  if (currentView === "download") { renderDownloads(); return; }
  // 详情页同样是歌曲列表：切视图必须重建，否则表格专用列不出现、表头也不注入。
  // 之前漏了这三个分支，用户在专辑页点「表格」看起来像按钮坏了。
  if (currentView === "album" && albumPaging) {
    renderAlbumDetail(albumPaging.item, albumPaging.songs, albumPaging);
    return;
  }
  if (currentView === "artist") {
    // 歌手页可能是专辑网格（媒体卡片不是歌曲行），只有歌曲 Tab 才需要重建
    if (window.__mediaType !== "album") applyListView();
    return;
  }
  if (currentView === "toplists" && toplistPaging) {
    renderToplistDetail(toplistPaging.list, toplistPaging.platform, toplistPaging.songs, toplistPaging);
    return;
  }
  applyListView();
}
const listViewBtn = $("listViewBtn");
if (listViewBtn) listViewBtn.onclick = toggleListView;
updateListViewBtn();

/**
 * 按当前设置播放某一行：
 *  - normal：追加到队列并播放它（不清空用户已排好的后面几首）
 *  - replace：用整个列表替换队列再播放（桌面端 replace 语义）
 */
function playSongFromRow(i) {
  const song = (window.__songs || [])[i];
  if (!song) return;
  if (clickMusicList === "normal") {
    addToQueue(song, true);
    // rowIndex 是 DOM 行位置，i 是队列末尾位置；两者必须分开传给 playIndex
    playIndex(playlist.length - 1, { song, rowIndex: i });
  } else {
    // 「替换整个队列」是默认点击模式。直接赋值 playlist 会留下上一批歌的
    // 随机历史与多选（都按索引存）→ 切歌后「上一首」跳到无关的歌、
    // 队列批量操作作用于没点过的行。走 setCurrentList 让它在列表真的变化时
    // 统一清理；行多选不走 bindSongRows 重绘，这里要显式清。
    // 行多选的清理由 setCurrentList 负责（只在列表真的换了时清）：
    // 这里无条件清会让「点第一行再 Ctrl 点第二行」永远只能选中一行。
    setCurrentList(window.__songs || []);
    playIndex(i);
  }
}

/**
 * 绑定歌曲行的事件。
 *
 * 用**事件委托**而不是逐行绑定：搜索结果可达 120 行，
 * 逐行绑 onclick + onkeydown 就是 240 个事件处理器，每次搜索都要重建一遍。
 * 委托到容器上只有 2 个监听器，与行数无关。
 */
function bindSongRows() {
  const root = document.getElementById("content");
  if (!root) return;
  // 每次渲染后都要重挂表头与歌曲引用：innerHTML 换掉的节点是全新的，
  // 旧表头/旧 _song 引用会随节点一起消失。这段必须在守卫之前。
  applyListView();
  // 封面加载失败兜底：渲染后统一绑定（不用内联 onerror，避免每行一个内联监听器）
  bindArtFallback(root);
  // 内容被整体替换时，旧索引指向的是另一批歌曲，必须清空选中态，
  // 否则切到搜索结果后右键会把上一页的歌当成这一页的批量操作对象。
  // 但**同一批歌的重渲染不能清**：点一行播放也会走重绘，
  // 一清用户就没法「普通点一下 + Ctrl 再点」累计多选（每次只剩最后一行）。
  // 用「歌单签名」判断内容是否真的换了。
  {
    const songs = window.__songs || [];
    const sig = songs.length + "|" + songs.map((x) => favKey(x)).join("\u0001");
    if (root._songsSig !== sig) {
      root._songsSig = sig;
      clearRowSelection();
    }
  }
  // 防重复绑定：innerHTML 换掉了子节点，但容器上的监听器还在，
  // 每次搜索都绑一次会让同一个点击被处理 N 次。
  if (root._songRowsBound) return;
  root._songRowsBound = true;

  root.addEventListener("click", (e) => {
    // 下载按钮优先：它嵌在行内，点它不该触发播放
    const dlBtn = e.target.closest && e.target.closest(".row-download-btn");
    if (dlBtn) {
      e.stopPropagation();
      e.preventDefault();
      const song = (window.__songs || [])[+dlBtn.dataset.dl];
      if (!song) return;
      downloadSong(song);
      return;
    }
    // 收藏按钮优先：它嵌在行内，点它不该触发播放
    const favBtn = e.target.closest && e.target.closest(".row-fav");
    if (favBtn) {
      e.stopPropagation();
      const song = (window.__songs || [])[+favBtn.dataset.fav];
      if (!song) return;
      // 统一交给 toggleFavorite → updateFavBtn 同步所有位置：
      // 之前只更新被点的行，从播放器收藏键切换时列表行的 ♡/♥ 和 aria-pressed 不会跟着变。
      toggleFavorite(song);
      return;
    }
    const row = e.target.closest && e.target.closest(".song-row");
    // 下载记录行复用 .song-row 的视觉，但不是可播放歌曲，必须排除
    if (!row || row.classList.contains("download-row")) return;
    const i = Number(row.dataset.i);
    // 修饰键点击只改变选中态，不播放 —— 与桌面端 MusicList 的 Ctrl/Shift 语义一致。
    // 普通点击保持 Web 原有的单击播放习惯（触屏没有双击概念）。
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      e.preventDefault();
      updateRowSelection(i, e);
      return;
    }
    // 普通点击：选中该行并建立 Shift 连选锚点（对齐桌面端 MusicList 的 onClick
    // —— lastActiveIndexRef.current = rowIndex）。之前这里直接清空选择，
    // 锚点永远是 -1，用户 Ctrl 点选几行后按 Shift 连选，范围只有最后一行。
    selectedRows = new Set([i]);
    lastSelectedRow = i;
    applyRowSelection();
    if (playTriggerMode === "double") {
      // 双击模式：单击只选中，双击才播放（对齐桌面端）
      return;
    }
    playSongFromRow(i);
  });

  // 双击播放：对齐桌面端 MusicList 的 onDoubleClick
  root.addEventListener("dblclick", (e) => {
    // 收藏键双击不触发播放（对齐桌面端 MusicFavorite 的 onDoubleClick stopPropagation）
    if (e.target.closest && e.target.closest(".row-fav")) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (playTriggerMode !== "double") return;
    const row = e.target.closest && e.target.closest(".song-row");
    if (!row || row.classList.contains("download-row")) return;
    e.preventDefault();
    e.stopPropagation();
    playSongFromRow(Number(row.dataset.i));
  });

  // Enter/空格激活。必须 stopPropagation：否则全局快捷键的空格会同时
  // 触发播放/暂停，刚选的歌立刻被暂停（方向键同理会顺手切下一首）。
  root.addEventListener("keydown", (e) => {
    const row = e.target.closest && e.target.closest(".song-row");
    // 下载记录行复用 .song-row 的视觉，但不是可播放歌曲，必须排除
    if (!row || row.classList.contains("download-row")) return;
    // 键盘用户也能打开右键菜单（Shift+F10 / Menu 键），与桌面端一致
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      e.stopPropagation();
      const rect = row.getBoundingClientRect();
      const i = Number(row.dataset.i);
      const picked = selectedSongs();
      if (picked.length > 1) showBatchContextMenu(rect.left + 40, rect.top + 24, picked);
      else showContextMenu(rect.left + 40, rect.top + 24, (window.__songs || [])[i]);
      return;
    }
    if (e.key !== "Enter" && e.code !== "Space") return;
    e.preventDefault();
    e.stopPropagation();
    row.click();
  });

  // 右键菜单：委托到内容容器，与 click 一样不随渲染次数叠加
  root.addEventListener("contextmenu", (e) => {
    const row = e.target.closest && e.target.closest(".song-row");
    // 下载记录行复用 .song-row 的视觉，但不是可播放歌曲，必须排除
    if (!row || row.classList.contains("download-row")) return;
    e.preventDefault();
    const i = Number(row.dataset.i);
    const song = (window.__songs || [])[i];
    const picked = selectedSongs();
    // 多选状态下右键菜单作用于整批；桌面端在 activeItems.size > 1 时也是这个语义。
    if (picked.length > 1) { showBatchContextMenu(e.clientX, e.clientY, picked); return; }
    const extra = [];
    if (currentView === "sheet" && navSheetId) extra.push({
      action: "custom:removeFromSheet", icon: "✕", label: "从此歌单移除",
      onClick: (s) => {
        removeFromSheet(navSheetId, favKey(s));
        renderSheetView(navSheetId);
        toast("已从歌单移除");
      },
    });
    if (currentView === "local" && song && song._local) extra.push({
      action: "custom:deleteLocal", icon: "🗑", label: "删除本地文件",
      onClick: (s) => showModal({ title: "删除本地文件", message: `确定删除「${s.title}」？此操作不可恢复。`, priority: true,
        buttons: [{ label: "取消" }, { label: "删除", primary: true, onClick: () => deleteLocalTrack(s.id) }] }),
    });
    showContextMenu(e.clientX, e.clientY, song, extra);
  });
}

/**
 * Ctrl/⌘+A 全选当前列表（对齐桌面端 hotkeys("Ctrl+A", "music-list")）。
 * 输入框里的 Ctrl+A 必须保留为「选中文本」，不能抢走；焦点在列表或内容区才生效。
 */
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || (e.key || "").toLowerCase() !== "a") return;
  const active = document.activeElement;
  if (active && (active.matches && (active.matches("input, textarea, select") || active.isContentEditable))) return;
  // 队列面板打开时，Ctrl+A 作用于队列（桌面端在 PlayList 内单独绑定了 Ctrl+A）
  const qp = $("queuePanel");
  if (qp && qp.classList.contains("open")) {
    if (!playlist.length) return;
    e.preventDefault();
    queueSelection = new Set(playlist.map((_, i) => i));
    lastQueueSelected = playlist.length - 1;
    applyQueueSelection();
    announce(`已选中队列中 ${playlist.length} 首`);
    return;
  }
  const inList = active && active.closest && active.closest("#content .song-row");
  const hasVisibleRows = document.querySelector("#content .song-row:not(.download-row)");
  if (!inList && !hasVisibleRows) return;
  e.preventDefault();
  const n = (window.__songs || []).length;
  if (!n) return;
  selectedRows = new Set(Array.from({ length: n }, (_, i) => i));
  lastSelectedRow = n - 1;
  applyRowSelection();
  announce(`已选中 ${n} 首歌曲`);
});

/**
 * 搜索结果分组折叠。
 * 折叠状态按音源名持久化 —— 用户搜同一个词时，之前收起的音源仍然收起，
 * 不用每次重新展开。
 */
function bindGroupToggles() {
  const collapsed = new Set(loadArrJSON("mf_collapsed_groups"));
  document.querySelectorAll(".source-group[data-group]").forEach((group) => {
    const btn = group.querySelector(".group-toggle");
    const body = group.querySelector(".song-list");
    const head = group.querySelector(".song-table-head");
    if (!btn || !body) return;
    btn.onclick = () => {
      const nowCollapsed = !collapsed.has(group.dataset.group);
      if (nowCollapsed) collapsed.add(group.dataset.group);
      else collapsed.delete(group.dataset.group);
      saveJSON("mf_collapsed_groups", [...collapsed]);
      group.classList.toggle("collapsed", nowCollapsed);
      btn.setAttribute("aria-expanded", String(!nowCollapsed));
      const caret = btn.querySelector(".group-caret");
      if (caret) caret.textContent = nowCollapsed ? "▸" : "▾";
      if (nowCollapsed) body.setAttribute("hidden", "");
      else body.removeAttribute("hidden");
      // 表格视图的表头是列表的兄弟节点，折叠时必须一起隐藏，否则留一条空表头
      if (head) {
        if (nowCollapsed) head.setAttribute("hidden", "");
        else head.removeAttribute("hidden");
      }
      announce(`${group.dataset.group} 已${nowCollapsed ? "收起" : "展开"}`);
    };
  });
}

function toggleFavorite(song) {
  // 本地音乐的 Blob 只存在 IndexedDB，收藏键刷新后就失效了 —— 直接拒绝，
  // 免得用户收藏了一堆「刷新后点不开」的幽灵歌曲。
  if (song && song._local) return toast("本地音乐请用「本地音乐」页管理，不支持加入在线收藏");
  const key = favKey(song);
  // 写前重新读一次 localStorage：
  // 另一个标签页可能刚收藏了别的歌，内存里的 favorites 是旧的。
  // 直接用旧值写回去会把对方的收藏抹掉（read-modify-write 竞态）。
  favorites = loadArrJSON("mf_favorites") || [];
  const wasFaved = favorites.some((f) => favKey(f) === key);
  if (wasFaved) favorites = favorites.filter((f) => favKey(f) !== key);
  // 字段要和 recentPlays 存的那份一样齐：漏掉 album 会让无 id 的歌
  // 算出的 favKey 与原始歌不一致（兜底 key 里有 album）→
  // 再点一次「取消收藏」变成「再收藏一次」，收藏列表出现重复项。
  // 插件私有字段也一起存：收藏列表里的歌点开只有标准字段，
  // B 站缺 bvid / IA 缺 fileDir 时地址解析不出来（用户看到「收藏的歌点开没声音」）。
  else favorites.push({ platform: song.platform, id: song.id, title: song.title, artist: song.artist,
    album: song.album || "", artwork: song.artwork || "", duration: song.duration || 0,
    ...songExtras(song) });
  // 写失败（隐私模式/配额仍满）必须回滚内存状态并告知用户：
  // 否则界面显示 ♥、toast 说「已收藏」，刷新后却什么都没有。
  if (!saveJSON("mf_favorites", favorites)) {
    favorites = loadArrJSON("mf_favorites") || [];
    toast("收藏失败：浏览器存储空间不足或被禁用", "error");
    updateFavBtn();
    if (currentView === "favorites") renderFavorites();
    return;
  }
  toast(wasFaved ? "已取消收藏" : "已收藏");
  updateFavBtn();
  // 收藏页开着时必须同步刷新列表：否则取消收藏后那一行还留在页面上，
  // 界面与数据已经不一致（用户以为取消了，其实只是没刷新）。
  if (currentView === "favorites") renderFavorites();
}

// ── 主题 ────────────────────────────────────────────────
/** 主题：auto（跟随系统）/ light / dark */
const THEME_KEY = "mf_theme";
let themeMode = loadJSON(THEME_KEY, "auto");
// 强调色：对齐桌面端 theme-view。CSS 变量在 style.css 里按 data-accent 覆盖。
const ACCENTS = [
  { id: "orange", name: "暖橙", color: "#f5632a" },
  { id: "blue", name: "靛蓝", color: "#4f6ef7" },
  { id: "green", name: "青绿", color: "#0f9d76" },
  { id: "rose", name: "玫红", color: "#d9468f" },
  { id: "purple", name: "紫罗兰", color: "#7c5cff" },
];
let accent = loadJSON("mf_accent", "orange");
if (!ACCENTS.some((a) => a.id === accent)) accent = "orange";
function applyAccent(id) {
  accent = ACCENTS.some((a) => a.id === id) ? id : "orange";
  document.documentElement.setAttribute("data-accent", accent);
  saveJSON("mf_accent", accent);
  document.querySelectorAll(".accent-card").forEach((c) => c.classList.toggle("active", c.dataset.accent === accent));
}
applyAccent(accent);
function applyTheme(mode) {
  const next = mode === "light" || mode === "dark" ? mode : "auto";
  const changed = next !== themeMode;
  themeMode = next;
  const root = document.documentElement;
  if (themeMode === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", themeMode);
  // 浏览器地址栏/工具栏颜色也跟着变：深色主题下顶栏是深色的，
  // 不同步的话手机上会看到一条突兀的白色系统栏。
  // 两个 meta 都带上 media，把它们的 content 都设成同一个颜色即可：
  // 哪个 media 生效就用哪个，值相同所以结果一致。
  const color = themeMode === "dark" ? "#1e1e24"
    : themeMode === "light" ? "#fafafa"
    : (window.matchMedia("(prefers-color-scheme: dark)").matches ? "#1e1e24" : "#fafafa");
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = color; });
  if (changed) saveJSON(THEME_KEY, themeMode);
  // 设置页开着时同步分段控件的选中态
  document.querySelectorAll(".theme-seg button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.theme === themeMode));
  });
}
applyTheme(themeMode);
// 跟随系统时，系统主题变化要实时跟随
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (themeMode === "auto") applyTheme("auto");
});

/**
 * 跨标签页状态同步。
 *
 * storage 事件在**其他标签页**写入 localStorage 时触发（当前页写入不触发）。
 * 没有它时的两个问题：
 *  1. A 标签页收藏了一首歌，B 标签页的 ♡ 仍是空的 —— 界面与数据不一致；
 *  2. 更糟的是写冲突：A 收藏后 B 用自己内存里的旧数据写回，把 A 的收藏抹掉。
 *     （写前重新读 localStorage 能防丢数据，但界面仍然不同步。）
 *
 * 这里只同步「用户可见的状态」；API 缓存不需要同步（各标签页独立缓存反而更快）。
 */
window.addEventListener("storage", (e) => {
  if (!e.key) return;
  switch (e.key) {
    case "mf_favorites":
      favorites = loadArrJSON("mf_favorites") || [];
      updateFavBtn();
      if (currentView === "favorites") renderFavorites();
      break;
    case "mf_recent_plays":
      recentPlays = loadArrJSON("mf_recent_plays") || [];
      if (currentView === "recent") renderRecent();
      break;
    // 关联歌词同样是整对象回写：不重读会让本页拿着旧快照覆盖另一个标签页的写入。
    // 正在播的歌映射变了要立刻重取歌词，否则播的还是旧来源那版。
    case "mf_linked_lyrics":
      reloadLinkedLyrics();
      if (currentSong && !currentSong._local) loadLyric(currentSong, playToken);
      break;
    // 歌单/收藏歌单是整数组写回的：不重新读取就写入，会抹掉另一个标签页刚加的歌。
    case "mf_sheets":
      localSheets = loadArrJSON("mf_sheets");
      renderSheetTree();
      if (currentView === "sheet") {
        if (!navSheetId || !findSheet(navSheetId)) switchView("favorites");
        else renderSheetView(navSheetId);
      }
      break;
    case "mf_starred_sheets":
      starredSheets = loadArrJSON("mf_starred_sheets");
      renderSheetTree();
      if (currentView === "favorites") renderFavorites();
      else if (currentView === "starredSheet" && navSheetId &&
        !starredSheets.some((s) => `${s.platform}::${s.id}` === navSheetId)) switchView("favorites");
      break;
    // 下载记录在别的标签页变了：行内标记和下载页都要跟着变，
    // 否则这边还显示「可下载」，实际已经在另一边完成了。
    case "mf_downloads":
      downloads = loadArrJSON("mf_downloads");
      invalidateDownloadedKeys();
      downloadStateCache = null;
      refreshDownloadMarks();
      if (currentView === "download") renderDownloads();
      break;
    case "mf_accent": {
      // applyAccent 会写回存储：不判变化就调用，两个标签页会无限互推 storage 事件。
      const next = loadJSON("mf_accent", "orange");
      if (next !== accent) applyAccent(next);
      break;
    }
    case "mf_theme":
      themeMode = loadJSON("mf_theme", "auto");
      applyTheme(themeMode);
      if (currentView === "settings") renderSettings();
      break;
    case "mf_history":
      searchHistory = loadArrJSON("mf_history") || [];
      renderSearchHistory();
      break;
    case "mf_source_choice":
    case "mf_auto_sources":
      // 音源选择在另一个标签页变了：重新按最新配置算一遍
      {
        const choice = loadJSON("mf_source_choice", null);
        autoSourceMode = loadJSON("mf_auto_sources", true);
        if (autoSourceMode) {
          const searchable = plugins.filter((p) => p.methods.includes("search"));
          enabledSources = autoPickSources(searchable);
        } else {
          enabledSources = new Set(Array.isArray(choice) ? choice.filter((x) => typeof x === "string") : []);
        }
        renderSources();
      }
      break;
    default:
      break;
  }
});

// ── 未捕获错误兜底 ───────────────────────────────────────
// 之前某个 async 函数漏了 catch，用户只会看到"点了没反应"，控制台之外没有任何线索。
// 这里给出本地提示 + 控制台诊断信息；不上传任何错误内容（隐私边界：用户数据不出本机）。
let lastErrorToastAt = 0;
function reportUnexpected(kind, err) {
  // AbortError 是"我让你停的"（切歌/取消请求），不是失败 —— 不能弹假告警
  if (err && (err.name === "AbortError" || /AbortError/.test(String(err)))) return;
  console.error("[" + kind + "]", err);
  // 多源并发失败时会同时 reject 几十次：防抖，只弹一次，避免刷屏
  const now = Date.now();
  if (now - lastErrorToastAt < 1500) return;
  lastErrorToastAt = now;
  try { toast("操作失败，请重试或刷新页面", "error"); } catch { /* 兜底自身不能再抛错 */ }
}
window.addEventListener("error", (e) => reportUnexpected("未捕获错误", e.error || e.message));
window.addEventListener("unhandledrejection", (e) => reportUnexpected("未处理的 Promise 错误", e.reason));

// ── 设置页 ──────────────────────────────────────────────
// ── 主题外观页（对齐桌面端 theme-view）─────────────────────
function renderTheme() {
  currentView = "theme";
  $("viewTitle").textContent = "主题外观";
  saveNav({ view: "theme" });
  $("content").innerHTML = `
    <div class="settings-group">
      <div class="settings-group-title">明暗模式</div>
      <div class="settings-card"><div class="settings-row">
        <div class="settings-info"><div class="settings-label">外观</div><div class="settings-desc">跟随系统，或固定浅色 / 深色</div></div>
        <div class="theme-seg" id="themeSeg2" role="group" aria-label="明暗模式">
          <button data-theme="auto" aria-pressed="${themeMode === "auto"}">跟随系统</button>
          <button data-theme="light" aria-pressed="${themeMode === "light"}">浅色</button>
          <button data-theme="dark" aria-pressed="${themeMode === "dark"}">深色</button>
        </div>
      </div></div>
    </div>
    <div class="settings-group">
      <div class="settings-group-title">强调色</div>
      <div class="accent-grid">${ACCENTS.map((a) => `<div class="accent-card${a.id === accent ? " active" : ""}" data-accent="${a.id}" style="--accent-color:${a.color}" tabindex="0" role="button" aria-label="使用${a.name}强调色"><div class="accent-swatch"></div><div class="accent-name">${a.name}</div></div>`).join("")}</div>
      <div class="theme-preview"><div class="theme-preview-bar"></div><div class="theme-preview-line"></div><div class="theme-preview-line short"></div></div>
    </div>`;
  $("themeSeg2").querySelectorAll("button").forEach((b) => {
    b.onclick = () => { applyTheme(b.dataset.theme); renderTheme(); };
  });
  $("content").querySelectorAll(".accent-card").forEach((c) => {
    c.onclick = () => { applyAccent(c.dataset.accent); toast("强调色已切换"); };
    c.onkeydown = (e) => {
      if (e.key !== "Enter" && e.code !== "Space") return;
      e.preventDefault(); e.stopPropagation(); c.click();
    };
  });
}

// ── 备份与恢复（对齐桌面端 setting-view/Backup）──────────────
// 只导出 mf_ 前缀的自有数据，导入时同样白名单过滤，避免备份文件写入任意 localStorage 键。
const BACKUP_KEYS = ["mf_favorites", "mf_history", "mf_recent_plays", "mf_sheets", "mf_starred_sheets",
  "mf_downloads", "mf_source_choice", "mf_source_status", "mf_source_fails", "mf_auto_sources",
  "mf_repeat_mode", "mf_playback_rate", "mf_lyric_font", "mf_theme", "mf_accent", "mf_quality",
  "mf_volume", "mf_remember_volume", "mf_nav_state", "mf_collapsed_groups",
  // 桌面歌词样式、列表视图、歌词关联、本地音乐视图都是用户调过/建过的数据，换设备/重装后要跟着备份走
  "mf_dl_config", "mf_list_view", "mf_linked_lyrics", "mf_local_view",
  "mf_play_error", "mf_auto_load_more", "mf_history_max", "mf_hidden_cols", "mf_click_mode", "mf_case_sensitive",
  "mf_quality_missing", "mf_plugin_view", "mf_plugin_order", "mf_play_trigger", "mf_lyric_color", "mf_lyric_stroke"];
function exportBackup() {
  const data = {};
  BACKUP_KEYS.forEach((k) => { const v = localStorage.getItem(k); if (v !== null) data[k] = v; });
  const payload = JSON.stringify({ app: "MusicFree Web", version: 1,
    exportedAt: new Date().toISOString(), data }, null, 2);
  const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `musicfree-web-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast(`已导出 ${Object.keys(data).length} 项数据`);
}
function importBackupFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try {
      parsed = JSON.parse(String(reader.result));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("备份数据格式不正确");
      if (!parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) throw new Error("备份数据格式不正确");
      // 别把别的工具导出的 JSON（恰好有 data 字段）当成备份覆盖用户数据。
      // 老版本备份没有 app 字段，保持兼容：只在明确写了别的来源时才拒绝。
      if (typeof parsed.app === "string" && parsed.app !== "MusicFree Web") {
        throw new Error("这不是 MusicFree Web 的备份文件");
      }
    } catch (e) { return toast("备份文件无效：" + e.message, "error"); }
    // 必须与导出的 BACKUP_KEYS 用同一份白名单：只按 mf_ 前缀过滤会让备份文件
    // 写入 mf_api_* 缓存、mf_ver_checked 等非用户数据键（旧缓存被恢复后可能长期过期）。
    const entries = Object.entries(parsed.data).filter(([k]) => BACKUP_KEYS.includes(k));
    if (!entries.length) return toast("备份文件里没有可恢复的数据", "error");
    // 形状校验：备份文件可能被手工改过，也可能来自旧版本。
    // 读取端有自愈（loadArrJSON 会删掉形状不对的坏值），但那意味着
    // 用户看到「已恢复 N 项」而数据实际没进去 —— 必须在写入前拦住并告知。
    // 形状按「该键实际的读取函数」判定，不手写清单，避免两处不同步。
    const BACKUP_SHAPE = {
      array: ["mf_favorites", "mf_history", "mf_recent_plays", "mf_sheets",
        "mf_starred_sheets", "mf_downloads", "mf_collapsed_groups", "mf_plugin_order"],
      object: ["mf_source_status", "mf_source_fails"],
    };
    const skipped = [];
    const valid = entries.filter(([k, v]) => {
      const kind = BACKUP_SHAPE.array.includes(k) ? "array"
        : BACKUP_SHAPE.object.includes(k) ? "object" : null;
      if (!kind) return true;
      let parsed = v;
      if (typeof v === "string") {
        try { parsed = JSON.parse(v); } catch { parsed = null; }
      }
      const okShape = kind === "array" ? Array.isArray(parsed)
        : !!parsed && typeof parsed === "object" && !Array.isArray(parsed);
      if (!okShape) { skipped.push(k); return false; }
      return true;
    });
    if (!valid.length) return toast(`备份文件里的数据格式都不正确（${skipped.slice(0, 3).join("、")}）`, "error");
    showModal({ title: "恢复备份", priority: true,
      message: `将恢复 ${valid.length} 项数据，覆盖当前的收藏、歌单与设置。` +
        (skipped.length ? `另有 ${skipped.length} 项数据格式不正确将被跳过。` : ""),
      hint: "建议先导出一份当前数据再恢复。",
      buttons: [{ label: "取消" }, { label: "确认恢复", primary: true, onClick: () => {
        let ok = 0;
        const failed = [];
        valid.forEach(([k, v]) => {
          try { localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); ok++; }
          catch { failed.push(k); }
        });
        // 存储配额不足时可能只成功一部分。旧代码报「已恢复 N 项」会让用户
        // 以为全部生效；必须点名失败键，才能知道哪部分设置没恢复。
        if (failed.length) {
          toast(`已恢复 ${ok} 项，${failed.length} 项写入失败：${failed.slice(0, 3).join("、")}`, "error");
        } else if (skipped.length) {
          toast(`已恢复 ${ok} 项，${skipped.length} 项格式不正确被跳过：${skipped.slice(0, 2).join("、")}`, "error");
        } else {
          toast(`已恢复 ${ok} 项，正在刷新页面`);
        }
        if (ok) setTimeout(() => location.reload(), 900);
      } }] });
  };
  reader.onerror = () => toast("备份文件读取失败", "error");
  reader.readAsText(file);
}

function renderSettings() {
  const favCount = favorites.length;
  const histCount = searchHistory.length;
  const enabled = [...enabledSources].length;
  const themeBtns = ["auto", "light", "dark"].map((m) =>
    `<button data-theme="${m}" aria-pressed="${themeMode === m}">${
      m === "auto" ? "跟随系统" : m === "light" ? "浅色" : "深色"
    }</button>`).join("");

  $("content").innerHTML = `
    <div class="settings-group">
      <div class="settings-group-title">外观</div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">主题</div>
            <div class="settings-desc">选择浅色、深色，或跟随系统设置自动切换</div>
          </div>
          <div class="theme-seg" id="themeSeg" role="group" aria-label="主题">${themeBtns}</div>
        </div>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-group-title">播放</div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">默认音质</div>
            <div class="settings-desc">切歌时使用的默认音质，随时可在播放器里改</div>
          </div>
          <select id="setQuality" aria-label="默认音质">
            ${Object.entries(QUALITY_LABELS).map(([v, l]) =>
              `<option value="${v}"${$("quality").value === v ? " selected" : ""}>${esc(l.full)}</option>`).join("")}
          </select>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">音质缺失时</div>
            <div class="settings-desc">当前音质没有音源时，回退到更低/更高音质，或直接跳过</div>
          </div>
          <select id="setQualityMissing" aria-label="音质缺失时">
            <option value="lower"${qualityMissingMode === "lower" ? " selected" : ""}>回退更低音质</option>
            <option value="higher"${qualityMissingMode === "higher" ? " selected" : ""}>尝试更高音质</option>
            <option value="skip"${qualityMissingMode === "skip" ? " selected" : ""}>不回退</option>
          </select>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">记住音量</div>
            <div class="settings-desc">下次打开时恢复上次的音量</div>
          </div>
          <button class="switch" id="setRememberVolume" role="switch" aria-checked="${rememberVolume}"
            aria-label="记住音量"></button>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">播放失败时</div>
            <div class="settings-desc">自动换源（默认）/ 暂停 / 跳到下一首，对齐桌面端的播放失败策略</div>
          </div>
          <select id="setPlayError" aria-label="播放失败时">
            <option value="auto"${playErrorMode === "auto" ? " selected" : ""}>自动换源</option>
            <option value="pause"${playErrorMode === "pause" ? " selected" : ""}>暂停</option>
            <option value="skip"${playErrorMode === "skip" ? " selected" : ""}>跳下一首</option>
          </select>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">点击歌曲列表时</div>
            <div class="settings-desc">追加到当前队列 / 用整个列表替换队列，对齐桌面端的「双击歌单列表」</div>
          </div>
          <select id="setClickMode" aria-label="点击歌曲列表时">
            <option value="normal"${clickMusicList === "normal" ? " selected" : ""}>追加到队列</option>
            <option value="replace"${clickMusicList === "replace" ? " selected" : ""}>替换整个队列</option>
          </select>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">搜索区分大小写</div>
            <div class="settings-desc">开启后只显示歌名/歌手/专辑与关键词大小写完全一致的结果</div>
          </div>
          <button class="switch" id="setCaseSensitive" role="switch" aria-checked="${caseSensitiveSearch}"
            aria-label="搜索区分大小写"></button>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">放歌方式</div>
            <div class="settings-desc">单击直接播放 / 单击选中、双击播放，对齐桌面端的列表行为</div>
          </div>
          <select id="setPlayTrigger" aria-label="放歌方式">
            <option value="single"${playTriggerMode === "single" ? " selected" : ""}>单击播放</option>
            <option value="double"${playTriggerMode === "double" ? " selected" : ""}>双击播放</option>
          </select>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">自动加载更多</div>
            <div class="settings-desc">搜索结果滚动到底时自动加载下一页</div>
          </div>
          <button class="switch" id="setAutoLoadMore" role="switch" aria-checked="${autoLoadMore}"
            aria-label="自动加载更多"></button>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">桌面歌词</div>
            <div class="settings-desc">独立窗口显示大字歌词，可拖到屏幕角落；支持锁定、字体与描边配色</div>
          </div>
          <button class="settings-btn" id="openDesktopLyricBtn">打开窗口</button>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">锁定桌面歌词</div>
            <div class="settings-desc">锁定后控制条自动隐藏，鼠标移入 1 秒才唤出，避免误触</div>
          </div>
          <button class="switch" id="setLockDesktopLyric" role="switch" aria-checked="${desktopLyricLocked()}"
            aria-label="锁定桌面歌词"></button>
        </div>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-group-title">歌词样式</div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">字号</div>
            <div class="settings-desc">歌词面板与桌面歌词窗同步</div>
          </div>
          <div class="lyric-size-ctl">
            <button class="mini-btn" id="setLyricSmaller" title="减小字号" aria-label="减小歌词字号">A−</button>
            <input type="number" id="setLyricSizeInput" class="lyric-size-input" min="8" max="32" step="1" value="${lyricFontSize}" aria-label="歌词字号">
            <button class="mini-btn" id="setLyricBigger" title="增大字号" aria-label="增大歌词字号">A+</button>
          </div>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">文字颜色</div>
            <div class="settings-desc">歌词正文颜色</div>
          </div>
          <input type="color" id="setLyricColor" class="color-input" value="${lyricColor}" aria-label="歌词文字颜色">
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">描边颜色</div>
            <div class="settings-desc">文字描边，默认透明</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <input type="color" id="setLyricStroke" class="color-input" value="${lyricStroke === "transparent" ? "#000000" : lyricStroke}" aria-label="歌词描边颜色">
            <button class="mini-btn" id="clearLyricStroke"${lyricStroke === "transparent" ? " disabled" : ""}>无描边</button>
          </div>
        </div>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-group-title">列表与历史</div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">搜索历史条数</div>
            <div class="settings-desc">最多保留多少条最近搜索，对齐桌面端的「历史记录上限」</div>
          </div>
          <select id="setHistoryMax" aria-label="搜索历史条数">
            ${HISTORY_MAX_OPTIONS.map((n) => `<option value="${n}"${historyMax() === n ? " selected" : ""}>${n} 条</option>`).join("")}
          </select>
        </div>
        <div class="settings-row">
          <div class="settings-info">
            <div class="settings-label">隐藏列</div>
            <div class="settings-desc">表格视图中隐藏所选列，卡片视图不受影响（对齐桌面端 musicListColumnsShown 多选组）</div>
          </div>
          <div class="col-picker" id="setHiddenCols" role="group" aria-label="隐藏列">
            ${HIDABLE_COLS.map((c) => `<button class="col-chip${hiddenCols.includes(c) ? " active" : ""}" data-col="${c}"
              aria-pressed="${hiddenCols.includes(c)}" aria-label="${hiddenCols.includes(c) ? "显示" : "隐藏"}${HIDABLE_LABELS[c]}列">${HIDABLE_LABELS[c]}</button>`).join("")}
          </div>
        </div>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-group-title">数据</div>
      <div class="settings-stats">
        <div class="stat-tile"><div class="stat-num">${favCount}</div><div class="stat-label">收藏歌曲</div></div>
        <div class="stat-tile"><div class="stat-num">${histCount}</div><div class="stat-label">搜索记录</div></div>
        <div class="stat-tile"><div class="stat-num">${enabled}</div><div class="stat-label">启用音源</div></div>
        <div class="stat-tile"><div class="stat-num">${plugins.length}</div><div class="stat-label">可用插件</div></div>
      </div>
      <div class="settings-actions" style="margin-top:12px">
        <button class="settings-btn" id="clearHistoryBtn">清空搜索记录</button>
        <button class="settings-btn" id="clearFavBtn">清空收藏</button>
        <button class="settings-btn" id="clearRecentBtn">清空最近播放</button>
        <button class="settings-btn" id="resetAllBtn">恢复默认设置</button>
        <button class="settings-btn danger" id="clearCacheBtn">清除接口缓存</button>
      </div>
      <div class="settings-note">
        所有数据都保存在这台设备的浏览器本地（localStorage），不会上传到任何服务器。
        收藏、搜索记录与最近播放在换设备或清理浏览器数据后会丢失。
        <b>清除接口缓存</b>会同时清掉浏览器本地缓存与服务器端缓存，强制下次请求重新解析音源 ——
        接口较慢时会更慢一些，但能解决「音源链接过期」「插件更新后仍返回旧数据」的问题。
      </div>
      <div class="settings-actions" style="margin-top:12px">
        <button class="settings-btn" id="goShortcutsBtn">⌨️ 查看快捷键</button>
        <button class="settings-btn" id="goThemeBtn">🎨 主题外观</button>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-group-title">备份与恢复</div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-info"><div class="settings-label">导出备份</div><div class="settings-desc">把收藏、歌单、最近播放与设置导出为 JSON 文件</div></div>
          <button class="settings-btn" id="exportBackupBtn">导出</button>
        </div>
        <div class="settings-row">
          <div class="settings-info"><div class="settings-label">恢复备份</div><div class="settings-desc">从备份文件恢复，会覆盖当前数据</div></div>
          <button class="settings-btn" id="importBackupBtn">选择文件</button>
          <input type="file" id="importBackupInput" accept="application/json,.json" hidden>
        </div>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-group-title">关于</div>
      <div class="settings-card"><div class="settings-row">
        <div class="settings-info"><div class="settings-label">MusicFree Web</div><div class="settings-desc" id="aboutVersion">基于 MusicFree 插件 · 网页版播放器</div></div>
      </div></div>
    </div>`;

  // 快捷键入口：设置页是用户找"怎么用"的地方，快捷键表放这里最顺手
  const dlBtn = $("openDesktopLyricBtn");
  if (dlBtn) dlBtn.onclick = openDesktopLyric;
  // 歌词样式：字号 ±、文字色、描边色（对齐桌面端 Lyric 设置）
  const lyBigger = $("setLyricBigger");
  if (lyBigger) lyBigger.onclick = () => { changeLyricFont(1); renderSettings(); };
  const lySmaller = $("setLyricSmaller");
  if (lySmaller) lySmaller.onclick = () => { changeLyricFont(-1); renderSettings(); };
  const lySizeInput = $("setLyricSizeInput");
  if (lySizeInput) lySizeInput.onchange = (e) => {
    const n = Math.round(Number(e.target.value));
    if (!Number.isFinite(n)) { e.target.value = String(lyricFontSize); return; }
    setLyricFontSize(n);
    renderSettings();
  };
  const lyColor = $("setLyricColor");
  if (lyColor) lyColor.oninput = (e) => setLyricColor("color", e.target.value);
  const lyStroke = $("setLyricStroke");
  if (lyStroke) lyStroke.oninput = (e) => setLyricColor("stroke", e.target.value);
  const clearStroke = $("clearLyricStroke");
  if (clearStroke) clearStroke.onclick = () => setLyricColor("stroke", "transparent");
  // 锁定桌面歌词（对齐桌面端 lyric.lockLyric）
  const lockDl = $("setLockDesktopLyric");
  if (lockDl) lockDl.onclick = () => {
    const next = !desktopLyricLocked();
    setDesktopLyricLocked(next);
    lockDl.setAttribute("aria-checked", String(next));
    toast(next ? "桌面歌词已锁定" : "已解除锁定");
  };
  const goShortcuts = $("goShortcutsBtn");
  if (goShortcuts) goShortcuts.onclick = () => switchView("shortcuts");
  const goTheme = $("goThemeBtn");
  if (goTheme) goTheme.onclick = () => switchView("theme");
  const expBtn = $("exportBackupBtn");
  if (expBtn) expBtn.onclick = exportBackup;
  const impBtn = $("importBackupBtn");
  if (impBtn) impBtn.onclick = () => $("importBackupInput").click();
  const impInput = $("importBackupInput");
  if (impInput) impInput.onchange = () => {
    if (impInput.files[0]) importBackupFile(impInput.files[0]);
    impInput.value = "";
  };
  api("/api/version").then((v) => {
    const el = $("aboutVersion");
    if (el) el.textContent = `前端 ${v.appJs} · 样式 ${v.styleCss} · 基于 MusicFree 插件`;
  }).catch(() => {});

  // 主题切换
  const seg = $("themeSeg");
  if (seg) seg.querySelectorAll("button").forEach((b) => {
    b.onclick = () => { applyTheme(b.dataset.theme); toast("主题已切换"); };
  });
  // 默认音质
  const q = $("setQuality");
  if (q) q.onchange = () => {
    $("quality").value = q.value;
    saveJSON("mf_quality", q.value);
    applyQualityLabels(narrowQuality.matches);
    toast("默认音质已设为「" + (QUALITY_LABELS[q.value]?.full || q.value) + "」");
  };
  // 音质缺失策略
  const qm = $("setQualityMissing");
  if (qm) qm.onchange = () => {
    if (!QUALITY_FALLBACK_MODES.includes(qm.value)) return;
    qualityMissingMode = qm.value;
    if (!saveJSON("mf_quality_missing", qualityMissingMode)) toast("保存失败", "error");
    else toast("音质缺失时：" + ({ lower: "回退更低音质", higher: "尝试更高音质", skip: "不回退" }[qm.value]));
  };
  // 记住音量开关
  const sw = $("setRememberVolume");
  if (sw) sw.onclick = () => {
    rememberVolume = !rememberVolume;
    sw.setAttribute("aria-checked", String(rememberVolume));
    saveJSON("mf_remember_volume", rememberVolume);
    if (rememberVolume) saveJSON("mf_volume", audio.volume);
    toast(rememberVolume ? "将记住音量" : "已关闭音量记忆，刷新后恢复 80%");
  };
  // 播放失败策略
  const pe = $("setPlayError");
  if (pe) pe.onchange = () => {
    if (!PLAY_ERROR_MODES.includes(pe.value)) return;
    playErrorMode = pe.value;
    if (!saveJSON("mf_play_error", playErrorMode)) toast("保存失败", "error");
    else toast("播放失败策略已设为「" + ({ auto: "自动换源", pause: "暂停", skip: "跳下一首" }[pe.value]) + "」");
  };
  // 点击歌曲列表的行为（对齐桌面端 clickMusicList）
  const cm = $("setClickMode");
  if (cm) cm.onchange = () => {
    if (!CLICK_MODES.includes(cm.value)) return;
    clickMusicList = cm.value;
    if (!saveJSON("mf_click_mode", clickMusicList)) toast("保存失败", "error");
    else toast(clickMusicList === "normal" ? "点击歌曲将追加到队列" : "点击歌曲将替换整个队列");
  };
  // 搜索大小写敏感（对齐桌面端 caseSensitiveInSearch）
  const cs = $("setCaseSensitive");
  if (cs) cs.onclick = () => {
    caseSensitiveSearch = !caseSensitiveSearch;
    cs.setAttribute("aria-checked", String(caseSensitiveSearch));
    if (!saveJSON("mf_case_sensitive", caseSensitiveSearch)) toast("保存失败", "error");
    else toast(caseSensitiveSearch ? "搜索已区分大小写" : "搜索已忽略大小写");
    // 当前结果立刻按新规则重绘，不用等用户重新搜一次
    if (searchMoreState && searchMoreState.type === "music") renderSearchResult(searchMoreState);
  };
  // 放歌方式（单击/双击）
  const pt = $("setPlayTrigger");
  if (pt) pt.onchange = () => {
    if (!PLAY_TRIGGER_MODES.includes(pt.value)) return;
    playTriggerMode = pt.value;
    if (!saveJSON("mf_play_trigger", playTriggerMode)) toast("保存失败", "error");
    else toast(playTriggerMode === "double" ? "已切换为双击播放" : "已切换为单击播放");
  };
  // 自动加载更多开关
  const alm = $("setAutoLoadMore");
  if (alm) alm.onclick = () => {
    autoLoadMore = !autoLoadMore;
    alm.setAttribute("aria-checked", String(autoLoadMore));
    if (!saveJSON("mf_auto_load_more", autoLoadMore)) toast("保存失败", "error");
    else toast(autoLoadMore ? "已开启自动加载更多" : "已关闭自动加载更多");
  };
  // 搜索历史上限（对齐桌面端 maxHistoryLength）
  const hm = $("setHistoryMax");
  if (hm) hm.onchange = () => {
    const n = Number(hm.value);
    if (!HISTORY_MAX_OPTIONS.includes(n)) return;
    if (!saveJSON("mf_history_max", n)) { hm.value = String(historyMax()); return toast("保存失败", "error"); }
    // 缩小上限时多余的旧记录要立刻裁掉，否则界面与存储不一致
    const next = searchHistory.slice(0, n);
    if (next.length !== searchHistory.length) {
      searchHistory = next;
      saveJSON("mf_history", next);
    }
    renderSearchHistory();
    toast("搜索历史上限已改为 " + n + " 条");
  };
  // 表格隐藏列（对齐桌面端 musicListColumnsShown 的多选组）
  const colPicker = $("setHiddenCols");
  if (colPicker) {
    colPicker.onclick = (e) => {
      const chip = e.target.closest(".col-chip");
      if (!chip) return;
      const c = chip.dataset.col;
      if (!HIDABLE_COLS.includes(c)) return;
      const next = hiddenCols.includes(c) ? hiddenCols.filter((x) => x !== c) : [...hiddenCols, c];
      if (!saveJSON("mf_hidden_cols", next)) return toast("保存失败", "error");
      hiddenCols = next;
      chip.classList.toggle("active", next.includes(c));
      chip.setAttribute("aria-pressed", String(next.includes(c)));
      chip.setAttribute("aria-label", `${next.includes(c) ? "显示" : "隐藏"}${HIDABLE_LABELS[c]}列`);
      applyHiddenCols();
      toast(next.includes(c) ? `已隐藏「${HIDABLE_LABELS[c]}」列` : `已显示「${HIDABLE_LABELS[c]}」列`);
    };
  }
  // 数据操作
  const clearHist = $("clearHistoryBtn");
  if (clearHist) clearHist.onclick = () => {
    searchHistory = [];
    saveJSON("mf_history", []);
    renderSearchHistory();
    renderSettings();
    toast("搜索记录已清空");
  };
  const clearFav = $("clearFavBtn");
  if (clearFav) clearFav.onclick = () => {
    if (!favorites.length) return toast("没有收藏");
    showModal({
      priority: true, // 用户主动触发的确认框：应覆盖自动弹窗
      icon: "💛", title: "清空收藏",
      message: `确定要删除全部 ${favorites.length} 首收藏吗？此操作无法撤销。`,
      buttons: [
        { label: "取消" },
        { label: "确认清空", primary: true, onClick: () => {
          favorites = [];
          saveJSON("mf_favorites", []);
          updateFavBtn();
          renderSettings();
          toast("收藏已清空");
        } },
      ],
    });
  };
  const resetAll = $("resetAllBtn");
  if (resetAll) resetAll.onclick = () => {
    showModal({
      priority: true, // 用户主动触发的确认框：应覆盖自动弹窗
      icon: "↩", title: "恢复默认设置",
      message: "将重置音量、音质、音源选择、主题与播放/加载偏好。收藏与搜索记录会保留。",
      buttons: [
        { label: "取消" },
        { label: "确认恢复", primary: true, onClick: () => {
          setVolume(0.8, { remember: false }); saveJSON("mf_volume", 0.8);
          $("quality").value = "standard"; saveJSON("mf_quality", "standard"); applyQualityLabels(narrowQuality.matches);
          qualityMissingMode = "lower"; saveJSON("mf_quality_missing", "lower");
          enabledSources = new Set(PREFERRED_SOURCES);
          saveJSON("mf_source_choice", [...enabledSources]);
          renderSources();
          applyTheme("auto");
          playErrorMode = "auto"; saveJSON("mf_play_error", "auto");
          clickMusicList = "replace"; saveJSON("mf_click_mode", "replace");
          playTriggerMode = "single"; saveJSON("mf_play_trigger", "single");
          caseSensitiveSearch = false; saveJSON("mf_case_sensitive", false);
          autoLoadMore = false; saveJSON("mf_auto_load_more", false);
          saveJSON("mf_history_max", 30); saveJSON("mf_hidden_cols", []);
          hiddenCols = []; applyHiddenCols(); renderSearchHistory();
          renderSettings();
          toast("已恢复默认设置");
        } },
      ],
    });
  };
  const clearRecent = $("clearRecentBtn");
  if (clearRecent) clearRecent.onclick = () => {
    if (!recentPlays.length) return toast("没有播放记录");
    showModal({
      priority: true, // 用户主动触发的确认框：应覆盖自动弹窗
      icon: "🕘", title: "清空最近播放",
      message: `确定要删除全部 ${recentPlays.length} 条播放记录吗？此操作无法撤销。`,
      buttons: [
        { label: "取消" },
        { label: "确认清空", primary: true, onClick: () => {
          recentPlays = [];
          saveJSON("mf_recent_plays", []);
          renderSettings();
          toast("最近播放已清空");
        } },
      ],
    });
  };
  const clearCache = $("clearCacheBtn");
  if (clearCache) clearCache.onclick = async () => {
    // 原先只清浏览器 localStorage，服务端缓存（最长 60 分钟 TTL）原封不动 ——
    // 用户清了半天还是拿到旧数据，行为与按钮文案不符。
    // 现在两边都清：本地立即生效，服务端走 POST /api/clear-cache。
    clearApiCache();
    clearCache.disabled = true;
    const old = clearCache.textContent;
    clearCache.textContent = "清除中…";
    try {
      const r = await fetch("/api/clear-cache", { method: "POST" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      toast(`接口缓存已清除（${j.cleared || 0} 项服务端缓存）`);
    } catch (e) {
      toast("服务端缓存清除失败：" + e.message, "error");
    } finally {
      clearCache.disabled = false;
      clearCache.textContent = old;
    }
  };
  announce("设置页已打开");
}

/**
 * 收藏只存了 platform/id/title/artist/artwork，缺 album/duration。
 * 播放时后端要按 platform+id 重新解析，缺少的字段不影响播放，
 * 但列表显示会空着 —— 这里用已知的字段尽量补齐显示。
 */
function favSongs() {
  return favorites.map((f) => ({
    platform: f.platform, id: f.id, title: f.title || "未知歌曲",
    artist: f.artist || "未知歌手", artwork: f.artwork || "",
    album: f.album || "", duration: f.duration || 0,
    ...songExtras(f),
  }));
}
function renderFavorites() {
  const songs = favSongs();
  // 工具条始终渲染：即使一首收藏都没有，用户也要能建歌单
  const toolbar = `<div class="sheet-toolbar">
      <button class="text-btn" id="newSheetBtn">＋ 新建歌单</button>
      <button class="text-btn" id="clearFavsBtn">🗑 清空收藏</button>
    </div>`;
  if (!songs.length) {
    // 区分两种空态：没有歌单 vs 有歌单但没收藏 —— 引导动作完全不同
    const noSheets = localSheets.length === 0;
    $("content").innerHTML = toolbar + emptyHtml(
      noSheets ? "💛" : "📭",
      noSheets ? "还没有歌单" : "还没有收藏",
      noSheets ? "先新建一个歌单，再把喜欢的歌加进来" : "在任意歌曲上点 ♡ 收藏，这里就能统一管理"
    );
    const nsBtn = $("newSheetBtn");
    if (nsBtn) nsBtn.onclick = promptNewSheet;
    const cb = $("clearFavsBtn");
    if (cb) cb.style.display = "none";
    return;
  }
  // 收藏页是可播放列表：点歌即播，"下一首"也会在收藏内顺序播放
  setCurrentList(songs);
  // 页头对齐桌面端 MusicSheetlikeView：封面取第一首的封面 + 收藏数 + 清空入口
  $("content").innerHTML =
    mediaHeaderHtml({
      title: "我的收藏",
      platform: "本地收藏",
      artwork: songs[0]?.artwork,
      count: songs.length, countLabel: "收藏",
    }) +
    toolbar +
    `<div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div>`;
  bindSongRows();
  bindMediaHeaderDesc();
  const nsBtn2 = $("newSheetBtn");
  if (nsBtn2) nsBtn2.onclick = promptNewSheet;
  const clearBtn = $("clearFavsBtn");
  if (clearBtn) clearBtn.onclick = () => {
    showModal({ priority: true, icon: "💛", title: "清空收藏",
      message: `确定要删除全部 ${songs.length} 首收藏吗？此操作无法撤销。`,
      buttons: [{ label: "取消" }, { label: "确认清空", primary: true, onClick: () => {
        favorites = [];
        if (!saveJSON("mf_favorites", [])) toast("保存失败", "error");
        updateFavBtn();
        renderFavorites();
        toast("收藏已清空");
      } }] });
  };
  updateFavBtn();
  announce(`已收藏 ${songs.length} 首歌曲`);
}

// ── 最近播放 ────────────────────────────────────────────
/**
 * 记一次播放。挂在 audio.onplay 上而不是 playIndex 上：
 * playIndex 只是"尝试播"，解析失败/被浏览器拦截时并没有真的放出声，
 * 那样记进去会让最近播放变成"点过但没听过的歌"的垃圾列表。
 */
function recordRecentPlay() {
  const s = currentSong;
  if (!s || !s.title) return;
  const key = favKey(s);
  // 写前重新读：另一个标签页可能刚播过别的歌，内存里的 recentPlays 是旧的，
  // 直接写回去会抹掉对方的记录（与收藏同一个 read-modify-write 竞态）。
  recentPlays = loadArrJSON("mf_recent_plays") || [];
  // 同一首歌再次播放要移到最前，而不是追加一条重复记录
  recentPlays = recentPlays.filter((r) => favKey(r) !== key);
  recentPlays.unshift({
    platform: s.platform || "", id: s.id || "", title: s.title || "未知歌曲",
    artist: s.artist || "未知歌手", artwork: s.artwork || "",
    album: s.album || "", duration: s.duration || 0,
    // 插件私有字段要一起存：收藏/最近播放里的歌点开时只拿到标准字段，
    // B 站缺 bvid、IA 缺 fileDir → 地址解析不出来（表现为「歌点开没声音」）。
    ...songExtras(s),
    at: Date.now(),
  });
  if (recentPlays.length > RECENT_MAX) recentPlays = recentPlays.slice(0, RECENT_MAX);
  // 写失败就回滚：界面显示"已加入最近播放"但实际没存，等于骗用户
  if (!saveJSON("mf_recent_plays", recentPlays)) {
    recentPlays = loadArrJSON("mf_recent_plays") || [];
  }
}
function renderRecent() {
  if (!recentPlays.length) {
    empty("🕘", "还没有播放记录", "放过歌之后，这里会按时间倒序记录最近听过的曲目");
    return;
  }
  const songs = recentPlays.map((r) => ({
    platform: r.platform, id: r.id, title: r.title, artist: r.artist,
    artwork: r.artwork, album: r.album, duration: r.duration,
    ...songExtras(r),
  }));
  setCurrentList(songs);
  // 相对时间比绝对时间戳有用："3 分钟前"比"2026-12-01T03:22:10Z"好读得多。
  // at 缺失（早期版本的 localStorage 数据没有这个字段）时不能当成 0：
  // Date.now() - 0 会得到 56 年前，再往下走会显示成 1970 年 1 月 1 日，纯属胡说。
  const ago = (ts) => {
    if (!ts || !Number.isFinite(ts)) return "时间未知";
    const d = Date.now() - ts;
    if (d < 0) return "刚刚"; // 系统时钟被回拨过
    if (d < 60000) return "刚刚";
    if (d < 3600000) return `${Math.floor(d / 60000)} 分钟前`;
    if (d < 86400000) return `${Math.floor(d / 3600000)} 小时前`;
    if (d < 604800000) return `${Math.floor(d / 86400000)} 天前`;
    const dt = new Date(ts);
    return `${dt.getMonth() + 1}月${dt.getDate()}日`;
  };
  $("content").innerHTML =
    mediaHeaderHtml({
      title: "最近播放",
      platform: "本地记录",
      artwork: songs[0]?.artwork,
      count: songs.length, countLabel: "记录",
    }) +
    `<div class="sheet-toolbar"><button class="text-btn" id="clearRecentBtn2">🗑 清空记录</button></div>` +
    `<div class="song-list">${songs.map((s, i) => songRow(s, i, { time: ago(recentPlays[i].at) })).join("")}</div>`;
  bindSongRows();
  bindMediaHeaderDesc();
  const clearBtn = $("clearRecentBtn2");
  if (clearBtn) clearBtn.onclick = () => {
    showModal({ priority: true, icon: "🕘", title: "清空最近播放",
      message: `确定要删除全部 ${songs.length} 条播放记录吗？此操作无法撤销。`,
      buttons: [{ label: "取消" }, { label: "确认清空", primary: true, onClick: () => {
        recentPlays = [];
        if (!saveJSON("mf_recent_plays", [])) toast("保存失败", "error");
        renderRecent();
        toast("最近播放已清空");
      } }] });
  };
  announce(`最近播放 ${songs.length} 首歌曲`);
}

// ── 快捷键速查 ──────────────────────────────────────────
/**
 * 快捷键清单。
 * 之前这些键只在代码里"隐式存在"，用户没有任何地方能查 ——
 * 第一次用的人根本不知道空格能播放、/ 能聚焦搜索框。
 *
 * 放在这里作为唯一事实来源：页面渲染直接读它，
 * 想加/改快捷键只改这一处，页面自动同步。
 */
const SHORTCUT_GROUPS = [
  {
    group: "播放控制",
    items: [
      { keys: ["空格"], desc: "播放 / 暂停", scope: "全局" },
      { keys: ["←"], desc: "上一首", scope: "全局" },
      { keys: ["→"], desc: "下一首", scope: "全局" },
      // alt 的语义是「两个键二选一」（渲染成「← 或 →」），不是组合键。
      // 进度条聚焦时 ←→ 直接快退快进，不需要 Alt —— 实现里也没判 e.altKey。
      { keys: ["←", "→"], alt: true, desc: "进度快退 / 快进 5 秒", scope: "进度条聚焦时" },
      { keys: ["↓", "↑"], alt: true, desc: "进度快退 / 快进 5 秒", scope: "进度条聚焦时" },
      { keys: ["Home"], desc: "跳到开头", scope: "进度条聚焦时" },
      { keys: ["End"], desc: "跳到结尾", scope: "进度条聚焦时" },
    ],
  },
  {
    group: "搜索与导航",
    items: [
      { keys: ["/"], desc: "聚焦搜索框", scope: "全局" },
      { keys: ["Enter"], desc: "在搜索框中搜索", scope: "搜索框聚焦时" },
      // alt 表示「两个键二选一」（渲染成「↑ 或 ↓」），不是组合键 —— 实现里也没判 e.altKey
      { keys: ["↑", "↓"], alt: true, desc: "在搜索历史中选择", scope: "搜索框聚焦时" },
      { keys: ["Esc"], desc: "关闭弹窗 / 面板 / 历史下拉", scope: "全局" },
    ],
  },
  {
    group: "列表操作",
    items: [
      { keys: ["Enter"], desc: "播放选中的歌曲 / 卡片", scope: "列表项聚焦时" },
      { keys: ["空格"], desc: "切换音源开关", scope: "音源项聚焦时" },
      { keys: ["Tab"], desc: "在可操作元素间移动", scope: "全局" },
    ],
  },
];

/**
 * 快捷键速查页。
 * 带一个实时过滤框：快捷键条目会随版本增加，没有过滤就得一直滚动。
 */
function renderShortcuts() {
  const render = (filter) => {
    const kw = filter.trim().toLowerCase();
    const groups = SHORTCUT_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((it) => !kw
        || it.desc.toLowerCase().includes(kw)
        || it.keys.some((k) => k.toLowerCase().includes(kw))
        || it.scope.toLowerCase().includes(kw)),
    })).filter((g) => g.items.length);
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    if (!total) {
      return emptyHtml("⌨️", "没有匹配的快捷键", "换个关键词试试");
    }
    return groups.map((g) => `<div class="shortcut-group">
      <div class="shortcut-group-title">${esc(g.group)}<span class="shortcut-count">${g.items.length}</span></div>
      ${g.items.map((it) => `<div class="shortcut-row">
        <div class="shortcut-keys">${it.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join(
          it.alt ? '<span class="shortcut-or">或</span>' : '<span class="shortcut-plus">+</span>')}</div>
        <div class="shortcut-desc">${esc(it.desc)}</div>
        <div class="shortcut-scope">${esc(it.scope)}</div>
      </div>`).join("")}
    </div>`).join("");
  };

  $("content").innerHTML =
    `<div class="info-bar">共 <b>${SHORTCUT_GROUPS.reduce((n, g) => n + g.items.length, 0)}</b> 条快捷键 · 按下即生效，无需先点某个按钮</div>` +
    `<div class="shortcut-filter">
       <input id="shortcutSearch" type="search" placeholder="筛选快捷键，如 空格 / 播放 / 进度" autocomplete="off" aria-label="筛选快捷键">
     </div>` +
    `<div id="shortcutList">${render("")}</div>`;

  const input = $("shortcutSearch");
  const list = $("shortcutList");
  if (input) {
    input.oninput = () => { list.innerHTML = render(input.value); };
    // 输入时不能被全局的 "/" 快捷键抢走焦点（已经在输入框里了）
    input.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === "Escape") e.stopPropagation();
    };
  }
  announce("快捷键速查页");
}
function updateFavBtn() {
  // 列表里的收藏键先同步（即使当前没在播这首歌，用户也能直接点行内 ♡ 收藏）。
  // 之前只更新播放器上的那个，从播放器切换时列表 ♡/♥ 不会跟着变，界面自相矛盾。
  document.querySelectorAll(".row-fav").forEach((rowBtn) => {
    const rowSong = (window.__songs || [])[+rowBtn.dataset.fav];
    if (!rowSong) return;
    const rowFaved = favorites.some((f) => favKey(f) === favKey(rowSong));
    rowBtn.classList.toggle("faved", rowFaved);
    rowBtn.textContent = rowFaved ? "♥" : "♡";
    rowBtn.setAttribute("aria-pressed", String(rowFaved));
    rowBtn.setAttribute("aria-label", `${rowFaved ? "取消收藏" : "收藏"}：${rowSong.title || "未知歌曲"}`);
  });
  const btn = $("favBtn");
  if (!btn) return;
  const song = playlist[currentIndex];
  if (currentIndex < 0 || !song) {
    // 空列表时也要清掉上一首的收藏态，否则读屏会误报"当前歌曲已收藏"。
    btn.textContent = "♡";
    btn.classList.remove("faved");
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-label", "收藏当前歌曲（尚未选择歌曲）");
    btn.disabled = true;
    // 展开面板里的收藏按钮是同一首歌的另一个视图，必须一起复位，
    // 否则清空队列后仍显示上一首的「♥ 已收藏」。
    const tdFavBtn = $("trackDetailFav");
    if (tdFavBtn) {
      tdFavBtn.textContent = "♡ 收藏";
      tdFavBtn.setAttribute("aria-pressed", "false");
      tdFavBtn.disabled = true;
    }
    return;
  }
  const fav = favorites.some((f) => favKey(f) === favKey(song));
  btn.textContent = fav ? "♥" : "♡";
  btn.classList.toggle("faved", fav);
  btn.setAttribute("aria-pressed", String(fav));
  btn.setAttribute("aria-label", `${fav ? "取消收藏" : "收藏"}：${song.title || "未知歌曲"}`);
  btn.disabled = false;
  // 展开态详情面板里的收藏按钮要同步（两处显示同一首歌的收藏态，不能一个 ♥ 一个 ♡）
  const tdFavBtn = $("trackDetailFav");
  if (tdFavBtn) {
    tdFavBtn.textContent = fav ? "♥ 已收藏" : "♡ 收藏";
    tdFavBtn.setAttribute("aria-pressed", String(fav));
    tdFavBtn.disabled = false;
  }
}
$("favBtn").onclick = () => { if (playlist[currentIndex]) toggleFavorite(playlist[currentIndex]); };

/**
 * 换源后刷新列表里当前那一行的显示。
 *
 * 只改文本，不整页重绘 —— 整页重绘会把滚动位置、折叠状态、用户刚展开的分组全丢掉。
 * 行内结构（索引/封面/标题/歌手/时长/收藏键）与 songRow 一致，按 data-i 定位当前行。
 */
function refreshCurrentRow() {
  if (currentIndex < 0) return;
  const song = playlist[currentIndex];
  if (!song) return;
  const row = document.querySelector(`.song-row[data-i="${currentRowIndex}"]`);
  if (!row) return;
  const titleEl = row.querySelector(".song-title");
  const metaEl = row.querySelector(".song-meta");
  if (titleEl) titleEl.textContent = song.title || "未知歌曲";
  if (metaEl) {
    // song-meta 的原始结构是「歌手 · 专辑」，最近播放页后面还会追加「· 时间」。
    // 这里只重建前两段，保留可选的时间后缀。
    const extra = metaEl.textContent.match(/·\s*\d+\s*(分钟|小时|天)前$/) || metaEl.textContent.match(/·\s*\d+月\d+日$/);
    metaEl.textContent = `${song.artist || "未知歌手"}${song.album ? " · " + song.album : ""}` + (extra ? " · " + extra[0].replace(/^·\s*/, "") : "");
  }
  // 收藏态跟着新歌走：换源后 ♡/♥ 必须与当前实际播放的歌一致
  const favBtn = row.querySelector(".row-fav");
  if (favBtn) {
    const faved = favorites.some((f) => favKey(f) === favKey(song));
    favBtn.classList.toggle("faved", faved);
    favBtn.textContent = faved ? "♥" : "♡";
    favBtn.setAttribute("aria-pressed", String(faved));
    favBtn.setAttribute("aria-label", `${faved ? "取消收藏" : "收藏"}：${song.title || "未知歌曲"}`);
  }
  const artEl = row.querySelector(".song-art");
  if (artEl && song.artwork) {
    artEl.src = escUrl(proxy(song.artwork));
    artEl.onerror = () => imageFallback(artEl, "song-art");
  }
  updateFavBtn();
}

// ── 推荐歌单 ───────────────────────────────────────────
/**
 * 推荐分类栏 HTML：对齐桌面端 recommend-sheets-view 的 first-tag + TagPanel。
 * 桌面端这个栏是常驻的 —— 切换分类只换下面的歌单列表，栏还在。
 */
function recommendTagBarHtml(groups, currentTitle) {
  const flatTags = groups.flatMap((g) => g.data || []);
  return `
    <div class="recommend-tags-bar">
      <button class="tag-current" id="tagCurrent" title="${esc(currentTitle || "全部")}" aria-haspopup="true" aria-expanded="false">
        <span class="tag-current-label">${esc(currentTitle || "全部")}</span><span class="tag-caret">▾</span>
      </button>
      <div class="tag-panel" id="tagPanel" role="menu" aria-label="推荐分类" hidden>
        ${groups.map((g, gi) => `<div class="tag-group">
          <div class="tag-group-title">${esc(g.title)}</div>
          <div class="tag-group-tags">${(g.data || []).map((t, ti) =>
            `<button class="tag-panel-item" role="menuitem" data-g="${gi}" data-t="${ti}">${esc(t.title)}</button>`).join("")}</div>
        </div>`).join("")}
      </div>
    </div>`;
}
/** 绑定分类栏交互；onPick(tag) 由调用方决定选中后做什么 */
function bindRecommendTagBar(groups, onPick) {
  const panel = $("tagPanel");
  const currentBtn = $("tagCurrent");
  if (!panel || !currentBtn) return;
  const setOpen = (open) => {
    if (open) panel.removeAttribute("hidden");
    else panel.setAttribute("hidden", "");
    currentBtn.setAttribute("aria-expanded", String(open));
  };
  currentBtn.onclick = (e) => {
    e.stopPropagation();
    setOpen(panel.hasAttribute("hidden"));
  };
  $("content").querySelectorAll(".tag-panel-item").forEach((item) => {
    item.onclick = (e) => {
      e.stopPropagation();
      setOpen(false);
      const g = groups[+item.dataset.g];
      const t = g && g.data[+item.dataset.t];
      if (!t) return;
      currentBtn.querySelector(".tag-current-label").textContent = t.title;
      onPick(t);
    };
  });
  // 点面板外关闭：监听挂在 document 上会随每次渲染叠加，这里用一次性委托标记
  if (!document._tagPanelCloseBound) {
    document._tagPanelCloseBound = true;
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".recommend-tags-bar")) {
        const p = $("tagPanel");
        const b = $("tagCurrent");
        if (p) p.setAttribute("hidden", "");
        if (b) b.setAttribute("aria-expanded", "false");
      }
    });
  }
}

async function loadRecommendTags(fresh = false) {
  const vt = viewToken();
  const platform = $("recommendSource").value;
  if (!platform) return empty("✨", "暂无推荐音源", "当前音源不支持推荐歌单");
  saveNav({ view: "recommend", sub: { type: "recommendHome", platform } });
  loading("加载推荐分类...");
  try {
    const r = await api(`/api/recommend-tags?platform=${encodeURIComponent(platform)}`, undefined, { fresh });
    if (isViewStale(vt)) return;
    const entry = (r.data || []).find((e) => e.platform === platform);
    const groups = entry?.groups || [];
    if (!groups.length) return emptyResult("✨", "该音源暂无推荐歌单", entry?.error || "试试其它音源");
    window.__tagGroups = groups;
    // 桌面端是「当前分类 + 置顶标签」，点开是分类面板（TagPanel）列出全部分类。
    // Web 之前把全部分类平铺成多组网格，分类一多页面就拉得极长。
    const flatTags = groups.flatMap((g) => g.data || []);
    const firstTag = flatTags[0] || null;
    $("content").innerHTML = recommendTagBarHtml(groups, firstTag?.title) +
      `<div class="tag-grid-inline" id="tagGridInline">
        ${flatTags.slice(0, 12).map((t, i) => `<button class="tag-chip" data-flat="${i}">${esc(t.title)}</button>`).join("")}
      </div>`;
    $("content").querySelectorAll(".tag-chip").forEach((chip) => {
      chip.onclick = () => loadRecommendSheets(flatTags[+chip.dataset.flat]);
    });
    bindRecommendTagBar(groups, (t) => loadRecommendSheets(t));
  } catch (e) {
    if (isViewStale(vt)) return;
    announce("加载失败：" + e.message);
    $("content").innerHTML = `<div class="error-state"><div>加载失败</div><div class="empty-hint">${esc(e.message)}</div><button class="retry-btn" onclick="loadRecommendTags(true)">重试</button></div>`;
  }
}

async function loadRecommendSheets(tag) {
  const vt = viewToken();
  // 同 loadSheetSongs：平台取"这批分类所属的平台"，而不是下拉框当前值。
  // 分类列表是上一平台加载出来的，用户换源后点旧分类就会用错插件查。
  const platform = tag.platform || $("recommendSource").value;
  saveNav({ view: "recommend", sub: { type: "recommendSheets", tag, platform } });
  loading(`加载「${tag.title}」歌单...`);
  try {
    const r = await api(`/api/recommend-sheets?platform=${encodeURIComponent(platform)}&tag=${encodeURIComponent(JSON.stringify(tag))}&page=1`);
    if (isViewStale(vt)) return;
    const sheets = r.data || [];
    if (!sheets.length) return emptyResult("📭", "暂无歌单", r.error || "换个分类试试");
    // 服务端支持 page/isEnd，但前端以前硬编码 page=1 —— 用户永远拿不到第二页。
    window.__sheetMore = { tag, platform, page: 1, items: sheets.slice(), isEnd: r.isEnd === true, loading: false, vt };
    renderRecommendSheetsPage(window.__sheetMore);
  } catch (e) {
    if (isViewStale(vt)) return;
    // 错误态必须常驻：toast 一闪而过，用户看到的仍是 loading 态或空白页，
    // 分不清「这个分类没有歌单」还是「加载坏了」。常驻页 + 重试按钮才对。
    // 重试参数挂在 window 上：内联 onclick 只能拿到全局标识，拿不到函数局部变量。
    window.__recommendRetry = { tag, platform };
    showMediaError("加载歌单失败", e.message, "loadRecommendSheets(window.__recommendRetry.tag)", e.status, "loadRecommendTags()");
  }
}
function renderRecommendSheetsPage(st) {
  // 分类栏常驻：切分类只换下面的列表，栏与面板仍在（对齐桌面端 Body 布局）
  const groups = window.__tagGroups || [];
  const bar = groups.length ? recommendTagBarHtml(groups, st.tag.title) : "";
  const more = st.loading
    ? `<div class="load-more-wrap"><div class="bottom-loading-state">正在加载第 ${st.page + 1} 页...</div></div>`
    : st.error
      // 加载更多失败：底栏常驻「失败 + 重试」，不能只靠一闪而过的 toast。
      // toast 消失后按钮回到「加载更多」，用户不知道刚才那页为什么没出来。
      ? `<div class="load-more-wrap"><div class="bottom-loading-state error">加载失败：${esc(st.error)}</div><button class="load-more-btn" id="sheetMoreBtn">重试 · 第 ${st.page + 1} 页</button></div>`
      : st.isEnd
        ? `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${st.items.length} 个歌单</div></div>`
        : `<div class="load-more-wrap"><button class="load-more-btn" id="sheetMoreBtn">加载更多 · 第 ${st.page + 1} 页</button></div>`;
  $("content").innerHTML = bar +
    `<div class="back-bar"><button class="text-btn" onclick="loadRecommendTags()">← 返回分类</button></div>
    <div class="sheet-grid">${st.items.map((s, i) => `<div class="sheet-card" data-i="${i}" tabindex="0" role="button" aria-label="打开歌单：${esc(s.title)}">
      ${s.artwork ? `<img class="sheet-cover" src="${escUrl(proxy(s.artwork))}" alt="" loading="lazy" data-art="sheet-cover">` : `<div class="sheet-cover sheet-cover-ph">♪</div>`}
      <div class="sheet-title">${esc(s.title)}</div>
      ${s.songCount ? `<div class="sheet-count">${s.songCount} 首</div>` : ""}
    </div>`).join("")}</div>` + more;
  if (groups.length) bindRecommendTagBar(groups, (t) => loadRecommendSheets(t));
  window.__recommendSheets = st.items;
  $("content").querySelectorAll(".sheet-card").forEach((card) => {
    card.onclick = () => loadSheetSongs(st.items[+card.dataset.i]);
    card.onkeydown = (e) => {
      if (e.key !== "Enter" && e.code !== "Space") return;
      e.preventDefault();
      e.stopPropagation();
      card.click();
    };
  });
  const btn = $("sheetMoreBtn");
  if (btn && !st.loading) btn.onclick = () => loadMoreRecommendSheets(st);
}
async function loadMoreRecommendSheets(st) {
  if (!st || st.loading || st.isEnd || isViewStale(st.vt) || window.__sheetMore !== st) return;
  st.loading = true;
  st.error = null;
  renderRecommendSheetsPage(st);
  const next = st.page + 1;
  try {
    const r = await api(`/api/recommend-sheets?platform=${encodeURIComponent(st.platform)}&tag=${encodeURIComponent(JSON.stringify(st.tag))}&page=${next}`, undefined, { fresh: true });
    if (isViewStale(st.vt) || window.__sheetMore !== st) return;
    const key = (s) => `${s.platform || st.platform}::${s.id}`;
    const seen = new Set(st.items.map(key));
    const fresh = (r.data || []).filter((s) => {
      const k = key(s);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    st.items.push(...fresh);
    st.page = next;
    // 空页兜底：部分插件不返回 isEnd，不能让「加载更多」永远点不完
    st.isEnd = r.isEnd === true || fresh.length === 0;
    st.loading = false;
    renderRecommendSheetsPage(st);
  } catch (e) {
    st.loading = false;
    st.error = e.message || "加载失败";
    renderRecommendSheetsPage(st); // 底栏保留「失败 + 重试」，用户可再试一次
    toast("加载更多歌单失败：" + e.message, "error");
  }
}

/**
 * 歌单详情的返回出口表达式（按来源）。
 * 空态/错误态是常驻页，没有返回按钮用户会被困在这一页。
 * 注意：onclick 属性用双引号包裹，里面的函数名参数不能再用双引号 ——
 * 会提前闭合属性，点一下什么都没发生。用单引号写参数。
 */
function sheetBackExpr(from) {
  return from === "starred" ? "switchView('favorites')" : from === "search" ? "backToSearch()" : "loadRecommendTags()";
}
/** 歌单详情返回出口的文案（与 sheetBackExpr 对应） */
function sheetBackLabel(from) {
  return from === "starred" ? "← 返回我的收藏" : from === "search" ? "← 返回搜索" : "← 返回推荐";
}

async function loadSheetSongs(sheet) {
  const vt = viewToken();
  // 平台必须取歌单自带的 platform，不能取下拉框当前值。
  // 下拉框的值是"现在选着哪个源"，而歌单卡片是"之前某个平台加载出来的列表"——
  // 用户换源后旧卡片还在，点它就会用错插件去查这个歌单的 id，必然查不到。
  // 服务端返回的歌单对象本来就带 platform（/api/recommend-sheets 里塞的）。
  const platform = sheet.platform || $("recommendSource").value;
  // 来源决定三件事：导航写哪个 view、返回按钮去哪、刷新后能不能回到这一页。
  // 之前无条件写成 recommend —— 从搜索页点开的歌单，刷新后直接跳回推荐页，
  // 用户的搜索上下文整个丢了（搜索结果还在内存里，但页面已经换掉）。
  const from = currentView === "starredSheet" ? "starred" : currentView === "search" ? "search" : "recommend";
  window.__sheetFrom = from;
  if (from === "starred") saveNav({ view: "starredSheet", sub: { type: "starredSheet", key: navSheetId } });
  else if (from === "search") saveNav({ view: "search", sub: { type: "sheetSongs", sheet, platform } });
  else saveNav({ view: "recommend", sub: { type: "sheetSongs", sheet, platform } });
  loading("加载歌单歌曲...");
  try {
    const r = await api(`/api/sheet?platform=${encodeURIComponent(platform)}&id=${encodeURIComponent(sheet.id)}&sheet=${encodeURIComponent(JSON.stringify(sheet))}&page=1`);
    if (isViewStale(vt)) return;
    const songs = r.data || [];
    if (!songs.length) return emptyResult("📭", "歌单暂无歌曲", "换个歌单试试", sheetBackExpr(from), sheetBackLabel(from));
    // /api/sheet 现在返回 isEnd，前端必须消费：否则只拿得到第一页。
    window.__sheetDetail = { sheet, platform, page: 1, songs: songs.slice(), isEnd: r.isEnd === true, loading: false, vt, from };
    setCurrentList(songs);
    renderSheetDetailPage(window.__sheetDetail);
  } catch (e) {
    if (isViewStale(vt)) return;
    // 歌单失效（404）时给一个常驻的说明页，而不是一闪而过的 toast ——
    // toast 消失后用户只看到空白页，不知道歌单是空的还是加载坏了。
    if (e.status === 404) {
      return emptyResult("📭", "歌单已失效或不存在", "可能是音源接口变了，换个歌单或换个音源试试", sheetBackExpr(from), sheetBackLabel(from));
    }
    // 其余错误（502/504/网络）同样要常驻页 + 重试入口。
    // 重试用全局变量传参：内联 onclick 拿不到函数局部变量。
    window.__sheetRetry = { sheet, platform };
    showMediaError("加载歌单失败", e.message, "loadSheetSongs(window.__sheetRetry.sheet)", e.status, sheetBackExpr(from));
  }
}
function renderSheetDetailPage(st) {
  const { sheet, platform, songs } = st;
  const starKey = `${platform}::${sheet.id}`;
  const starCheck = () => starredSheets.some((s) => `${s.platform}::${s.id}` === starKey);
  const more = st.loading
    ? `<div class="load-more-wrap"><div class="bottom-loading-state">正在加载第 ${st.page + 1} 页...</div></div>`
    : st.error
      // 加载更多失败：底栏常驻「失败 + 重试」。不能只靠 toast ——
      // toast 一闪而过，用户看到的还是「加载更多」按钮，不知道刚才那页出了什么事。
      ? `<div class="load-more-wrap"><div class="bottom-loading-state error">加载失败：${esc(st.error)}</div><button class="load-more-btn" id="sheetSongMoreBtn">重试 · 第 ${st.page + 1} 页</button></div>`
      : st.isEnd
        ? `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${songs.length} 首</div></div>`
        : `<div class="load-more-wrap"><button class="load-more-btn" id="sheetSongMoreBtn">加载更多 · 第 ${st.page + 1} 页</button></div>`;
  // 返回按钮要按来源分：从「我的收藏」点进来的收藏歌单，返回应该是收藏列表；
  // 从搜索页点进来的要回到搜索结果；推荐页进来的回推荐分类。
  // 之前只有两分（收藏 / 推荐），从搜索页进来会被扔到推荐页，搜索上下文整个丢掉。
  const from = st.from || window.__sheetFrom || "recommend";
  const backLabel = sheetBackLabel(from);
  // 注意：onclick 属性用双引号包裹，里面的函数名参数不能再用双引号 ——
  // 会提前闭合属性，onclick 变成 "switchView(" 语法错误，点一下什么都没发生。
  // 用单引号写参数（HTML 属性里合法），或 &quot; 实体。
  const backAction = sheetBackExpr(from);
  $("content").innerHTML = `<div class="back-bar"><button class="text-btn" onclick="${backAction}">${backLabel}</button><button class="text-btn" id="starSheetBtn">${starCheck() ? "★ 已收藏" : "☆ 收藏歌单"}</button></div>
    ${mediaHeaderHtml({
      title: sheet.title || "歌单",
      platform,
      artwork: sheet.artwork || sheet.coverImgUrl,
      description: sheet.description,
      artist: sheet.artist,
      playCount: sheet.playCount,
      createAt: sheet.createAt,
      count: songs.length, countLabel: "曲目",
    })}
    <div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div>` + more;
  bindSongRows();
  bindMediaHeaderDesc();
  $("starSheetBtn").onclick = () => {
    if (starCheck()) unstarSheet(platform, sheet.id);
    else starOnlineSheet(sheet);
    $("starSheetBtn").textContent = starCheck() ? "★ 已收藏" : "☆ 收藏歌单";
  };
  const btn = $("sheetSongMoreBtn");
  if (btn && !st.loading) btn.onclick = () => loadMoreSheetSongs(st);
}
async function loadMoreSheetSongs(st) {
  if (!st || st.loading || st.isEnd || isViewStale(st.vt) || window.__sheetDetail !== st) return;
  st.loading = true;
  st.error = null;
  renderSheetDetailPage(st);
  const next = st.page + 1;
  try {
    const r = await api(`/api/sheet?platform=${encodeURIComponent(st.platform)}&id=${encodeURIComponent(st.sheet.id)}&sheet=${encodeURIComponent(JSON.stringify(st.sheet))}&page=${next}`, undefined, { fresh: true });
    if (isViewStale(st.vt) || window.__sheetDetail !== st) return;
    const seen = new Set(st.songs.map(favKey));
    const fresh = (r.data || []).filter((s) => {
      const k = favKey(s);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    st.songs.push(...fresh);
    st.page = next;
    st.isEnd = r.isEnd === true || fresh.length === 0;
    st.loading = false;
    setCurrentList(st.songs); // 播放队列必须跟着分页扩展，否则「下一首」还是第一页的歌
    renderSheetDetailPage(st);
  } catch (e) {
    st.loading = false;
    st.error = e.message || "加载失败";
    renderSheetDetailPage(st); // 底栏保留「失败 + 重试」，用户可再试一次
    toast("加载更多歌曲失败：" + e.message, "error");
  }
}

// ── 专辑 / 歌手详情（对齐桌面端 album-view / artist-view）─────
function backToSearch() {
  currentView = "search";
  $("viewTitle").textContent = "搜索音乐";
  $("searchTabs").style.display = "flex";
  if (searchMoreState) { renderSearchResult(searchMoreState); return; }
  // 搜索结果不在内存里（刷新后从歌单详情返回就是这个场景）：
  // 只 switchView 会得到一个空搜索页 —— 用户的搜索词和结果整个丢了。
  // 输入框里还有关键词就补搜一次，回到用户离开时的那次搜索。
  const kw = ($("searchInput")?.value || "").trim();
  if (kw) { doSearch(); return; }
  switchView("search");
}
/**
 * 媒体详情头部：对齐桌面端 MusicSheetlikeView 的 Header。
 * 桌面端是「160px 封面 + 平台标签 + 标题 + 描述(可折叠) + 播放量/创建时间/歌手」，
 * Web 之前只有一行分组标题，信息量差距很大。
 */
function mediaHeaderHtml(opts) {
  const { title, subtitle, platform, artwork, coverImg, description, playCount, createAt, artist, count, countLabel } = opts;
  const art = artwork || coverImg || "";
  const info = [];
  if (playCount) info.push(`<span>播放量 ${esc(String(playCount))}</span>`);
  if (createAt) {
    const ts = typeof createAt === "number" ? createAt : Number(createAt);
    if (Number.isFinite(ts) && ts > 0) {
      const d = new Date(ts < 1e11 ? ts * 1000 : ts);
      if (!Number.isNaN(d.getTime())) {
        info.push(`<span>创建于 ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}</span>`);
      }
    }
  }
  if (artist) info.push(`<span>歌手 ${esc(String(artist))}</span>`);
  if (count != null) info.push(`<span>${esc(countLabel || "曲目")} ${esc(String(count))}</span>`);
  return `<div class="media-header">
    <div class="media-header-art">
      ${art ? `<img src="${escUrl(proxy(art))}" alt="${esc(title || "")}" loading="lazy" data-art="media-header-art-img">`
        : `<div class="media-header-art media-header-art-ph">♪</div>`}
    </div>
    <div class="media-header-info">
      <div class="media-header-title-row">
        ${platform ? `<span class="media-header-tag">${esc(platform)}</span>` : ""}
        <h2 class="media-header-title" title="${esc(title || "")}">${esc(title || "未命名")}</h2>
      </div>
      ${subtitle ? `<div class="media-header-sub">${esc(subtitle)}</div>` : ""}
      ${description ? `<div class="media-header-desc" id="mediaHeaderDesc" title="${esc(description)}">${esc(description)}</div>` : ""}
      ${info.length ? `<div class="media-header-stats">${info.join("")}</div>` : ""}
    </div>
  </div>`;
}
/** 描述过长时折叠/展开（对齐桌面端 data-fold 行为） */
function bindMediaHeaderDesc() {
  const desc = $("mediaHeaderDesc");
  if (!desc) return;
  desc.onclick = () => {
    const folded = desc.dataset.fold !== "false";
    desc.dataset.fold = folded ? "false" : "true";
  };
}

async function loadAlbumDetail(item) {
  currentView = "album";
  const vt = viewToken();
  saveNav({ view: "album", sub: { type: "album", item } });
  loading("加载专辑...");
  try {
    const r = await api(`/api/album?platform=${encodeURIComponent(item.platform)}&id=${encodeURIComponent(item.id)}&album=${encodeURIComponent(JSON.stringify(item))}&page=1`);
    if (isViewStale(vt)) return;
    const songs = r.data || [];
    const album = r.album || item;
    $("viewTitle").textContent = album.title || "专辑详情";
    // 空结果必须给空态：否则用户看到的是一个「共 0 首」的骨架页，
    // 分不清是这张专辑真的没歌，还是接口挂了。
    if (!songs.length) return emptyResult("📀", "该专辑暂无歌曲", "换个音源或换个专辑试试", "backToSearch()", "← 返回搜索");
    // 分页状态：对齐桌面端 MusicSheetlikeView 的 onLoadMore
    albumPaging = { item, page: 1, isEnd: r.isEnd !== false, songs: songs.slice(), loading: false };
    setCurrentList(songs);
    renderAlbumDetail(album, songs, albumPaging);
  } catch (e) {
    if (isViewStale(vt)) return;
    if (e.status === 404) {
      return emptyResult("📀", "专辑已失效", "这张专辑的接口可能变了，换个音源试试", "backToSearch()", "← 返回搜索");
    }
    window.__albumRetry = { item };
    showMediaError("加载专辑失败", e.message, "loadAlbumDetail(window.__albumRetry.item)", e.status, "backToSearch()");
  }
}

/**
 * 分页追加的通用收尾：按 favKey 去重，避免上游重复返回同一批歌曲；
 * 空页（没有新内容）即使上游仍报 isEnd:false 也判为结束，
 * 否则「加载更多」会变成一个永远点不完、每次都零新增的按钮。
 */
function freshPagedItems(base, incoming) {
  const seen = new Set((base || []).map((s) => favKey(s)));
  return (Array.isArray(incoming) ? incoming : []).filter((s) => {
    if (!s || typeof s !== "object") return false;
    const k = favKey(s);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function pagedEnd(r, freshCount) { return r.isEnd === true || freshCount === 0; }

/** 专辑详情渲染（含底部加载状态与「加载更多」） */
let albumPaging = null;
function renderAlbumDetail(album, songs, paging) {
  // 三态：加载中 / 失败可重试 / 已到底。
  // 之前只有「有更多 / 已到底」两态，翻页失败时按钮静默回到「加载更多」，
  // 用户不知道刚才那页为什么没出来。
  const more = paging && paging.loading
    ? `<div class="load-more-wrap"><div class="bottom-loading-state">正在加载第 ${paging.page + 1} 页...</div></div>`
    : paging && paging.error
      ? `<div class="load-more-wrap"><div class="bottom-loading-state error">加载失败：${esc(paging.error)}</div><button class="load-more-btn" id="albumMore">重试 · 第 ${paging.page + 1} 页</button></div>`
      : paging && !paging.isEnd
        ? `<div class="load-more-wrap"><button class="load-more-btn" id="albumMore">加载更多 · 第 ${paging.page + 1} 页</button></div>`
        : `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${songs.length} 首</div></div>`;
  $("content").innerHTML = `<div class="back-bar"><button class="text-btn" onclick="backToSearch()">← 返回搜索</button></div>
      ${mediaHeaderHtml({
        title: album.title || "专辑",
        platform: album.platform || album._platform,
        artwork: album.artwork || album._artwork,
        description: album.description || album._description,
        artist: album.artist || album._artist,
        playCount: album.playCount,
        createAt: album.createAt,
        count: songs.length, countLabel: "曲目",
      })}
      <div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div>
      ${more}`;
  bindSongRows();
  bindMediaHeaderDesc();
  const btn = $("albumMore");
  if (btn) btn.onclick = loadMoreAlbum;
}

/** 加载专辑下一页 */
async function loadMoreAlbum() {
  const paging = albumPaging;
  if (!paging || paging.loading || paging.isEnd) return;
  paging.loading = true;
  paging.error = null;
  const vt = viewToken();
  try {
    const r = await api(`/api/album?platform=${encodeURIComponent(paging.item.platform)}&id=${encodeURIComponent(paging.item.id)}&album=${encodeURIComponent(JSON.stringify(paging.item))}&page=${paging.page + 1}`, undefined, { fresh: true });
    if (isViewStale(vt) || albumPaging !== paging) return;
    const more = freshPagedItems(paging.songs, r.data);
    paging.songs = paging.songs.concat(more);
    paging.page += 1;
    paging.isEnd = pagedEnd(r, more.length);
    // 渲染前必须先清 loading：渲染函数按 loading/error/isEnd 三态决定底栏，
    // loading 仍为 true 时会渲染成「正在加载第 N 页...」，把刚拿到的数据挡在下面。
    paging.loading = false;
    setCurrentList(paging.songs);
    renderAlbumDetail(r.album || paging.item, paging.songs, paging);
  } catch (e) {
    if (isViewStale(vt) || albumPaging !== paging) return;
    paging.loading = false;
    paging.error = e.message || "加载失败";
    // 重新渲染而不是改按钮文案：飞行期间用户可能切了表格视图（rerenderCurrentList
    // 会重建整个内容区），入口捕获的 btn 已经是脱离文档的旧节点，
    // 改它对用户眼前的按钮毫无作用。
    renderAlbumDetail(paging.item, paging.songs, paging);
    toast("加载更多失败：" + e.message, "error");
  } finally {
    paging.loading = false;
  }
}
async function loadArtistDetail(item, type = "music") {
  currentView = "artist";
  const vt = viewToken();
  saveNav({ view: "artist", sub: { type: "artist", item, mediaType: type } });
  loading("加载歌手作品...");
  try {
    const r = await api(`/api/artist?platform=${encodeURIComponent(item.platform)}&id=${encodeURIComponent(item.id)}&artist=${encodeURIComponent(JSON.stringify(item))}&page=1&type=${encodeURIComponent(type)}`);
    if (isViewStale(vt)) return;
    const songs = r.data || [];
    const name = item.name || item.title || "未知歌手";
    $("viewTitle").textContent = name;
    // 「歌曲 / 专辑」双 Tab：对齐桌面端 artist-view Body 的 supportedMediaType
    const isAlbum = type === "album";
    if (isAlbum) {
      // 切到「专辑」Tab：清掉歌曲 Tab 的分页状态。
      // 否则歌曲 Tab 飞行中的翻页请求回来后，artistSongPaging 仍指向旧对象，
      // 它的守卫（artistSongPaging !== st）挡不住，会把专辑页覆盖回歌曲页。
      artistSongPaging = null;
      // 服务端 /api/artist 已支持 page/isEnd，前端必须消费，否则只拿得到第一页
      artistAlbumPaging = {
        item, page: 1, isEnd: r.isEnd !== false, loading: false,
        items: songs.map((x) => ({ ...x, platform: x.platform || item.platform })),
      };
      renderArtistAlbumGrid(item, name, artistAlbumPaging);
      return;
    }
    // 从「专辑」Tab 切回「歌曲」必须清掉卡片类型：媒体卡片的点击分支是全局状态，
    // 残留 "album" 会让之后搜索页的专辑/歌单卡片全部误打开专辑详情。
    window.__mediaType = "";
    window.__mediaItems = [];
    // 同理清掉专辑 Tab 的分页状态：专辑页飞行中的翻页请求回来后会覆盖歌曲页。
    artistAlbumPaging = null;
    // 「歌曲」Tab 的分页状态：之前完全没有分页，服务端返回的 isEnd 被丢弃，
    // 用户永远只能看到第一页 —— 而「专辑」Tab 有分页，同一个页面的两个 Tab 行为不一致。
    // 桌面端 MusicSheetlikeView 的 onLoadMore 对两个 Tab 一视同仁。
    artistSongPaging = { item, type, page: 1, isEnd: r.isEnd !== false, songs: songs.slice(), loading: false };
    // 空结果必须给空态：否则用户看到的是「共 0 首」的骨架页，
    // 分不清是这位歌手真的没作品，还是接口挂了。
    if (!songs.length) {
      artistSongPaging = null;
      return emptyResult("🎤", "该歌手暂无作品", "换个歌手或换个音源试试", "backToSearch()", "← 返回搜索");
    }
    setCurrentList(songs);
    renderArtistSongs(artistSongPaging);
  } catch (e) {
    if (isViewStale(vt)) return;
    // 歌手详情之前只弹 toast：页面停在 loading 态（"加载歌手作品..."），
    // toast 一闪而过用户根本来不及看，界面看起来像卡死了。
    window.__artistRetry = { item, type };
    showMediaError("加载歌手作品失败", e.message, "loadArtistDetail(window.__artistRetry.item, window.__artistRetry.type)", e.status, "backToSearch()");
  }
}
/** 歌手专辑分页状态（与专辑详情的 albumPaging 分开，避免互相覆盖） */
let artistAlbumPaging = null;
/** 歌手「歌曲」Tab 的分页状态（与专辑 Tab 分开，两个 Tab 互不覆盖） */
let artistSongPaging = null;
/** 渲染歌手专辑网格 + 分页底栏（首屏与「加载更多」共用） */
function renderArtistAlbumGrid(item, name, paging) {
  const items = paging.items;
  setCurrentList([]);
  window.__mediaType = "album"; // 点卡片时按专辑详情打开
  window.__mediaItems = items.slice();
  // 三态：加载中 / 失败可重试 / 已到底
  const more = paging.loading
    ? `<div class="load-more-wrap"><div class="bottom-loading-state">正在加载第 ${paging.page + 1} 页...</div></div>`
    : paging.error
      ? `<div class="load-more-wrap"><div class="bottom-loading-state error">加载失败：${esc(paging.error)}</div><button class="load-more-btn" id="artistAlbumMore">重试 · 第 ${paging.page + 1} 页</button></div>`
      : !paging.isEnd
        ? `<div class="load-more-wrap"><button class="load-more-btn" id="artistAlbumMore">加载更多 · 第 ${paging.page + 1} 页</button></div>`
        : `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${items.length} 张</div></div>`;
  $("content").innerHTML = `<div class="back-bar"><button class="text-btn" onclick="backToSearch()">← 返回搜索</button></div>
    ${mediaHeaderHtml({
      title: name,
      platform: item.platform,
      artwork: item.artwork || item.avatar,
      description: item.description,
      count: items.length, countLabel: "专辑",
    })}
    <div class="artist-tabs" role="tablist" aria-label="歌手内容">
      <button class="artist-tab" data-mt="music" role="tab" aria-selected="false">歌曲</button>
      <button class="artist-tab active" data-mt="album" role="tab" aria-selected="true">专辑</button>
    </div>
    ${items.length ? `<div class="media-grid">${items.map((al, i) => `
      <div class="media-card album" data-i="${i}" tabindex="0" role="button" aria-label="打开专辑：${esc(al.title || "未命名")}">
        ${al.artwork ? `<img class="media-art" src="${escUrl(proxy(al.artwork))}" alt="" loading="lazy" data-art="media-art">` : `<div class="media-art"></div>`}
        <div class="media-card-title">${esc(al.title || "未命名")}</div>
        <div class="media-card-sub">${esc(al.artist || "未知歌手")}</div>
      </div>`).join("")}</div>` : emptyHtml("💿", "暂无专辑", "该歌手还没有专辑作品")}
    ${more}`;
  bindArtistTabs(item);
  bindMediaCards();
  bindArtFallback($("content"));
  bindMediaHeaderDesc();
  const btn = $("artistAlbumMore");
  if (btn) btn.onclick = loadMoreArtistAlbums;
}
/** 加载歌手专辑下一页 */
async function loadMoreArtistAlbums() {
  const st = artistAlbumPaging;
  if (!st || st.loading || st.isEnd) return;
  st.loading = true;
  st.error = null;
  const vt = viewToken();
  try {
    const r = await api(`/api/artist?platform=${encodeURIComponent(st.item.platform)}&id=${encodeURIComponent(st.item.id)}&artist=${encodeURIComponent(JSON.stringify(st.item))}&page=${st.page + 1}&type=album`, undefined, { fresh: true });
    if (isViewStale(vt) || artistAlbumPaging !== st) return;
    const more = freshPagedItems(st.items, r.data)
      .map((x) => ({ ...x, platform: x.platform || st.item.platform }));
    st.items = st.items.concat(more);
    st.page += 1;
    st.isEnd = pagedEnd(r, more.length);
    // 渲染前必须先清 loading：渲染函数按 loading/error/isEnd 三态决定底栏
    st.loading = false;
    renderArtistAlbumGrid(st.item, st.item.name || st.item.title || "未知歌手", st);
  } catch (e) {
    if (isViewStale(vt) || artistAlbumPaging !== st) return;
    st.loading = false;
    st.error = e.message || "加载失败";
    renderArtistAlbumGrid(st.item, st.item.name || st.item.title || "未知歌手", st);
    toast("加载更多专辑失败：" + e.message, "error");
  } finally {
    st.loading = false;
  }
}

/**
 * 加载歌手「歌曲」Tab 的下一页。
 *
 * 之前这个 Tab 根本没有分页（服务端返回的 isEnd 被丢弃），
 * 用户在一个歌手有很多歌时永远只能看到第一页 —— 而同一页面的「专辑」Tab 却能翻页。
 */
async function loadMoreArtistSongs() {
  const st = artistSongPaging;
  if (!st || st.loading || st.isEnd) return;
  st.loading = true;
  st.error = null;
  const vt = viewToken();
  try {
    const r = await api(`/api/artist?platform=${encodeURIComponent(st.item.platform)}&id=${encodeURIComponent(st.item.id)}&artist=${encodeURIComponent(JSON.stringify(st.item))}&page=${st.page + 1}&type=music`, undefined, { fresh: true });
    if (isViewStale(vt) || artistSongPaging !== st) return;
    const more = freshPagedItems(st.songs, r.data);
    st.songs = st.songs.concat(more);
    st.page += 1;
    st.isEnd = pagedEnd(r, more.length);
    // 渲染前必须先清 loading：渲染函数按 loading/error/isEnd 三态决定底栏
    st.loading = false;
    setCurrentList(st.songs); // 播放队列跟着分页扩展，否则「下一首」还是第一页的歌
    renderArtistSongs(st);
  } catch (e) {
    if (isViewStale(vt) || artistSongPaging !== st) return;
    st.loading = false;
    st.error = e.message || "加载失败";
    renderArtistSongs(st);
    toast("加载更多作品失败：" + e.message, "error");
  } finally {
    st.loading = false;
  }
}

/** 渲染歌手「歌曲」Tab（首屏与「加载更多」共用，保证两处结构一致） */
function renderArtistSongs(st) {
  const item = st.item;
  const name = item.name || item.title || "未知歌手";
  const songs = st.songs;
  // 三态：加载中 / 失败可重试 / 已到底
  const more = st.loading
    ? `<div class="load-more-wrap"><div class="bottom-loading-state">正在加载第 ${st.page + 1} 页...</div></div>`
    : st.error
      ? `<div class="load-more-wrap"><div class="bottom-loading-state error">加载失败：${esc(st.error)}</div><button class="load-more-btn" id="artistSongMore">重试 · 第 ${st.page + 1} 页</button></div>`
      : st.isEnd
        ? `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${songs.length} 首</div></div>`
        : `<div class="load-more-wrap"><button class="load-more-btn" id="artistSongMore">加载更多 · 第 ${st.page + 1} 页</button></div>`;
  $("content").innerHTML = `<div class="back-bar"><button class="text-btn" onclick="backToSearch()">← 返回搜索</button></div>
    ${mediaHeaderHtml({
      title: name,
      platform: item.platform,
      artwork: item.artwork || item.avatar,
      description: item.description,
      artist: item.artist && item.artist !== name ? item.artist : "",
      count: songs.length, countLabel: "作品",
    })}
    <div class="artist-tabs" role="tablist" aria-label="歌手内容">
      <button class="artist-tab active" data-mt="music" role="tab" aria-selected="true">歌曲</button>
      <button class="artist-tab" data-mt="album" role="tab" aria-selected="false">专辑</button>
    </div>
    <div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div>` + more;
  bindArtistTabs(item);
  bindSongRows();
  bindMediaHeaderDesc();
  const btn = $("artistSongMore");
  if (btn && !st.loading) btn.onclick = loadMoreArtistSongs;
}
/** 歌手详情 Tab 切换（对齐桌面端 artist-view 的 Tab.Group） */
function bindArtistTabs(item) {
  $("content").querySelectorAll(".artist-tab").forEach((tab) => {
    tab.onclick = () => {
      const mt = tab.dataset.mt;
      if (mt === "album") loadArtistDetail(item, "album");
      else loadArtistDetail(item, "music");
    };
  });
}

// ── 下载管理（对齐桌面端 download-view）───────────────────
let downloads = loadArrJSON("mf_downloads");
// 下载视图的 Tab：对齐桌面端 Tab.Group 的「已下载 / 下载中」两个面板。
// 桌面端用 DownloadState 区分离散状态；Web 把「解析中/等待中」也算进行中。
const DOWNLOAD_TABS = ["done", "pending"];
let downloadTab = "done";
function downloadIsPending(d) {
  return d && (d.status === "pending" || d.status === "waiting" || d.status === "downloading" || d.status === "error");
}
function persistDownloads() {
  invalidateDownloadedKeys();
  downloadStateCache = null; // 下载状态缓存随记录变化失效
  if (!saveJSON("mf_downloads", downloads)) toast("下载记录保存失败", "error");
}
function safeFileName(s) { return String(s || "未命名").replace(/[\\/:*?"<>|]/g, "_").slice(0, 80); }

/**
 * 下载队列 —— 对齐桌面端 downloader 的 downloadingQueue（串行执行）。
 *
 * 旧实现：批量下载是 `batch.forEach(s => downloadSong(s))`，全部并发。
 * 后果有三：
 *  1. N 首歌 = N 个并发 /api/url，直接撞服务端限流（40 次/秒）→ 一批里几首失败
 *  2. 同时打上游，音源侧限流/封禁
 *  3. 记录顺序错乱：downloads.unshift 让「后完成」的排在前面
 *
 * 桌面端是 downloadingQueue.addAll + 逐个 await —— 串行。
 * 这里同样串行：入队时立刻落「等待中」记录（顺序即入队顺序），
 * 队列逐个消费，完成后回填状态。
 */
const downloadQueue = [];
let downloadRunning = false;
function enqueueDownloads(songs) {
  const list = (Array.isArray(songs) ? songs : [songs]).filter((s) => s && s.title);
  if (!list.length) return 0;
  const recs = list.map((song) => ({
    key: favKey(song), title: song.title, artist: song.artist || "",
    platform: song.platform || "", at: Date.now(), status: "pending", error: "",
    // 唯一 id：同一首歌可能下载多次，key 相同，用它区分「删哪一条」。
    // 队列里的项也靠它关联到记录（记录被删 → 队列项跳过）。
    rid: `dl${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
  }));
  // 一次性落记录：顺序与入队顺序一致，不因完成先后而乱
  downloads = [...recs, ...downloads];
  persistDownloads();
  if (currentView === "download") renderDownloads();
  else refreshDownloadMarks();
  downloadQueue.push(...list.map((song, i) => ({ song, rid: recs[i].rid })));
  runDownloadQueue();
  return recs.length;
}
async function runDownloadQueue() {
  if (downloadRunning) return;
  downloadRunning = true;
  try {
    while (downloadQueue.length) {
      const item = downloadQueue.shift();
      if (!item) break;
      // 已被用户在下载页删除的记录不再执行
      const rec = downloads.find((d) => d.rid === item.rid);
      if (!rec) continue;
      await performDownload(item.song, rec);
    }
  } finally {
    downloadRunning = false;
  }
}
/** 执行单次下载：更新传入的记录状态（不新建记录，保证与队列顺序一致） */
async function performDownload(song, rec) {
  try {
    const r = await resolveMediaUrl(song);
    if (!r.url) throw new Error(r.error || "没有可用的音频地址");
    // HLS 是分片播放列表，不是音频文件：直接下载再起名 .m4a 会得到打不开的假文件。
    // 浏览器端没有转封装能力，明确告知用户，比给一个损坏文件负责得多。
    if (/\.m3u8(?:\?|$)/i.test(r.url) || /\/hls(?:\?|$)/i.test(r.url)) {
      throw new Error("该音源是 HLS 流，浏览器无法直接下载为音频文件，请用支持 HLS 的工具下载");
    }
    const ref = r.headers?.Referer || "";
    const ext = (r.url.match(/\.(m4a|mp3|flac|wav|ogg|aac)(?:\?|$)/i) || [])[1] || "m4a";
    const a = document.createElement("a");
    a.href = proxy(r.url, ref);
    a.download = `${safeFileName(song.title)} - ${safeFileName(song.artist || "未知歌手")}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    rec.status = "done";
  } catch (e) {
    rec.status = "fail";
    rec.error = e.message || "下载失败";
    toast("下载失败：" + rec.error, "error");
  }
  if (downloads.length > 200) downloads.length = 200;
  persistDownloads();
  if (currentView === "download") renderDownloads();
  else refreshDownloadMarks();
}

/**
 * 单首下载入口：也走队列，保证批量与单曲的行为一致。
 * 旧的实现是直接并发调用，批量时会打爆服务端限流。
 */
function downloadSong(song) {
  if (!song || !song.title) return;
  const n = enqueueDownloads([song]);
  if (n) toast("已开始下载，浏览器下载列表可查看进度");
}

/**
 * 刷新行内下载标记：下载状态变了（可下载 → 下载中 → 已下载），
 * 行上的图标必须跟着变，否则用户点了没反应、也不知道结果。
 * 只重画操作区，不重建整个列表（重建会丢滚动位置与选中态）。
 */
function refreshDownloadMarks() {
  const songs = window.__songs || [];
  document.querySelectorAll("#content .song-row:not(.download-row)").forEach((row) => {
    const idx = Number(row.dataset.i);
    const song = songs[idx];
    if (!song) return;
    const ops = row.querySelector(".song-ops");
    if (!ops) return;
    const st = song._local ? "done" : downloadStateOf(song);
    const cur = ops.querySelector(".row-downloaded, .row-download-btn");
    const wantDone = st === "done";
    const wantPending = st === "pending";
    if (wantDone) {
      if (cur && cur.classList.contains("row-downloaded") && !cur.classList.contains("pending")) return;
      ops.querySelector(".row-download-btn")?.remove();
      ops.querySelector(".row-downloaded")?.remove();
      const span = document.createElement("span");
      span.className = "row-downloaded";
      span.title = "已下载到本地";
      span.setAttribute("aria-label", "已下载到本地");
      span.textContent = "✓";
      ops.insertBefore(span, ops.firstChild);
    } else if (wantPending) {
      if (cur && cur.classList.contains("pending")) return;
      ops.querySelector(".row-download-btn")?.remove();
      ops.querySelector(".row-downloaded")?.remove();
      const span = document.createElement("span");
      span.className = "row-downloaded pending";
      span.title = "下载中";
      span.setAttribute("aria-label", "下载中");
      span.textContent = "⧗";
      ops.insertBefore(span, ops.firstChild);
    } else {
      if (cur && cur.classList.contains("row-download-btn")) return;
      ops.querySelector(".row-download-btn")?.remove();
      ops.querySelector(".row-downloaded")?.remove();
      const btn = document.createElement("button");
      btn.className = "row-download-btn";
      btn.dataset.dl = String(idx);
      btn.title = "下载到本地";
      btn.setAttribute("aria-label", `下载到本地：${song.title || "未知歌曲"}`);
      btn.textContent = "⬇";
      ops.insertBefore(btn, ops.firstChild);
    }
  });
}
function renderDownloads() {
  currentView = "download";
  $("viewTitle").textContent = "下载管理";
  saveNav({ view: "download", sub: { type: "downloadTab", tab: downloadTab } });
  const done = downloads.filter((d) => d.status === "done").length;
  const pending = downloads.filter(downloadIsPending).length;
  const fail = downloads.filter((d) => d.status === "fail").length;
  // 「下载中」Tab 收纳所有未完成的记录（等待中 + 失败），与桌面端 DownloadState 分支对应
  const tabRows = downloadTab === "done"
    ? downloads.filter((d) => d.status === "done")
    : downloads.filter((d) => d.status !== "done");
  const stateText = (d) => {
    if (d.status === "done") return "已下载";
    if (d.status === "fail") return "失败";
    if (d.status === "downloading") return "下载中";
    return "等待中";
  };
  const stateClass = (d) => (d.status === "done" ? "done" : d.status === "fail" ? "fail" : "pending");
  $("content").innerHTML = `
    <div class="download-tabs" role="tablist" aria-label="下载状态">
      <button class="download-tab${downloadTab === "done" ? " active" : ""}" data-dtab="done" role="tab"
        aria-selected="${downloadTab === "done"}" tabindex="${downloadTab === "done" ? 0 : -1}">已下载 <span class="tab-count">${done}</span></button>
      <button class="download-tab${downloadTab === "pending" ? " active" : ""}" data-dtab="pending" role="tab"
        aria-selected="${downloadTab === "pending"}" tabindex="${downloadTab === "pending" ? 0 : -1}">下载中 <span class="tab-count">${pending + fail}</span></button>
    </div>
    <div class="info-bar">共 <b>${downloads.length}</b> 条记录 · 成功 ${done} · 进行中 ${pending} · 失败 ${fail}<span class="muted-note">文件保存在浏览器默认下载目录</span></div>
    <div class="sheet-toolbar"><button class="text-btn" id="clearDownloads">清空记录</button></div>
    <div class="song-list">${tabRows.length ? tabRows.map((d) => `
      <div class="song-row download-row" data-key="${esc(d.key || "")}" data-rid="${esc(d.rid || "")}">
        <div class="song-index">${String(downloads.indexOf(d) + 1).padStart(2, "0")}</div>
        <div class="song-main">
          <div class="song-title">${esc(d.title)}</div>
          <div class="song-meta"><span class="download-item-meta">${esc(d.artist || "未知歌手")} · ${esc(d.platform || "")} · ${new Date(d.at).toLocaleString("zh-CN")}${d.error ? " · " + esc(d.error) : ""}</span></div>
        </div>
        <span class="download-state ${stateClass(d)}">${stateText(d)}</span>
        <button class="q-remove" data-remove="${esc(d.rid || d.key || "")}" title="删除记录" aria-label="删除记录">✕</button>
      </div>`).join("") : emptyInline(downloadTab === "done"
        ? "还没有已下载的记录 · 在歌曲右键菜单点「下载」"
        : "没有进行中的下载任务")}</div>`;
  bindSongRows();
  // 下载页 Tab 也要方向键导航 + roving tabindex（对齐桌面端 download-view 的 Tab.List）：
  // 两个 Tab 都留在 Tab 序列里的话，键盘用户要按两次 Tab 才能到第二个。
  const applyDownloadTab = (dtab) => {
    if (!dtab || downloadTab === dtab) return;
    downloadTab = dtab;
    renderDownloads();
    // renderDownloads 会重建整个 #content，旧 Tab 节点被销毁，焦点随之丢失。
    // 重新聚焦新渲染出来的那个，否则键盘用户按一次方向键后就「掉」回 body。
    const next = document.querySelector(`.download-tab[data-dtab="${dtab}"]`);
    if (next) next.focus({ preventScroll: true });
  };
  $("content").querySelectorAll(".download-tab").forEach((tab) => {
    tab.onclick = () => applyDownloadTab(tab.dataset.dtab);
  });
  bindTablistKeys($("content").querySelector(".download-tabs"), (next) => applyDownloadTab(next.dataset.dtab));
  $("clearDownloads").onclick = () => {
    const queued = downloadQueue.length;
    showModal({ title: "清空下载记录", message: "只删除记录，不会删除已下载的文件。" +
      (queued ? `当前队列还有 ${queued} 首待下载，清空后会一并取消。` : ""), priority: true,
      buttons: [{ label: "取消" }, { label: "清空", primary: true, onClick: () => {
        downloads = [];
        // 队列一并清空：否则记录没了，队列还在后台继续下载并重新写回记录，
        // 用户刚点完「清空」又看到记录冒出来。
        downloadQueue.length = 0;
        persistDownloads(); renderDownloads(); toast("下载记录已清空");
      } }] });
  };
  $("content").querySelector(".song-list").onclick = (e) => {
    const rm = e.target.closest("[data-remove]");
    if (!rm) return;
    e.stopPropagation();
    const raw = rm.dataset.remove || "";
    // 按 rid 精确删除：同一首歌可能下载多次，key 相同，
    // 用 key 删会命中第一条（可能不是用户点的那条）。
    // 旧记录（没有 rid）退回按 key 删。
    let pos = raw ? downloads.findIndex((d) => d.rid && d.rid === raw) : -1;
    if (pos < 0 && raw) pos = downloads.findIndex((d) => !d.rid && (d.key || "") === raw);
    if (pos >= 0) {
      const removed = downloads[pos];
      downloads.splice(pos, 1);
      // 队列里对应的项一并移除：否则删掉记录后队列仍会下载它并重新写回
      const qi = downloadQueue.findIndex((q) => q.rid === removed.rid);
      if (qi >= 0) downloadQueue.splice(qi, 1);
    }
    persistDownloads();
    renderDownloads();
  };
}

// ── 本地音乐（对齐桌面端 local-music-view，用浏览器 File API + IndexedDB）──
let localTracks = [];
let localDb = null;
const localObjectUrls = {};
// 对齐桌面端 local-music-view 的 list/artist/album 三视图（folder 依赖本地路径，浏览器无此概念）
let localViewMode = ["list", "artist", "album"].includes(loadJSON("mf_local_view", "list")) ? loadJSON("mf_local_view", "list") : "list";
function openLocalDb() {
  return new Promise((resolve) => {
    if (localDb) return resolve(localDb);
    if (!window.indexedDB) return resolve(null);
    try {
      const req = indexedDB.open("musicfree_local_music", 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("files")) {
          req.result.createObjectStore("files", { keyPath: "key" });
        }
      };
      req.onsuccess = () => {
        localDb = req.result;
        // 别的标签页要升级数据库版本时，本连接会失效（versionchange 事件）。
        // 不关掉它，本次连接后续的所有事务都会抛 InvalidStateError ——
        // 表现为「导入到一半就报错」且无法恢复。主动关闭，下次调用会重新打开。
        localDb.onversionchange = () => {
          try { localDb.close(); } catch { /* 已关闭则忽略 */ }
          localDb = null;
        };
        resolve(localDb);
      };
      req.onerror = () => resolve(null);
      // onblocked：别的标签页正开着旧版本连接，升级被挡住。
      // 不处理的话这个 Promise 永远不 resolve —— 本地音乐页永远空白，
      // 而且没有报错，用户只看到「加载不出来」。
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function loadLocalTracks() {
  const db = await openLocalDb();
  if (!db) { localTracks = []; return; }
  localTracks = await new Promise((resolve) => {
    try {
      const req = db.transaction("files", "readonly").objectStore("files").getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
  localTracks.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}
function parseLocalName(name) {
  const base = String(name || "").replace(/\.[^.]+$/, "");
  const parts = base.split(" - ");
  if (parts.length >= 2) return { title: parts.slice(1).join(" - ").trim(), artist: parts[0].trim() };
  return { title: base, artist: "未知歌手" };
}
async function importLocalFiles(files) {
  const list = [...files].filter((f) => f && (f.type.startsWith("audio/") || /\.(mp3|m4a|flac|wav|ogg|aac)$/i.test(f.name)));
  if (!list.length) return toast("没有可导入的音频文件", "error");
  const db = await openLocalDb();
  if (!db) return toast("当前浏览器不支持本地文件存储", "error");
  // 分批写入：一次事务写全部在内存里会堆积所有 Blob，
  // 大批量导入容易撑爆内存或触发配额错误；每批 8 个是经验值。
  const BATCH = 8;
  let n = 0, failed = 0;
  try {
  for (let i = 0; i < list.length; i += BATCH) {
    const batch = list.slice(i, i + BATCH);
    const added = await new Promise((resolve) => {
      let cnt = 0;
      try {
        const tx = db.transaction("files", "readwrite");
        const store = tx.objectStore("files");
        for (const f of batch) {
          const meta = parseLocalName(f.name);
          const key = "local_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
          store.put({ key, blob: f, title: meta.title, artist: meta.artist,
            album: "", size: f.size, addedAt: Date.now() });
          cnt++;
        }
        tx.oncomplete = () => resolve(cnt);
        tx.onerror = () => resolve(0);
        tx.onabort = () => resolve(0);
      } catch { resolve(0); }
    });
    n += added;
    failed += batch.length - added;
    // 进度反馈：批量导入时用户看不到任何动静，以为卡死了
    toast(`正在导入本地音乐… ${Math.min(i + BATCH, list.length)}/${list.length}`, "", 0);
  }
  } catch (e) {
    // 导入中途异常：常驻的进度提示必须撤掉，否则会一直挂在屏幕上
    toast("导入本地音乐失败：" + (e && e.message ? e.message : "未知错误"), "error");
    return;
  }
  await loadLocalTracks();
  if (currentView === "local") renderLocalMusic();
  toast(failed > 0
    ? `已导入 ${n} 首本地音乐，${failed} 首失败（仅存于此浏览器）`
    : `已导入 ${n} 首本地音乐（仅存于此浏览器）`);
}
async function deleteLocalTrack(key) {
  const db = await openLocalDb();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").delete(key);
        tx.oncomplete = resolve; tx.onerror = resolve;
      } catch { resolve(); }
    });
  }
  if (localObjectUrls[key]) { URL.revokeObjectURL(localObjectUrls[key]); delete localObjectUrls[key]; }
  // 正在播的就是这首：数据没了、blob URL 也 revoke 了，音频不可能再播下去。
  // 必须把播放状态一起复位 —— 否则播放条还显示着这首歌、currentSong/currentIndex
  // 还指着它，播完自动下一首时又去播一首已删除的歌（必然失败）。
  const playingKey = currentSong && currentSong._local ? currentSong.id : "";
  if (playingKey && playingKey === key) {
    audio.pause();
    stopMse();
    stopHls();
    audio.removeAttribute("src");
    try { audio.load(); } catch { /* 浏览器拒绝时忽略，src 已移除 */ }
    const before = playlist;
    playlist = playlist.filter((x) => !(x && x._local && x.id === key));
    window.__songs = playlist;
    // 队列少了一首：历史与多选仍按旧下标，不清就会指向别的歌
    // （随机「上一首」跳错、批量删除删错）。与表格排序共用同一套迁移。
    remapQueueIndexes(before, playlist);
    currentSong = null;
    currentIndex = -1;
    currentRowIndex = -1;
    lrcLines = [];
    lastLyric = -1;
    resetPlayerUI();
    broadcastDesktopLyric(true);
  }
  await loadLocalTracks();
  if (currentView === "local") renderLocalMusic();
}
async function localPlayUrl(song) {
  if (localObjectUrls[song.id]) return localObjectUrls[song.id];
  const t = localTracks.find((x) => x.key === song.id);
  if (!t || !t.blob) throw new Error("文件不存在，可能已删除");
  // 换歌时释放上一首的 blob URL：只增不减是内存泄漏 ——
  // 每个 Blob 都驻留在内存里，反复切歌（本地列表随机播放）会一路涨。
  // revoke 掉正在播放的那个会让音频中断，所以只释放「不是当前播放」的。
  const cur = currentSong && currentSong._local ? currentSong.id : "";
  for (const k of Object.keys(localObjectUrls)) {
    if (k === cur || k === song.id) continue;
    try { URL.revokeObjectURL(localObjectUrls[k]); } catch { /* 已失效则忽略 */ }
    delete localObjectUrls[k];
  }
  localObjectUrls[song.id] = URL.createObjectURL(t.blob);
  return localObjectUrls[song.id];
}
async function renderLocalMusic() {
  currentView = "local";
  $("viewTitle").textContent = "本地音乐";
  saveNav({ view: "local" });
  await loadLocalTracks();
  const songs = localTracks.map((t) => ({ id: t.key, platform: "本地音乐",
    title: t.title || "未命名", artist: t.artist || "未知歌手", album: t.album || "",
    duration: 0, _local: true, _size: t.size }));
  setCurrentList(songs);
  const viewTabs = [["list", "☰ 列表"], ["artist", "👤 歌手"], ["album", "💿 专辑"]];
  $("content").innerHTML = `
    <div class="local-toolbar">
      <input id="localSearch" class="local-search" placeholder="搜索本地音乐（歌名 / 歌手）" aria-label="搜索本地音乐">
      <button class="text-btn" id="localImportBtn">＋ 导入音频文件</button>
      <input type="file" id="localFileInput" multiple accept="audio/*" hidden>
    </div>
    <div class="local-note">文件只保存在这台设备的浏览器里（IndexedDB），不会上传。支持多选；文件名按「歌手 - 歌名」自动识别。</div>
    <div class="file-drop" id="localDrop" tabindex="0" role="button" aria-label="导入本地音频文件">点击选择音频文件，或把文件拖到这里</div>
    <div class="local-view-tabs" role="tablist" aria-label="本地音乐视图">
      ${viewTabs.map(([k, label]) => `<button class="local-view-tab${localViewMode === k ? " active" : ""}" data-mode="${k}" role="tab" aria-selected="${localViewMode === k}" tabindex="${localViewMode === k ? 0 : -1}">${label}</button>`).join("")}
    </div>
    <div class="info-bar">共 <b>${songs.length}</b> 首本地音乐</div>
    <div id="localList"></div>`;
  // 分组视图：桌面端 local-music artist/album 是左右分栏
  // （左侧分组列表 + 右侧该分组的歌曲），Web 之前用 <details> 折叠组，
  // 分组一多就要滚很久才能找到歌。
  let localGroupKey = null;
  const keyOf = (s) => localViewMode === "artist" ? (s.artist || "未知歌手") : (s.album || "未知专辑");
  const renderGrouped = (list) => {
    if (!list.length) return emptyInline("没有匹配的本地音乐");
    if (localViewMode === "list") return `<div class="song-list">${list.map((s) => songRow(s, songs.indexOf(s))).join("")}</div>`;
    const groups = new Map();
    list.forEach((s) => {
      const k = keyOf(s);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    });
    // 分组名排序（桌面端用 localeCompare）
    const keys = [...groups.keys()].sort((a, b) => String(a).localeCompare(String(b), "zh-Hans-CN"));
    if (!keys.includes(localGroupKey)) localGroupKey = keys[0] || null;
    const label = localViewMode === "artist" ? "👤" : "💿";
    const items = localGroupKey ? (groups.get(localGroupKey) || []) : [];
    return `<div class="local-split">
      <div class="local-split-left" role="listbox" aria-label="${localViewMode === "artist" ? "歌手分组" : "专辑分组"}">
        ${keys.map((k) => `<div class="local-group-item${k === localGroupKey ? " active" : ""}" role="option"
          aria-selected="${k === localGroupKey}" tabindex="0" data-gkey="${esc(k)}">
          <span class="local-group-name">${label} ${esc(k)}</span>
          <span class="local-group-count">${groups.get(k).length}</span>
        </div>`).join("")}
      </div>
      <div class="local-split-right">
        <div class="local-group-head">${esc(localGroupKey || "")} · ${items.length} 首</div>
        <div class="song-list">${items.map((s) => songRow(s, songs.indexOf(s))).join("")}</div>
      </div>
    </div>`;
  };
  const draw = (list) => {
    $("localList").innerHTML = renderGrouped(list);
    bindSongRows();
    // 分组项点击切换右侧列表（键盘也支持）
    const groupItems = [...$("content").querySelectorAll(".local-group-item")];
    groupItems.forEach((item) => {
      const pick = () => {
        localGroupKey = item.dataset.gkey;
        draw(list);
      };
      item.onclick = pick;
      item.onkeydown = (e) => {
        if (e.key === "Enter" || e.code === "Space") {
          e.preventDefault();
          e.stopPropagation();
          pick();
          return;
        }
        // 上下键在分组列表内移动（listbox 的标准键盘行为）：
        // 只用鼠标的话，键盘用户根本到不了别的分组。
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
        e.preventDefault();
        // 方向键属于本列表，不能冒泡成全局的上一首/下一首
        e.stopPropagation();
        const idx = groupItems.indexOf(item);
        let next = idx;
        if (e.key === "ArrowDown") next = (idx + 1) % groupItems.length;
        else if (e.key === "ArrowUp") next = (idx - 1 + groupItems.length) % groupItems.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = groupItems.length - 1;
        const target = groupItems[next];
        if (!target) return;
        // 移动即选中：与桌面端 listbox 的「焦点跟随选择」一致
        if (target.dataset.gkey !== localGroupKey) {
          localGroupKey = target.dataset.gkey;
          draw(list);
          // draw() 会重建整个 #localList，旧节点被销毁，焦点随之掉回 body。
          // 必须在重绘后重新聚焦到同一个分组项，否则按一次方向键焦点就丢了。
          const again = $("content").querySelector(`.local-group-item[data-gkey="${CSS.escape(localGroupKey)}"]`);
          if (again) again.focus({ preventScroll: true });
        } else {
          target.focus({ preventScroll: true });
        }
      };
    });
  };
  draw(songs);
  const input = $("localFileInput");
  $("localImportBtn").onclick = () => input.click();
  $("localDrop").onclick = () => input.click();
  $("localDrop").onkeydown = (e) => { if (e.key === "Enter" || e.code === "Space") { e.preventDefault(); input.click(); } };
  input.onchange = () => { if (input.files.length) importLocalFiles(input.files); input.value = ""; };
  $("localDrop").ondragover = (e) => { e.preventDefault(); };
  $("localDrop").ondrop = (e) => { e.preventDefault(); if (e.dataTransfer.files.length) importLocalFiles(e.dataTransfer.files); };
  $("localSearch").oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    draw(songs.filter((s) => !q || (s.title || "").toLowerCase().includes(q) || (s.artist || "").toLowerCase().includes(q)));
  };
  const localTablist = $("content").querySelector(".local-view-tabs");
  const applyLocalView = (mode) => {
    localViewMode = mode;
    if (!saveJSON("mf_local_view", localViewMode)) toast("视图偏好保存失败", "error");
    $("content").querySelectorAll(".local-view-tab").forEach((t) => {
      const active = t.dataset.mode === localViewMode;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
      t.tabIndex = active ? 0 : -1;
    });
    draw(songs.filter((s) => {
      const q = $("localSearch").value.trim().toLowerCase();
      return !q || (s.title || "").toLowerCase().includes(q) || (s.artist || "").toLowerCase().includes(q);
    }));
  };
  $("content").querySelectorAll(".local-view-tab").forEach((tab) => {
    tab.onclick = () => applyLocalView(tab.dataset.mode);
  });
  // 方向键在本地音乐视图 tab 间移动
  bindTablistKeys(localTablist, (next) => applyLocalView(next.dataset.mode));
}

// ── 最新歌曲 ───────────────────────────────────────────
async function loadLatest(fresh = false) {
  const vt = viewToken();
  loading("加载最新歌曲...");
  try {
    const r = await api("/api/latest", undefined, { fresh });
    if (isViewStale(vt)) return;
    const groups = r.data || [];
    if (!groups.length) return emptyResult("🆕", "暂无最新歌曲", "音源榜单接口可能失效");
    let idx = 0;
    const flat = [];
    $("content").innerHTML = groups.map((g) => {
      const rows = g.data.map((s) => { const i = idx++; flat.push(s); return songRow(s, i); }).join("");
      return `<div class="source-group"><div class="source-group-header"><span>${esc(g.platform)} · ${esc(g.listTitle)}</span><span class="source-badge">${g.data.length} 首</span></div><div class="song-list">${rows}</div></div>`;
    }).join("");
    setCurrentList(flat);
    bindSongRows();
  } catch (e) {
    if (isViewStale(vt)) return;
    announce("加载失败：" + e.message);
    $("content").innerHTML = `<div class="error-state"><div>加载失败</div><div class="empty-hint">${esc(e.message)}</div><button class="retry-btn" onclick="loadLatest(true)">重试</button></div>`;
  }
}

// ── 榜单广场 ───────────────────────────────────────────
let allToplistData = [];
async function loadToplists(fresh = false) {
  const vt = viewToken();
  saveNav({ view: "toplists", sub: { type: "toplistHome" } });
  // 内存缓存优先：页面内切视图往返不再重复请求/解析。
  // 旧版这里 const r 从未赋给 allToplistData，且 fresh 分支引用作用域外的 r，导致缓存永远失效。
  if (fresh || !allToplistData.length) {
    loading(fresh ? "正在刷新榜单..." : "加载榜单广场...");
    try {
      const r = await api("/api/all-toplists", undefined, { fresh });
      if (isViewStale(vt)) return;
      if (r && Array.isArray(r.data)) allToplistData = r.data;
    } catch (e) {
      if (isViewStale(vt)) return;
      if (!allToplistData.length) {
        announce("加载失败：" + e.message);
        $("content").innerHTML = `<div class="error-state"><div>加载失败</div><div class="empty-hint">${esc(e.message)}</div><button class="retry-btn" onclick="loadToplists(true)">重试</button></div>`;
        return;
      }
      toast("榜单刷新失败，显示缓存数据", "error");
    }
  }
  if (isViewStale(vt)) return;
  const filter = $("toplistSource").value;
    const sources = filter ? allToplistData.filter((s) => s.platform === filter) : allToplistData;
    if (!sources.length) return emptyResult("📊", "暂无榜单数据", "该音源榜单接口可能失效");
    const total = sources.reduce((n, s) => n + (Number(s.total) || 0), 0);
    const usable = sources.reduce((n, s) => n + (Number(s.usable) || 0), 0);
    const icons = ["🔥", "🎵", "🌟", "📈", "🌏", "🇨🇳", "🎧", "💿"];
    const refs = [];
    let gi = 0;
    $("content").innerHTML = `<div class="toplist-summary">共 <b>${total}</b> 个榜单 · ${sources.length} 个音源 · <span class="usable-count">${usable} 个可播放</span></div>` +
      sources.map((s) => {
        const groupsHtml = (s.groups || []).map((g) => {
          const cards = (g.sheets || []).map((t) => {
            const ref = { platform: s.platform, sheet: t };
            const idx = gi++;
            refs[idx] = ref;
            const off = t.available === false;
            const desc = off ? `<span class="toplist-off">接口失效</span>` : t.songCount ? `${t.songCount} 首 · 点击查看` : esc((t.description || "点击查看歌曲").slice(0, 24));
            return `<div class="toplist-card ${off ? "toplist-card-off" : ""}" data-i="${idx}" tabindex="0" role="button" aria-label="${esc(t.title)}${off ? "，接口失效" : "，查看歌曲"}">
              <div class="toplist-card-icon">${off ? "🚫" : icons[idx % icons.length]}</div>
              <div class="toplist-card-title">${esc(t.title)}</div>
              <div class="toplist-card-desc">${desc}</div>
            </div>`;
          }).join("");
          return `<div class="toplist-subgroup"><div class="toplist-subgroup-title">${esc(g.title)} · ${g.sheets.length} 榜</div><div class="toplist-grid">${cards}</div></div>`;
        }).join("");
        return `<div class="toplist-source-group"><div class="source-group-header"><span>${esc(s.platform)}</span><span class="source-badge">${s.total} 榜</span></div>${groupsHtml}</div>`;
      }).join("");
    $("content").querySelectorAll(".toplist-card").forEach((card) => {
      card.onclick = () => {
        const ref = refs[+card.dataset.i];
        if (!ref) return;
        if (ref.sheet.available === false) return toast("该榜单音源接口已失效，换个榜单试试");
        loadToplistDetail(ref.sheet, ref.platform);
      };
      card.onkeydown = (e) => {
        if (e.key !== "Enter" && e.code !== "Space") return;
        e.preventDefault();
        e.stopPropagation();
        card.click();
      };
    });
}

async function loadToplistDetail(list, platform) {
  const vt = viewToken();
  saveNav({ view: "toplists", sub: { type: "toplistDetail", list, platform } });
  loading("加载榜单内容...");
  try {
    const r = await api(`/api/toplist?platform=${encodeURIComponent(platform)}&id=${encodeURIComponent(JSON.stringify(list))}&page=1`);
    if (isViewStale(vt)) return;
    const songs = r.data || [];
    if (!songs.length) return emptyResult("📭", "榜单暂无歌曲", "该榜单接口可能已失效", "loadToplists()", "← 返回榜单广场");
    // 分页状态：对齐桌面端 toplist-detail-view 的 onLoadMore
    toplistPaging = { list, platform, page: 1, isEnd: r.isEnd !== false, songs: songs.slice(), loading: false };
    setCurrentList(songs);
    renderToplistDetail(list, platform, songs, toplistPaging);
  } catch (e) {
    if (isViewStale(vt)) return;
    // 榜单详情之前只弹 toast —— loading 态"加载榜单内容..."会一直留在页面上，
    // 用户看到的是一个永远转不完的加载框，而不是错误。
    window.__toplistRetry = { list, platform };
    showMediaError("加载榜单失败", e.message, "loadToplistDetail(window.__toplistRetry.list, window.__toplistRetry.platform)", e.status, "loadToplists()");
  }
}
/** 榜单详情渲染：媒体头部 + 歌曲列表 + 加载更多（对齐桌面端 MusicSheetlikeView） */
let toplistPaging = null;
function renderToplistDetail(list, platform, songs, paging) {
  // 三态：加载中 / 失败可重试 / 已到底
  const more = paging && paging.loading
    ? `<div class="load-more-wrap"><div class="bottom-loading-state">正在加载第 ${paging.page + 1} 页...</div></div>`
    : paging && paging.error
      ? `<div class="load-more-wrap"><div class="bottom-loading-state error">加载失败：${esc(paging.error)}</div><button class="load-more-btn" id="toplistMore">重试 · 第 ${paging.page + 1} 页</button></div>`
      : paging && !paging.isEnd
        ? `<div class="load-more-wrap"><button class="load-more-btn" id="toplistMore">加载更多 · 第 ${paging.page + 1} 页</button></div>`
        : `<div class="load-more-wrap"><div class="bottom-loading-state reached-end">已到底 · 共 ${songs.length} 首</div></div>`;
  $("content").innerHTML = `<div class="back-bar"><button class="text-btn" onclick="loadToplists()">← 返回榜单广场</button></div>
      ${mediaHeaderHtml({
        title: list.title || list.name || "榜单",
        platform,
        artwork: list.artwork || list.coverImgUrl || list.picUrl || "",
        description: list.description || "",
        count: songs.length, countLabel: "首",
      })}
      <div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div>
      ${more}`;
  bindSongRows();
  bindMediaHeaderDesc();
  const btn = $("toplistMore");
  if (btn) btn.onclick = loadMoreToplist;
}
/** 加载榜单下一页 */
async function loadMoreToplist() {
  const paging = toplistPaging;
  if (!paging || paging.loading || paging.isEnd) return;
  paging.loading = true;
  paging.error = null;
  const vt = viewToken();
  try {
    const r = await api(`/api/toplist?platform=${encodeURIComponent(paging.platform)}&id=${encodeURIComponent(JSON.stringify(paging.list))}&page=${paging.page + 1}`, undefined, { fresh: true });
    if (isViewStale(vt) || toplistPaging !== paging) return;
    const more = freshPagedItems(paging.songs, r.data);
    paging.songs = paging.songs.concat(more);
    paging.page += 1;
    paging.isEnd = pagedEnd(r, more.length);
    // 渲染前必须先清 loading：渲染函数按 loading/error/isEnd 三态决定底栏
    paging.loading = false;
    setCurrentList(paging.songs);
    renderToplistDetail(paging.list, paging.platform, paging.songs, paging);
  } catch (e) {
    if (isViewStale(vt) || toplistPaging !== paging) return;
    paging.loading = false;
    paging.error = e.message || "加载失败";
    // 重新渲染而不是改按钮文案：飞行期间用户可能切了表格视图
    // （rerenderCurrentList 会重建整个内容区），入口捕获的 btn 已是脱离文档的旧节点。
    renderToplistDetail(paging.list, paging.platform, paging.songs, paging);
    toast("加载更多失败：" + e.message, "error");
  } finally {
    paging.loading = false;
  }
}

// ── 播放 ───────────────────────────────────────────────
/**
 * 把歌曲元信息同步到播放条（标题 / 平台标签 / 封面 / 详情面板 / 标签页标题）。
 *
 * 切歌和换源都必须走这里。之前换源只改了歌手行，标题/封面/详情面板还停在原歌：
 * 用户看着「A」实际在放候选版的「B」，收藏与最近播放记的也是错的那一首。
 * 注意：歌手行不在本函数内 —— 换源要加「（试听）/（完整版）」后缀，由调用方写。
 */
function applyTrackMeta(song) {
  if (!song) return;
  const titleEl = $("trackTitleText");
  if (titleEl) titleEl.textContent = song.title || "未选歌曲";
  const plat = $("trackPlatform");
  if (plat) {
    plat.textContent = song.platform || "";
    plat.style.display = song.platform ? "inline-block" : "none";
  }
  // 无封面时必须 removeAttribute("src")：赋空串会被解析成当前文档 URL，
  // 触发一次无意义请求 + error 事件，把封面标成"加载失败"。
  const art = $("trackArt");
  if (art) {
    if (song.artwork) { art.src = escUrl(proxy(song.artwork)); art.classList.remove("art-error"); }
    else art.removeAttribute("src");
  }
  document.title = `${String(song.title || "未选歌曲")} - ${String(song.artist || "未知歌手")} · MusicFree Web`;
  syncTrackDetailPanel(song);
}
/**
 * 播放列表第 i 首。
 * opt.keepAlt：切音质时保留已选中的换源候选（否则用户挑好的完整版会被悄悄换回 30 秒试听）。
 * opt.platform/song：直接按指定音源解析（用于换源后按新音质重新解析）。
 */
async function playIndex(i, opt = {}) {
  if (i < 0 || i >= playlist.length) return;
  const token = ++playToken;
  currentIndex = i;
  // 追加模式下队列索引是末尾，但 DOM 行仍是用户点的那一行，必须分开记。
  currentRowIndex = Number.isInteger(opt.rowIndex) ? opt.rowIndex : i;
  const song = opt.song || playlist[i];
  // 记住当前歌：audio.onplay 只知道"开始放了"，不知道"放的是哪首"，
  // 记最近播放必须在这里留快照。
  currentSong = song;
  // 队列面板打开时同步高亮当前首（面板可能只开着不常驻渲染）
  // 必须在 currentSong 赋值之后：封面头要显示当前歌曲，先渲染会拿到上一首。
  if ($("queuePanel") && $("queuePanel").classList.contains("open")) renderQueue();
  // 评论面板必须跟随切歌：桌面端 MusicComment 绑定 musicItem prop，切歌自动换成新歌的评论。
  // Web 端原本只在打开时取一次 song → 切歌后面板还开着、标题还是上一首，
  // 而「加载更多」请求的是 commentState.song（旧歌）——
  // 用户以为在看新歌的评论，实际看的是旧歌的，界面与数据不一致却毫无提示。
  if (commentState && commentPanelOpen()) reloadCommentsForSong(song);
  // 切歌时先清掉上一首的歌词快照：桌面歌词窗口此刻收到的应该是「只有歌名」，
  // 而不是新歌名配旧歌词。新歌词由 loadLyric 解析后再次 force 广播。
  lrcLines = [];
  lastLyric = -1;
  broadcastDesktopLyric(true);
  // 只改标题文本节点：若对 #trackTitle 整体赋 textContent 会销毁其内嵌的 #trialBadge，
  // 导致紧接着访问 trialBadge.style 抛 TypeError、整个播放流程在解析音源前就中断。
  $("trackArtist").textContent = `${song.artist} — ${song.platform}`;
  applyTrackMeta(song);
  // 有歌可播时恢复播放条按钮（resetPlayerUI 在无歌时禁用过）
  ["playBtn", "prevBtn", "nextBtn"].forEach((id) => {
    const b = $(id);
    if (b) { b.disabled = false; b.setAttribute("aria-disabled", "false"); }
  });
  // 有歌可展开时才启用展开按钮
  const tdToggle = $("trackDetailToggle");
  if (tdToggle) tdToggle.disabled = !song;
  // 封面与歌名可点开详情（对齐桌面端 MusicInfo 的 role=button + title）
  const detailLabel = `查看详情：${song.title || "未知歌曲"}`;
  const artBtn = $("trackArtBtn");
  if (artBtn) {
    artBtn.disabled = false;
    artBtn.title = detailLabel;
    artBtn.setAttribute("aria-label", detailLabel);
  }
  const titleBtn = $("trackTitleBtn");
  if (titleBtn) {
    titleBtn.disabled = false;
    titleBtn.title = detailLabel;
    titleBtn.setAttribute("aria-label", detailLabel);
  }
  // 标签页标题、封面、详情面板统一由 applyTrackMeta 下发（换源也复用它，保持一致）
  $("trialBadge").textContent = "试听片段"; // 恢复默认文案，避免沿用上一首的「播放失败/已自动换源」
  $("trialBadge").style.display = "none";
  $("altBtn").style.display = "none";
  $("trialPanel").style.display = "none";
  setTrialPanelTitle("trial"); // 面板标题复位：上一首是"播放失败"时不能沿用到新歌
  $("altList").innerHTML = "";
  $("altReset").style.display = "none";
  // 切音质时保留候选列表：用户在完整版上换音质后仍应能点选其它候选，
  // 否则候选被清空、activeAlt 却还在 —— 状态自相矛盾（只剩"当前在播"却无从更换）。
  if (!opt.keepAlt) {
    altSources = [];
    altIndex = -1;
    originalSource = null; // 切歌必须清空，否则换源「切回原音源」会播放上一首的音频
    originalSongBeforeAlt = null; // 同上：原歌快照也必须按歌隔离
    failedAltUrls = new Set(); // 换源失败记录按歌隔离：切歌后重置
    altFailTries = 0;           // 自动换源尝试次数按歌重置
    activeAlt = null;
  } else if (altSources.length) {
    // 候选列表内容保留，但 DOM 被上面的 altList.innerHTML="" 清空了 → 需要重建，
    // 否则面板显示空列表而 altSources 有数据，用户点不到任何候选。
    $("altBtn").style.display = "inline-block";
    $("altList").innerHTML = altSources
      .map((c, i) => `<button class="alt-item${i === altIndex ? " active" : ""}" data-i="${i}"><span class="alt-item-platform">${esc(c.platform)}</span><span class="alt-item-title">${esc(c.song.title)}</span><span class="alt-item-artist">${esc(c.song.artist || "")}</span></button>`)
      .join("");
    $("altList").querySelectorAll(".alt-item").forEach((btn) => {
      btn.onclick = () => switchAltSource(Number(btn.dataset.i));
    });
    $("altReset").style.display = originalSource ? "block" : "none";
    syncAltUi();
  }
  stopMse();             // 释放上一首的 blob URL，并清除 msePending（否则 onerror 换源安全网永久失效）
  $("lyricSong").textContent = song.title;
  // 歌词面板先清空：解析失败时 loadLyric 不会执行，否则面板标题是新歌、内容却是上一首的歌词
  lrcLines = [];
  lastLyric = -1;
  showLyricEmpty("nosong");
  // 播放态不能只靠 CSS 类：读屏用户读不出哪一排在播，
  // aria-current="true" 让「正在播放」成为可感知的状态。
  // 只改「旧的 playing 行」和「新的 playing 行」两处：
  // 全量遍历 .song-row 在 120 行的搜索结果里每次切歌都要跑 120 次 toggle，
  // 而切歌/播放/暂停都会走到这里。
  {
    const prevPlaying = document.querySelector(".song-row.playing");
    if (prevPlaying) {
      prevPlaying.classList.remove("playing");
      prevPlaying.removeAttribute("aria-current");
    }
    const nowRow = document.querySelector(`.song-row[data-i="${currentRowIndex}"]`);
    if (nowRow) {
      nowRow.classList.add("playing");
      nowRow.setAttribute("aria-current", "true");
    }
  }
  // 自动续播 / 键盘切歌时播放行可能已滚出视野；仅在完全不可见时最小幅度滚回，
  // 避免用户主动点歌（行本就在视野内）时列表无故跳动。data-i 与 playlist 索引一致。
  {
    const row = document.querySelector(`.song-row[data-i="${currentRowIndex}"]`);
    if (row) {
      const r = row.getBoundingClientRect();
      // 播放器固定高 76px 遮挡视口底部；可视区实为 [0, innerHeight - 76]
      if (r.bottom < 0 || r.top > window.innerHeight) {
        row.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }
  updateFavBtn();
  stopHls();
  audio.pause();
  // 必须 removeAttribute 而不是赋空串：src 是 URL 属性，赋 "" 会被解析成文档 URL，
  // 浏览器会对自家首页发一次请求并因收到 HTML 触发 error 事件。
  // removeAttribute 后 getAttribute 返回 null，onerror 的守卫（!getAttribute("src")）仍成立。
  audio.removeAttribute("src");
  playRetryDone = false;
  setPlayLoading(true);
  // 本地音乐：直接播 IndexedDB 里的 Blob，不经过插件解析 / 代理
  if (song._local) {
    try {
      const blobUrl = await localPlayUrl(song);
      if (token !== playToken) return;
      setPlayLoading(false);
      setAudioSource(blobUrl);
      safePlay();
      syncPlayBtn();
      return;
    } catch (err) {
      setPlayLoading(false);
      showPlayError("本地文件读取失败：" + (err.message || "未知错误"));
      return;
    }
  }
  toast(`解析音源：${song.platform}...`);
  try {
    // 读本地缓存（5 分钟）：同一首歌在 TTL 内切走再切回不会重复请求音源。
    // 只有音频实际加载失败时，audio.onerror 才带 fresh:true 强制重新解析。
    const r = await resolveMediaUrl(song);
    if (token !== playToken) return; // 已切歌，丢弃过期结果
    setPlayLoading(false);
    if (r.error || !r.url) {
      showPlayError(r.error || "该音源未提供可用地址，试试点「换源」或切换其他音源搜索");
      // 自动模式：该音源实测失效，下次搜索自动剔除
      markSourceFail(song.platform);
      // 原音源根本没解析出来 → 面板标题要说"播放失败"而不是"试听片段"
      setTrialPanelTitle("failed");
      $("trialPanel").style.display = "block";
      // 当前音源失败时，主动尝试其他音源
      findAlternatives(song, token, true);
      return;
    }
    // 换源后切音质（keepAlt）时 song 是候选版本，r.url 是候选的新音质地址，
    // 绝不能覆盖 originalSource —— 它是「切回原音源」的目标。覆盖后会出现
    // 「界面还原成原歌 A、音频却在播候选 B」的身份错乱（收藏/最近播放记 A、耳朵听 B）。
    if (!opt.keepAlt) originalSource = { url: r.url, headers: r.headers || {} };
    if (r.resolvedFromApi) console.log("已从解析 API 提取真实音频地址");
    // **用实测时长覆盖声明时长**：
    // 某些源（如 B 站）song.duration 是「整个视频的时长」（合集视频 6~7 小时），
    // 而实际下发的音轨只有单首长度（几分钟后）。不覆盖的话：
    //   - 列表/详情显示的时长是错的（用户看到「6:32:07」却只听到 3:47）
    //   - 服务端据此判定「试听片段」，弹试听提示 + 触发无谓的自动换源
    // 服务端返回的 r.duration 是从 MP4 容器 mvhd 解析出的真实音频时长。
    if (r.duration && Number(r.duration) > 0) {
      const declared = Number(song.duration) || 0;
      applyRealDuration(song, Number(r.duration), declared);
    }
    if (r.isTrial) {
      $("trialBadge").style.display = "inline-block";
      setTrialPanelTitle("trial");
      $("trialPanel").style.display = "block";
      $("trialPanelSub").textContent = "正在搜索其他音源的完整版...";
      toast("当前音源仅提供约 30 秒试听，正在自动寻找完整版...");
    }
    const referer = (r.headers && r.headers.Referer) || (/\.m3u8/i.test(r.url) ? "https://www.missevan.com/" : "https://music.163.com/");
    const deferredPlay = setAudioSource(r.url, referer); // MSE 源返回 true（内部自行播放）
    if (!deferredPlay) safePlay();
    loadLyric(song, token);
    // 切音质后重新解析成功 → 把"当前在播的完整版"状态补回来：
    // activeAlt 在切音质入口被消费置空，若不重建，用户再切一次音质就会退回原试听源。
    if (opt.keepAlt) {
      // 切音质后候选列表里的 URL 还是旧音质：再点同一个候选会退回旧音质。
      // 用本次解析的新地址刷新当前候选，与 activeAlt / 实际在播音频保持一致。
      if (altIndex >= 0 && altSources[altIndex]) {
        altSources[altIndex] = { ...altSources[altIndex], url: r.url, headers: r.headers || {} };
      }
      activeAlt = opt.song && opt.song.platform
        ? { platform: opt.song.platform, song: opt.song, index: altIndex }
        : activeAlt;
    }
    // 试听片段主动找完整版；同时给所有歌曲找一次，提高长按整首播放成功率
    if (r.isTrial) findAlternatives(song, token, false);
  } catch (e) {
    if (token !== playToken) return;
    setPlayLoading(false);
    showPlayError("播放失败：" + e.message);
    setTrialPanelTitle("failed");
    $("trialPanel").style.display = "block";
    findAlternatives(song, token, true);
  }
}

/**
 * 播放条复位：清空队列后数据层已经没有当前歌曲，但标题/封面/歌词/收藏按钮
 * 还停留在上一首，用户会以为仍在播放一首已不存在的歌。所有派生 UI 一起清。
 */
function resetPlayerUI() {
  $("trackTitleText").textContent = "未选歌曲";
  $("trackArtist").textContent = "--";
  document.title = "MusicFree Web";
  const art = $("trackArt");
  if (art) { art.removeAttribute("src"); art.classList.remove("art-error"); }
  const plat = $("trackPlatform");
  if (plat) { plat.textContent = ""; plat.style.display = "none"; }
  $("trialBadge").style.display = "none";
  $("altBtn").style.display = "none";
  $("trialPanel").style.display = "none";
  $("lyricSong").textContent = "--";
  showLyricEmpty("nosong");
  $("timeInfo").textContent = "0:00 / 0:00";
  const fill = $("progressFill");
  if (fill) fill.style.width = "0%";
  const wrap = $("progressWrap");
  if (wrap) wrap.setAttribute("aria-valuenow", "0");
  lrcLines = [];
  lastLyric = -1;
  updateFavBtn();
  syncPlayBtn();
  syncTrackDetailPanel(null);
  const tdToggle = $("trackDetailToggle");
  if (tdToggle) tdToggle.disabled = true;
  // 没有歌时播放/上一首/下一首必须真的禁用：按钮看起来可点、点了只弹一句
  // 「请先选择歌曲」，用户会以为是应用卡了。禁用态比弹提示更诚实。
  ["playBtn", "prevBtn", "nextBtn"].forEach((id) => {
    const b = $(id);
    if (b) { b.disabled = true; b.setAttribute("aria-disabled", "true"); }
  });
  // 没有当前歌时封面/歌名不可点（点了没反应会让人以为是坏的）
  ["trackArtBtn", "trackTitleBtn"].forEach((id) => {
    const b = $(id);
    if (b) { b.disabled = true; b.title = "查看歌曲详情"; }
  });
  broadcastMini(true);
}

/**
 * 用实测到的真实音频时长覆盖声明时长，并刷新界面。
 *
 * 背景：某些源的 song.duration 不是音频时长。B 站搜索结果给的是**整个视频的时长**
 * （合集视频 6~7 小时），实际下发的音轨只有单首/单个分P 的长度（几分钟后）。
 * 不覆盖的话，用户看到「6:32:07」却只听到 3:47；服务端也会拿它判定「试听片段」，
 * 弹试听提示并触发一轮无谓的自动换源。
 *
 * 只在「差距明显」时覆盖：差 1~2 秒是容器/编码取整，属正常抖动，改了反而让
 * 列表时长在每次播放间跳动。
 *
 * @param {object} song     当前播放的歌曲对象（会被就地更新）
 * @param {number} real     实测时长（秒）
 * @param {number} declared 原声明时长（秒）
 */
function applyRealDuration(song, real, declared) {
  if (!song || !(real > 0)) return;
  const diff = Math.abs((declared || 0) - real);
  // 声明时长缺失，或相差超过 3 秒（也覆盖「声明 0」的情况）才覆盖
  if (declared > 0 && diff <= 3) return;
  song.duration = real;
  // 同步播放队列里的同一首（song 可能是副本）
  const key = favKey(song);
  if (Array.isArray(playlist)) {
    for (const it of playlist) {
      if (it && favKey(it) === key) it.duration = real;
    }
  }
  // 刷新当前视图里的时长显示（列表行的时长列）
  refreshVisibleDurations(song, real);
  // 刷新展开态详情面板
  const cur = typeof currentIndex === "number" ? playlist?.[currentIndex] : null;
  if (cur && favKey(cur) === key && trackDetailOpen) syncTrackDetailPanel(cur);
}

/**
 * 刷新列表里所有「同一首歌」行的时长显示。
 * 只改时长那一格，不整表重绘 —— 整表重绘会打断正在进行的点击/键盘操作。
 */
function refreshVisibleDurations(song, real) {
  const key = favKey(song);
  document.querySelectorAll("#content .song-row").forEach((row) => {
    // 按 data-key 匹配身份，不靠索引 —— 各页面的 data-i 索引空间不一致
    //（收藏页/最近播放页是各自列表，搜索页是跨分组连续编号）。
    if (row.dataset.key !== key) return;
    row.dataset.duration = String(real);
    const cell = row.querySelector(".song-duration");
    if (cell) cell.textContent = fmtTime(real);
  });
}

/**
 * 展开态歌曲详情面板：对齐桌面端 MusicInfo 的展开态
 * （大封面 + 歌名/歌手/平台 + 收藏 / 下载 / 评论 / 歌词）。
 * 面板展开时播放条整体上移，露出大封面；再点一次收起。
 */
let trackDetailOpen = false;
function syncTrackDetailPanel(song) {
  const panel = $("trackDetailPanel");
  if (!panel) return;
  if (!song) {
    $("trackDetailTitle").textContent = "未选歌曲";
    $("trackDetailSub").textContent = "--";
    $("trackDetailMeta").innerHTML = "";
    const a = $("trackDetailArt");
    if (a) { a.removeAttribute("src"); a.classList.remove("art-error"); }
    // 清空播放状态必须同步派生 UI：面板展开着却写着「未选歌曲」= 一块空白占位
    toggleTrackDetail(false);
    ["trackDetailFav", "trackDetailDownload", "trackDetailLyric", "trackDetailComment"].forEach((id) => {
      const b = $(id);
      if (b) b.disabled = true;
    });
    return;
  }
  $("trackDetailTitle").textContent = song.title || "未命名";
  $("trackDetailSub").textContent = song.artist || "未知歌手";
  const meta = [];
  if (song.platform) meta.push(`<span>${esc(song.platform)}</span>`);
  if (song.album) meta.push(`<span>${esc(song.album)}</span>`);
  if (song.duration) meta.push(`<span>${fmtTime(song.duration)}</span>`);
  $("trackDetailMeta").innerHTML = meta.join("");
  const art = $("trackDetailArt");
  if (art) {
    if (song.artwork) { art.src = escUrl(proxy(song.artwork)); art.classList.remove("art-error"); }
    else { art.removeAttribute("src"); art.classList.remove("art-error"); }
  }
  // 评论入口：只有音源支持 getMusicComments 时才可用（对齐桌面端 isSupportFeatureMethod 判定）
  const cBtn = $("trackDetailComment");
  if (cBtn) {
    const support = song && plugins.some((p) =>
      p.name === song.platform && Array.isArray(p.methods) && p.methods.includes("getMusicComments"));
    cBtn.disabled = !support;
    cBtn.title = support ? "查看评论" : "当前音源不支持评论";
  }
  const dlBtn = $("trackDetailDownload");
  if (dlBtn) { dlBtn.style.display = song._local ? "none" : ""; dlBtn.disabled = false; }
  const lyBtn = $("trackDetailLyric");
  if (lyBtn) lyBtn.disabled = false;
}
function toggleTrackDetail(force) {
  const panel = $("trackDetailPanel");
  if (!panel) return;
  const open = typeof force === "boolean" ? force : !trackDetailOpen;
  // 没有当前歌时展开只会看到「未选歌曲」的空白面板
  if (open && !currentSong) return;
  trackDetailOpen = open;
  panel.hidden = !open;
  const btn = $("trackDetailToggle");
  if (btn) {
    btn.textContent = open ? "⌄" : "⌃";
    btn.setAttribute("aria-expanded", String(open));
    btn.title = open ? "收起歌曲详情" : "展开歌曲详情";
    btn.setAttribute("aria-label", open ? "收起歌曲详情" : "展开歌曲详情");
  }
  // 展开后要重算播放条高度（内容区与进度条位置依赖它）
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
}

/**
 * 播放键状态机：对齐桌面端 PlayerState（None / Playing / Paused / Buffering）。
 * 之前只有 loading / paused 两个维度，缓冲中（waiting）与解析中（loading）
 * 都显示「◌」，用户分不清是还在解析还是网络卡住了。
 */
let playerState = "none"; // none | loading | buffering | playing | paused | error
function syncPlayBtn() {
  const btn = $("playBtn");
  if (!btn) return;
  const loading = btn.classList.contains("loading");
  const paused = audio.paused;
  const label = playerState === "buffering" ? "缓冲中"
    : loading ? "正在解析音源"
    : playerState === "error" ? "播放失败，重试"
    : paused ? "播放" : "暂停";
  const icon = playerState === "buffering" ? "◍"
    : loading || playerState === "error" ? "◌"
    : paused ? "▶" : "⏸";
  if (btn.textContent !== icon) btn.textContent = icon;
  btn.setAttribute("aria-label", label);
  btn.title = playerState === "buffering" ? "缓冲中..."
    : loading ? "正在解析音源..."
    : playerState === "error" ? "播放失败，点击重试 (空格)"
    : paused ? "播放 (空格)" : "暂停 (空格)";
  btn.setAttribute("data-state", playerState);
  broadcastDesktopLyric(true); // 播放/暂停状态必须立即同步到歌词窗口
}
/** 播放加载态：给播放键加旋转动画，避免用户以为卡住 */
function setPlayLoading(on) {
  const btn = $("playBtn");
  if (!btn) return;
  btn.classList.toggle("loading", on);
  if (on) playerState = "loading";
  else if (playerState === "loading") playerState = audio.paused ? "paused" : "playing";
  syncPlayBtn();
}

/** 播放失败：明确原因 + 引导换源，而不是一闪而过的 toast */
function showPlayError(msg) {
  toast(msg, "error");
  playerState = "error";
  syncPlayBtn();
  const badge = $("trialBadge");
  if (badge) {
    const token = playToken; // 4 秒内切歌则放弃隐藏，避免误隐藏新歌的徽标
    badge.textContent = "播放失败";
    badge.style.display = "inline-block";
    setTimeout(() => {
      if (token !== playToken) return;
      const b = $("trialBadge");
      if (b && !b.dataset.sticky) b.style.display = "none";
    }, 4000);
  }
}

/** 设置试听/换源面板的标题文案：试听与播放失败是两种场景，写死在 HTML 会自相矛盾 */
function setTrialPanelTitle(kind) {
  const badge = $("trialPanelBadge");
  const title = $("trialPanelTitle");
  if (badge && title) {
    if (kind === "failed") {
      badge.textContent = "播放失败";
      title.textContent = "当前音源无法播放，正在寻找其他音源";
    } else {
      badge.textContent = "试听片段";
      title.textContent = "当前音源只提供约 30 秒片段，不是完整歌曲";
    }
  }
}

/** 试听片段或播放失败时，异步搜索其他音源的完整版。forceOpen=true 时自动打开换源面板 */
async function findAlternatives(song, token, forceOpen = false) {
  if (!song) return; // playlist 被替换后旧索引可能已越界，避免访问 song.title 抛错
  const seq = ++altSearchSeq;
  try {
    // 换源候选带 10 分钟本地缓存：同一首歌重试不再反复扫全部音源
    const r = await api("/api/url-alt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: song.title, artist: song.artist, platform: song.platform, quality: $("quality").value }),
    });
    if (token !== playToken || seq !== altSearchSeq) return;
    // 元素也要校验：一个缺 song / url 的坏候选会让下面 c.song.title 的 .map 抛错，
    // 连累同批所有好候选都显示不出来（与 safeItems 同一个坑）。
    const all = (r.data || []).filter((c) => c && typeof c === "object" && c.url && c.platform
      && c.song && typeof c.song === "object");
    // 过滤掉已试失败的候选：否则自动换源会反复选中同一个坏源，形成死循环
    const fresh = all.filter((c) => !failedAltUrls.has(c.url));
    // 用户手动选中的候选要保留高亮位置，不能因为重建列表就跳回第 1 项
    const curUrl = altIndex >= 0 && altSources[altIndex] ? altSources[altIndex].url : "";
    altSources = fresh;
    const keepIndex = curUrl ? altSources.findIndex((c) => c.url === curUrl) : -1;
    altIndex = keepIndex;
    if (altSources.length) {
      $("altBtn").style.display = "inline-block";
      $("trialPanelSub").textContent = `找到 ${altSources.length} 个完整版候选（可能是翻唱或现场版，点选即切换）：`;
      if (forceOpen) {
        // 当前音源失败：直接打开歌词面板并把候选推到用户面前
        $("trialPanel").style.display = "block";
        $("trialBadge").textContent = "已自动换源";
        $("trialBadge").style.display = "inline-block";
        openLyricIfNotDismissed();
      }
      $("altList").innerHTML = altSources
        .map((c, i) => `<button class="alt-item${i === altIndex ? " active" : ""}" data-i="${i}"><span class="alt-item-platform">${esc(c.platform)}</span><span class="alt-item-title">${esc(c.song.title)}</span><span class="alt-item-artist">${esc(c.song.artist || "")}</span></button>`)
        .join("");
      $("altReset").style.display = originalSource ? "block" : "none";
      $("altList").querySelectorAll(".alt-item").forEach((btn) => {
        btn.onclick = () => switchAltSource(Number(btn.dataset.i));
      });
      syncAltUi();
      if (forceOpen) {
        // 自动切到第一个候选播放，用户无需手动点（已在播某个候选时不要打断）
        if (altIndex < 0) {
          toast(`当前音源失败，已自动切换到 ${altSources[0].platform}`);
          switchAltSource(0);
        }
      } else {
        toast(`找到 ${altSources.length} 个完整版候选，可在歌词面板中直接点选`);
      }
    } else {
      // 无可用候选：隐藏换源按钮，避免留一个点了没反应的死按钮
      $("altBtn").style.display = "none";
      $("altReset").style.display = "none";
      $("altList").innerHTML = "";
      $("trialPanelSub").textContent = "其他音源暂无完整版，该平台可能需要 VIP 才能听全曲。";
      toast("其他音源暂无完整版，该平台可能需 VIP 才可听全曲", "error");
    }
  } catch (e) {
    if (token === playToken && seq === altSearchSeq) toast("换源搜索失败：" + e.message, "error");
  }
}

/** 同步换源相关的 UI（按钮文案 + 列表高亮）：文案必须由 altIndex 单一来源推导，避免三处各写一份 */
function syncAltUi() {
  $("altList").querySelectorAll(".alt-item").forEach((el, i) => el.classList.toggle("active", i === altIndex));
  $("altBtn").textContent = altIndex === -1
    ? `换源 (${altSources.length})`
    : `候选 ${altIndex + 1}/${altSources.length}`;
}

/** 切换音源：传索引切到指定候选；不传则在候选与原音源间循环 */
function switchAltSource(index) {
  if (!altSources.length) return;
  if (index === undefined) {
    altIndex++;
    if (altIndex >= altSources.length) altIndex = -1; // 回到原音源
  } else {
    altIndex = index;
  }
  // 先确认目标源存在，再递增 playToken。否则「原音源不可用 / 候选越界」的 early return
  // 会递增令牌却不调用 setAudioSource，audioSrcToken 与 playToken 失配，
  // 当前音频的真实 onerror 被守卫吞掉 —— 用户点切源失败却看不到任何错误提示。
  const target = altIndex === -1 ? originalSource : altSources[altIndex];
  if (!target) {
    if (altIndex === -1) toast("原音源不可用，无法切回", "error");
    altIndex = -1;
    syncAltUi(); // 高亮/文案与实际状态一致，别停在已失效的候选上
    return;
  }
  const token = ++playToken;
  // 候选源若偶发失效，onerror 不应再用原歌曲/原平台重解析（会把用户切好的源悄悄换回去）
  playRetryDone = true;
  let deferred = false;
  if (altIndex === -1) {
    // 切回原音源：歌曲身份必须一起还原。
    // 只换音频不还原的话，界面/收藏/最近播放会一直停在候选版 ——
    // 用户听着原音源的试听片段，点 ♥ 收藏的却是刚才那首翻唱/现场版。
    const back = originalSongBeforeAlt;
    if (back) {
      if (currentIndex >= 0 && currentIndex < playlist.length) {
        playlist[currentIndex] = back;
        window.__songs = playlist;
      }
      currentSong = back;
      applyTrackMeta(back);
      refreshCurrentRow();
      updateFavBtn();
    }
    originalSongBeforeAlt = null;
    deferred = setAudioSource(target.url, target.headers.Referer || "https://music.163.com/");
    const cur = back || playlist[currentIndex];
    $("trackArtist").textContent = `${cur?.artist || ""} — ${cur?.platform || ""}（试听）`;
    activeAlt = null;
    // 歌词跟着切回原歌：留在候选版的歌词会与在播音频对不上
    if (back) loadLyric(back, token);
    toast("已切回原音源（试听片段）");
  } else {
    const c = target;
    // 第一次离开原音源时记下原歌快照，供「切回原音源」还原（切歌时已清空）
    if (!originalSongBeforeAlt && currentIndex >= 0 && playlist[currentIndex]) {
      originalSongBeforeAlt = { ...playlist[currentIndex] };
    }
    const ref = (c.headers && c.headers.Referer) || (/\.m3u8/i.test(c.url) ? "https://www.missevan.com/" : "https://www.bilibili.com/");
    deferred = setAudioSource(c.url, ref);
    $("trackArtist").textContent = `${c.song.artist || ""} — ${c.platform}（完整版）`;
    // 候选 title 可能缺失（上游数据损坏）→ slice 会抛 TypeError，
    // 中断后面的 activeAlt 赋值 / syncAltUi / 歌词加载，界面状态与实际播放源脱节。
    toast(`已切换：${c.platform} · ${String(c.song.title || "未知歌曲").slice(0, 20)}`);
    // 自动模式：换源成功的音源标记为可用并纳入，完成自动切换闭环
    markSourceOk(c.platform);
    // 记录当前生效源：切音质时据此恢复，避免被悄悄切回原试听源
    // song.platform 可能缺失（旧版服务端缓存的候选没有该字段），
    // 缺失时用候选所属平台补齐，否则切音质会请求 platform=undefined 而失败。
    activeAlt = {
      platform: c.platform,
      song: { ...c.song, platform: c.song.platform || c.platform },
      index: altIndex,
    };
    // 换源成功后必须把 playlist 里当前这一行换成新音源的版本。
    // 否则：列表显示的还是原平台/原歌（用户看到「网易云」实际在放「B 站」），
    // 点收藏存的是原歌、播的是换源后的歌 —— 收藏与播放对不上；
    // 「最近播放」记的也是原平台，下次按记录找歌会找不到。
    const altSong = { ...c.song, platform: c.song.platform || c.platform };
    if (currentIndex >= 0 && currentIndex < playlist.length) {
      playlist[currentIndex] = altSong;
      window.__songs = playlist;
      currentSong = altSong;
      // 标题/封面/平台/详情面板跟着候选版走：只改歌手行会让「播着 B、显示 A」
      applyTrackMeta(altSong);
      // 重绘列表行，让平台名/标题与实际播放源一致
      refreshCurrentRow();
      // 播放条 ♥ 也要跟着换：它读的是 playlist[currentIndex]，
      // 不同步会出现「B 未收藏却显示已收藏」，点一下反而把 B 收藏了
      updateFavBtn();
    }
    // 换源后加载该平台的歌词，避免面板里留着上一首歌的歌词
    loadLyric(altSong, token);
  }
  syncAltUi();
  if (!deferred) safePlay();
  syncPlayBtn();
}
$("altBtn").onclick = () => switchAltSource();
$("altReset").onclick = () => switchAltSource(-1);

// ── 播放模式 / 倍速 / 队列：事件绑定 ─────────────────────────
syncRepeatBtn();
setPlaybackRate(playbackRate); // 同步 audio.playbackRate 与按钮文案（刷新后恢复）
$("repeatBtn").onclick = cycleRepeatMode;
// 常用倍速档：对齐桌面端 SpeedBtn 点击图标在 1x 与常用档之间切换的行为。
const COMMON_SPEEDS = [1, 1.25, 1.5, 2];
function cycleSpeed() {
  // 从当前值往后找下一个常用档，走到末尾回到 1x
  const i = COMMON_SPEEDS.findIndex((s) => s > playbackRate + 0.001);
  setPlaybackRate(i === -1 ? COMMON_SPEEDS[0] : COMMON_SPEEDS[i]);
  toast(`播放速度 ${playbackRate.toFixed(2)}x`);
}
function showSpeedBubble(show) {
  const bubble = $("speedBubble");
  if (!bubble) return;
  bubble.style.display = show ? "flex" : "none";
  if (show && $("speedValue")) $("speedValue").textContent = playbackRate.toFixed(2) + "x";
}
/** 常用倍速快捷按钮：桌面端没有这一排，但滑块精调太慢，给几个高频档一点 */
function renderSpeedPresets() {
  const box = $("speedPresets");
  if (!box) return;
  box.innerHTML = COMMON_SPEEDS.map((s) =>
    `<button class="speed-preset${Math.abs(playbackRate - s) < 0.001 ? " active" : ""}" data-speed="${s}" title="${s.toFixed(2)}x">${s}x</button>`).join("");
  box.querySelectorAll(".speed-preset").forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); setPlaybackRate(Number(b.dataset.speed)); };
  });
}
$("speedBtn").onclick = (e) => {
  e.stopPropagation();
  // 点击图标 = 切到下一档倍速（对齐桌面端 SpeedBtn）；同时让气泡可见，
  // 用户能立刻看到新倍速并用滑块精调。触屏没有 hover，靠这一步打开气泡。
  cycleSpeed();
  showSpeedBubble(true);
};
$("speedRange").oninput = (e) => setPlaybackRate(Number(e.target.value));
$("speedReset").onclick = () => setPlaybackRate(1);
renderSpeedPresets();
// 悬停显示气泡：对齐桌面端 SpeedBtn 的 onMouseOver/onMouseOut
$("speedWrap") && $("speedWrap").addEventListener("mouseenter", () => showSpeedBubble(true));
$("speedWrap") && $("speedWrap").addEventListener("mouseleave", () => showSpeedBubble(false));
document.addEventListener("click", (e) => {
  if (!e.target.closest(".speed-wrap")) showSpeedBubble(false);
});
$("queueBtn").onclick = () => toggleQueuePanel();
$("queueClose").onclick = closeQueue;
$("queueScrim").onclick = closeQueue;
// 队列全选 / 批量操作（对齐桌面端 PlayList 的 Ctrl+A 与多选操作）
$("queueSelectAll").onclick = () => {
  if (!playlist.length) return toast("播放队列是空的");
  if (queueSelection.size === playlist.length) { clearQueueSelection(); applyQueueSelection(); return; }
  queueSelection = new Set(playlist.map((_, i) => i));
  applyQueueSelection();
};
$("queueBatchClear").onclick = () => { clearQueueSelection(); applyQueueSelection(); };
$("queueBatchNext").onclick = () => {
  const items = selectedQueueSongs();
  if (!items.length) return;
  // 已在队列里的歌再「下一首播放」会重复插入：先剔除同一首（按 favKey 比较）
  const inQueue = new Set(playlist.map((s) => favKey(s)));
  const fresh = items.filter((s) => !inQueue.has(favKey(s)));
  if (!fresh.length) return toast("所选歌曲已在队列中");
  addToQueue(fresh);
  clearQueueSelection();
  applyQueueSelection();
};
$("queueBatchRemove").onclick = () => {
  const idx = [...queueSelection].filter((i) => i >= 0 && i < playlist.length).sort((a, b) => b - a);
  if (!idx.length) return;
  // 从后往前删，否则删前面的会让后面的索引整体前移，删错行
  const currentRemoved = queueSelection.has(currentIndex);
  const removedBefore = idx.filter((i) => i < currentIndex).length;
  idx.forEach((i) => playlist.splice(i, 1));
  window.__songs = playlist;
  // 与单条移除保持一致：当前播歌被删掉时不打断播放，也不把高亮挪到相邻的歌上。
  // 之前只在 currentIndex 越界时才修正，删中间的当前歌会让高亮静默跳到下一首。
  if (currentRemoved || !playlist.length) currentIndex = -1;
  else currentIndex -= removedBefore;
  // 历史按旧队列索引记录：删掉的条目要丢弃，后面的条目整体前移。
  // 列表行多选同样指向这份数组，一起迁移（clearQueueSelection 只清队列侧）。
  const removedSet = new Set(idx);
  remapSelectionStates((i) => (removedSet.has(i) ? -1 : i - idx.filter((r) => r < i).length));
  renderQueue();
  toast(`已移出 ${idx.length} 首`);
};
$("queueClear").onclick = () => {
  if (!playlist.length) return toast("播放队列已经是空的");
  audio.pause();
  stopMse();
  stopHls();
  audio.removeAttribute("src");
  try { audio.load(); } catch { /* 浏览器拒绝时忽略，src 已移除 */ }
  playlist = [];
  window.__songs = [];
  currentIndex = -1;
  currentSong = null;
  shuffleHistory = [];
  clearQueueSelection();
  // 列表行多选也指向这份队列，队列清空后旧锚点不能再留着
  clearRowSelection();
  resetPlayerUI();
  renderQueue();
  toast("播放队列已清空");
};
$("queueList").onclick = (e) => {
  const rm = e.target.closest("[data-remove]");
  if (rm) { e.stopPropagation(); removeFromQueue(Number(rm.dataset.remove)); return; }
  const row = e.target.closest(".queue-row");
  if (!row) return;
  const i = Number(row.dataset.i);
  // 修饰键点击只改选中态，不切歌（对齐桌面端 MusicList 的 Ctrl/Shift 语义）
  if (e.ctrlKey || e.metaKey || e.shiftKey) {
    e.preventDefault();
    updateQueueSelection(i, e);
    return;
  }
  clearQueueSelection();
  applyQueueSelection();
  playIndex(i);
};
$("queueList").addEventListener("contextmenu", (e) => {
  const row = e.target.closest(".queue-row");
  if (!row) return;
  e.preventDefault();
  showContextMenu(e.clientX, e.clientY, playlist[+row.dataset.i]);
});
$("queueList").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (e.target.closest(".q-remove")) return; // 让按钮走原生 click
  const row = e.target.closest(".queue-row");
  if (!row) return;
  const i = Number(row.dataset.i);
  if (e.ctrlKey || e.metaKey || e.shiftKey) {
    e.preventDefault();
    updateQueueSelection(i, e);
    return;
  }
  e.preventDefault();
  playIndex(i);
});

// ── 右键菜单 / 歌曲详情：事件绑定 ───────────────────────────
$("ctxMenu").addEventListener("click", (e) => {
  const item = e.target.closest(".ctx-item");
  if (!item) return;
  const action = item.dataset.action;
  // 父项（子菜单入口）要先处理：它不能走「点击即关闭菜单」的通用路径，
  // 否则菜单会当场消失，键盘用户激活父项毫无反应。
  if (action === "sheet-sub") {
    const parent = item;
    ctxShowSubMenu(parent, window.__ctxSheetItems || []);
    parent.setAttribute("aria-expanded", "true");
    const first = $("ctxSubMenu").querySelector(".ctx-item");
    if (first) first.focus();
    return;
  }
  const song = ctxSong;
  const extra = ctxExtra;
  const batch = ctxSongs.slice();
  hideContextMenu();
  if (action.startsWith("batch:")) {
    if (action === "batch:clear") { clearRowSelection(); applyRowSelection(); return; }
    if (!batch.length) return;
    if (action === "batch:next") addToQueue(batch);
    else if (action === "batch:sheet") openAddToSheet(batch);
    else if (action === "batch:download") {
      // 一次性入队（串行执行），不再 forEach 并发 ——
      // 并发会一次性打 N 个 /api/url，撞服务端限流（40 次/秒）导致一批里几首失败。
      const targets = batch.filter((s) => !s._local);
      const n = enqueueDownloads(targets);
      if (n) toast(`已加入下载队列（${n} 首）`);
      else toast("选中的歌曲都已在本地，无法下载", "error");
    }
    return;
  }
  if (!song) return;
  if (action.startsWith("custom:")) {
    const hit = extra.find((x) => x.action === action);
    if (hit && hit.onClick) hit.onClick(song);
    return;
  }
  if (action === "next") addToQueue(song);
  else if (action === "fav") toggleFavorite(song);
  else if (action === "sheet") openAddToSheet(song);
  else if (action === "detail") showSongDetail(song);
  else if (action === "download") downloadSong(song);
  else if (action === "search") {
    if (currentView !== "search") switchView("search");
    $("searchInput").value = song.title || "";
    doSearch();
  } else if (action === "copy") {
    const text = `${song.title || "未命名"} - ${song.artist || "未知歌手"}${song.album ? " (" + song.album + ")" : ""} [${song.platform || ""}]`;
    try {
      navigator.clipboard.writeText(text).then(() => toast("已复制歌曲信息"), () => toast("复制失败"));
    } catch { toast("当前环境不支持复制"); }
  }
});
$("ctxMenu").addEventListener("keydown", (e) => {
  const items = [...$("ctxMenu").querySelectorAll(".ctx-item")];
  if (!items.length) return;
  const idx = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); items[(idx + 1) % items.length].focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); items[(idx - 1 + items.length) % items.length].focus(); }
  else if (e.key === "Escape") { e.preventDefault(); hideContextMenu(); }
  else if (e.key === "ArrowRight") {
    // 进入子菜单（对齐桌面端 subMenu 的键盘可达）
    const el = document.activeElement;
    if (el && el.classList.contains("ctx-item-parent")) {
      e.preventDefault();
      const sub = $("ctxSubMenu");
      // 子菜单原本只在 hover 时展开，纯键盘用户聚焦父项后按 → 什么都不会发生。
      // 键盘路径下主动展开一次，再聚焦首项。
      if (sub && sub.style.display === "none") {
        ctxShowSubMenu(el, window.__ctxSheetItems || []);
        el.setAttribute("aria-expanded", "true");
      }
      if (sub && sub.style.display !== "none") {
        const first = sub.querySelector(".ctx-item");
        if (first) first.focus();
      }
    }
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    ctxHideSubMenu();
    const parent = $("ctxMenu").querySelector(".ctx-item-parent");
    if (parent) parent.focus();
  }
});
// 子菜单：父项悬停/聚焦展开
$("ctxMenu").addEventListener("mouseover", (e) => {
  const parent = e.target.closest && e.target.closest(".ctx-item-parent");
  if (!parent) return;
  const items = window.__ctxSheetItems || [];
  ctxShowSubMenu(parent, items);
  parent.setAttribute("aria-expanded", "true");
});
$("ctxMenu").addEventListener("mouseout", (e) => {
  const parent = e.target.closest && e.target.closest(".ctx-item-parent");
  if (!parent) return;
  // 移到子菜单里不算离开
  if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("#ctxSubMenu")) return;
  ctxHideSubMenu();
  parent.setAttribute("aria-expanded", "false");
});
$("ctxSubMenu").addEventListener("mouseover", (e) => {
  const parent = $("ctxMenu").querySelector(".ctx-item-parent");
  if (parent) parent.setAttribute("aria-expanded", "true");
});
$("ctxSubMenu").addEventListener("mouseout", (e) => {
  if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("#ctxSubMenu")) return;
  ctxHideSubMenu();
  const parent = $("ctxMenu").querySelector(".ctx-item-parent");
  if (parent) parent.setAttribute("aria-expanded", "false");
});
$("ctxSubMenu").addEventListener("click", (e) => {
  const item = e.target.closest(".ctx-item");
  if (!item) return;
  const meta = (window.__ctxSheetItems || [])[Number(item.dataset.sub)];
  if (!meta) return;
  const song = ctxSong; // hideContextMenu 会清空 ctxSong，必须先取
  hideContextMenu();
  if (meta.openPicker) {
    if (song) openAddToSheet(song);
    return;
  }
  if (song) addSongsToSheet(meta.sheetId, [song]);
});
$("ctxSubMenu").addEventListener("keydown", (e) => {
  const items = [...$("ctxSubMenu").querySelectorAll(".ctx-item")];
  if (!items.length) return;
  const idx = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); items[(idx + 1) % items.length].focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); items[(idx - 1 + items.length) % items.length].focus(); }
  else if (e.key === "Escape" || e.key === "ArrowLeft") {
    e.preventDefault();
    ctxHideSubMenu();
    const parent = $("ctxMenu").querySelector(".ctx-item-parent");
    if (parent) parent.focus();
  }
});
document.addEventListener("click", (e) => {
  if (e.target.closest && !e.target.closest("#ctxMenu") && !e.target.closest("#ctxSubMenu")) hideContextMenu();
});
$("detailClose").onclick = closeSongDetail;
$("detailBackdrop").onclick = (e) => { if (e.target === $("detailBackdrop")) closeSongDetail(); };
$("detailFav").onclick = () => {
  if (!detailSong) return;
  toggleFavorite(detailSong);
  const fav = favorites.some((f) => favKey(f) === favKey(detailSong));
  $("detailFav").textContent = fav ? "♥ 已收藏" : "♡ 收藏";
};
function playDetailSong(openLyricPanel) {
  const song = detailSong;
  if (!song) return;
  closeSongDetail();
  const idx = playlist.findIndex((s) => sameSong(s, song));
  if (idx >= 0) playIndex(idx);
  else { setCurrentList([song]); playIndex(0); }
  if (openLyricPanel) openLyricIfNotDismissed();
}
$("detailPlay").onclick = () => playDetailSong(false);
$("detailLyric").onclick = () => playDetailSong(true);
$("detailNext").onclick = () => { if (detailSong) { addToQueue(detailSong); closeSongDetail(); } };
$("detailDownload").onclick = () => { if (detailSong) { const s = detailSong; closeSongDetail(); downloadSong(s); } };

// ── 关联歌词（对齐桌面端 core/link-lyric）────────────────────
// 语义：主歌 → 来源歌。播放主歌时若自身无歌词，改用来源歌的歌词。
// 桌面端把映射写进 IndexedDB 的 musicStore；web 没有曲库表，存 localStorage。
const LINK_LYRIC_KEY = "mf_linked_lyrics";
let linkedLyrics = loadJSON(LINK_LYRIC_KEY, {});
// 这份映射是「整对象写回」的，多标签页下各自持有一份启动时的快照：
// 写前不重读，后写的一方会把另一个标签页刚建立的映射整份抹掉（磁盘上永久丢失）。
// 所以每个写入口都先 reloadLinkedLyrics() 合并磁盘现状，再做局部修改。
function reloadLinkedLyrics() {
  const fresh = loadJSON(LINK_LYRIC_KEY, {});
  linkedLyrics = (fresh && typeof fresh === "object" && !Array.isArray(fresh)) ? fresh : {};
  return linkedLyrics;
}
// 坏数据自愈：loadJSON 对 "null" / 数组会原样返回，后续 linkedLyrics[key] = ... 会直接抛 TypeError。
// 缓存层同样要求「读时校验形状，坏数据能自愈」，这里照同一原则处理。
if (!linkedLyrics || typeof linkedLyrics !== "object" || Array.isArray(linkedLyrics)) {
  linkedLyrics = {};
  try { localStorage.removeItem(LINK_LYRIC_KEY); } catch { /* 隐私模式忽略 */ }
}
function linkedLyricOf(song) {
  if (!song) return null;
  const v = linkedLyrics[favKey(song)];
  return v && typeof v === "object" && v.platform && v.id !== undefined ? v : null;
}
function setLinkedLyric(song, source) {
  if (!song || !source) return false;
  reloadLinkedLyrics(); // 先合并另一个标签页的写入，否则整份回写会抹掉它们
  const key = favKey(song);
  // 写失败必须恢复到「操作前」的状态，而不是简单 delete：
  // 若这首歌原本就有关联来源，delete 会让内存先丢旧映射，下一次别的关联成功写入时
  // 整份对象被写回，旧映射就被永久抹掉（磁盘上的旧值再也回不来）。
  const hadOld = Object.prototype.hasOwnProperty.call(linkedLyrics, key);
  const old = linkedLyrics[key];
  // 只存最小集：搜索结果带一堆运行时字段，全量存会撑爆 localStorage
  linkedLyrics[key] = {
    platform: source.platform, id: source.id, title: source.title || "",
    artist: source.artist || "", album: source.album || "", artwork: source.artwork || "",
  };
  if (!saveJSON(LINK_LYRIC_KEY, linkedLyrics)) {
    if (hadOld) linkedLyrics[key] = old;
    else delete linkedLyrics[key];
    return false;
  }
  // 正在播的就是主歌时立即重取歌词（对齐桌面端 fetchCurrentLyric(true)）
  if (currentSong && sameSong(currentSong, song)) loadLyric(song, playToken);
  return true;
}
function unlinkLyric(song) {
  if (!song) return false;
  reloadLinkedLyrics(); // 同上：删除也是整对象回写
  const key = favKey(song);
  if (!(key in linkedLyrics)) return false;
  const old = linkedLyrics[key];
  delete linkedLyrics[key];
  if (!saveJSON(LINK_LYRIC_KEY, linkedLyrics)) {
    linkedLyrics[key] = old; // 写失败回滚，别让内存与存储不一致（与 setLinkedLyric 对称）
    return false;
  }
  if (currentSong && sameSong(currentSong, song)) loadLyric(song, playToken);
  return true;
}
let lyricLinkSong = null;
let lyricSearchSeq = 0; // 关联来源搜索的竞态序号：旧的慢搜索回来时不能覆盖新的结果
function openLyricLink(song) {
  if (!song) return;
  if (song._local) return toast("本地音乐不支持关联歌词", "error");
  lyricLinkSong = song;
  $("lyricLinkSub").textContent = `为「${song.title || "未命名"}」选择歌词来源`;
  const linked = linkedLyricOf(song);
  $("lyricLinkUnlinkWrap").style.display = linked ? "flex" : "none";
  $("lyricLinkInput").value = "";
  $("lyricLinkList").innerHTML = "";
  openDialog($("lyricLinkBackdrop"), $("lyricLinkInput"));
}
function closeLyricLink() { closeDialog($("lyricLinkBackdrop")); lyricLinkSong = null; }
async function searchLyricSource() {
  const kw = $("lyricLinkInput").value.trim();
  if (!kw) return toast("请输入歌名或歌手");
  const seq = ++lyricSearchSeq;
  const box = $("lyricLinkList");
  box.innerHTML = `<div class="loading">搜索中...</div>`;
  try {
    const r = await api(`/api/search?keyword=${encodeURIComponent(kw)}&type=music&page=1`);
    if (seq !== lyricSearchSeq) return; // 已有更新的搜索，丢弃这次旧结果（含 _items）
    const groups = r.data || [];
    const items = groups.flatMap((g) => (g.data || []).map((s) => ({ ...s, platform: g.platform || s.platform })));
    if (!items.length) { box.innerHTML = `<div class="loading">没有找到相关歌曲</div>`; return; }
    box.innerHTML = items.slice(0, 20).map((s, i) =>
      `<button class="picker-item" data-i="${i}"><span>${esc(s.title || "未命名")}</span><span class="p-count">${esc(s.artist || "未知歌手")} · ${esc(s.platform || "")}</span></button>`
    ).join("");
    box._items = items.slice(0, 20);
  } catch (e) {
    if (seq !== lyricSearchSeq) return;
    box.innerHTML = "";
    toast("搜索失败：" + e.message, "error");
  }
}
$("detailLinkLyric").onclick = () => { const s = detailSong; closeSongDetail(); openLyricLink(s); };
$("lyricLinkClose").onclick = closeLyricLink;
$("lyricLinkBackdrop").onclick = (e) => { if (e.target === $("lyricLinkBackdrop")) closeLyricLink(); };
$("lyricLinkSearch").onclick = searchLyricSource;
$("lyricLinkInput").addEventListener("keydown", (e) => {
  // 与搜索框同守卫：输入法选候选词时的 Enter 只是确认输入，不能提前发起来源搜索
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Enter") searchLyricSource();
});
$("lyricLinkList").onclick = (e) => {
  const btn = e.target.closest(".picker-item");
  if (!btn || !lyricLinkSong) return;
  const src = ($("lyricLinkList")._items || [])[Number(btn.dataset.i)];
  if (!src) return;
  if (setLinkedLyric(lyricLinkSong, src)) {
    toast(`已将「${src.title || "该歌曲"}」的歌词关联到当前歌曲`);
    closeLyricLink();
  } else toast("关联保存失败，请检查浏览器存储", "error");
};
$("lyricLinkUnlink").onclick = () => {
  if (unlinkLyric(lyricLinkSong)) { toast("已解除歌词关联"); closeLyricLink(); }
  else toast("解除失败", "error");
};

// ── 侧栏歌单树 / 添加到歌单选择器：事件绑定 ──────────────────
function openSheetItem(el) {
  const id = el.dataset.sheet;
  if (id) renderSheetView(id);
}
function openStarItem(el) {
  const key = el.dataset.star;
  if (key) openStarredSheet(key);
}
for (const [boxId, handler] of [["sheetList", openSheetItem], ["starredList", openStarItem]]) {
  const box = $(boxId);
  if (!box) continue;
  box.addEventListener("click", (e) => {
    const item = e.target.closest(".tree-item");
    if (item) handler(item);
  });
  box.addEventListener("keydown", (e) => {
    const item = e.target.closest(".tree-item");
    if (!item) return;
    if (e.key === "Enter" || e.code === "Space") {
      e.preventDefault();
      // 不冒泡：全局的空格是播放/暂停，树上按空格会「打开歌单 + 开始播放」
      e.stopPropagation();
      handler(item);
      return;
    }
    // 上下键在树内移动：树项是 role=button 的 div，
    // 键盘用户只能靠一个个 Tab 走，歌单多了根本到不了后面的。
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    e.stopPropagation();
    const items = [...box.querySelectorAll(".tree-item")];
    const idx = items.indexOf(item);
    if (idx < 0 || !items.length) return;
    let next = idx;
    if (e.key === "ArrowDown") next = (idx + 1) % items.length;
    else if (e.key === "ArrowUp") next = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    const target = items[next];
    if (target) target.focus({ preventScroll: true });
  });
}
$("sheetCreateBtn").onclick = promptNewSheet;
$("pickerClose").onclick = closePicker;
$("sheetPicker").onclick = (e) => { if (e.target === $("sheetPicker")) closePicker(); };
$("pickerCreate").onclick = createAndAdd;
$("pickerNewName").onkeydown = (e) => {
  // 输入法组合态的 Enter 是选字，不是"确定创建"；否则会建出拼音半成品歌单
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Enter") { e.preventDefault(); createAndAdd(); }
};
$("pickerList").onclick = (e) => {
  const item = e.target.closest("[data-sheet]");
  if (!item) return;
  const count = pickerSongs.length;
  addSongsToSheet(item.dataset.sheet, pickerSongs);
  closePicker();
  toast(`已添加 ${count} 首到歌单`);
};

$("playBtn").onclick = () => {
  if (!audio.getAttribute("src")) return toast("请先选择歌曲");
  // 失败态下点播放 = 重试当前这首歌（对齐桌面端「重新解析」）
  if (playerState === "error") {
    playerState = "loading";
    syncPlayBtn();
    const i = currentIndex;
    if (i >= 0) { playRetryDone = false; playIndex(i); }
    return;
  }
  if (audio.paused) safePlay();
  else audio.pause();
};
// 上一首/下一首：currentIndex 为 -1（尚未选歌）时必须从第 1 首开始。
// 原来的 (currentIndex - 1 + len) % len 在 currentIndex=-1 时算出 len-2，
// 5 首列表会直接跳到倒数第二首 —— 与「下一首」的行为不一致且不符合直觉。
$("prevBtn").onclick = manualPrev;
$("nextBtn").onclick = manualNext;
audio.onplay = () => { playerState = "playing"; syncPlayBtn(); recordRecentPlay(); };
audio.onpause = () => { playerState = "paused"; syncPlayBtn(); };
// 缓冲中：网络慢时 audio 会先 waiting，用户看到的是「转圈」而不是明确文案
audio.onwaiting = () => {
  if (playerState === "playing" || playerState === "buffering") {
    playerState = "buffering";
    syncPlayBtn();
  }
};
audio.onplaying = () => {
  if (playerState === "buffering" || playerState === "loading") {
    playerState = "playing";
    syncPlayBtn();
  }
};
audio.oncanplay = () => {
  if (playerState === "buffering") { playerState = audio.paused ? "paused" : "playing"; syncPlayBtn(); }
};
// 播放结束自动下一首：currentIndex 为 -1 说明当前播放的歌已经不在列表里
// （例如用户切了搜索结果，新列表不含这首歌）—— 此时不应自动跳到新列表第一首，
// 否则用户只是搜了个别的词，歌就自己换了。
audio.onended = () => {
  if (!playlist.length || currentIndex < 0) return;
  // 竞态守卫：A 播完的瞬间用户点了 B，A 的 ended 事件仍会到达。
  // 此时 currentIndex 已是 B，若继续自动下一首 → 用户想听 B 却听到了 B 的下一首。
  // audioSrcToken 与 playToken 一致才说明「确实是当前这首自然播完」。
  if (audioSrcToken !== playToken) return;
  // 单曲循环：进度归零重播，不重新解析音源（避免每次循环都打一次 /api/url）
  if (repeatMode === "loop") {
    audio.currentTime = 0;
    safePlay();
    return;
  }
  // 随机模式：把当前这首记入历史，让「上一首」能回到刚听过的歌
  if (repeatMode === "shuffle" && currentIndex >= 0) shuffleHistory.push(currentIndex);
  playIndex(pickNextIndex());
};
audio.onloadedmetadata = () => {
  updateTime();
  // 有元数据且可播放才撤销 HLS 兜底计时器。仅 MANIFEST_PARSED 不代表分片能播
  // （DRM 流会在 FRAG_LOADING 之后才失败），过早清除等于没有兜底。
  if (audio.readyState >= 2) clearHlsWatchdog();
};
audio.ontimeupdate = () => { updateTime(); highlightLyric(audio.currentTime); };
audio.onerror = () => {
  // 注意：audio.src getter 在无 src 时会返回 document URL（非空字符串），
  // 必须用 getAttribute 判断真实属性，否则空 src 的 error 会误入重解析分支。
  if (!audio.getAttribute("src") || currentIndex < 0) return;
  // 竞态守卫：切歌后，上一首的 URL 可能还在加载，它的失败也会触发这里。
  // 但那时 currentIndex 已经指向新歌 —— 若继续往下走，等于把「上一首的失败」
  // 记到新歌头上：给完全正常的源打上失效标记（markSourceFail），
  // 之后搜索会自动把这个能用的源剔除掉。
  if (audioSrcToken !== playToken) return;
  // HLS / MSE 的错误由各自模块处理。MSE 异步加载期间尤其不能走重解析：
  // setAudioSource 会 stopMse() 移除 SourceBuffer，令进行中的 appendBuffer 抛错并误触发降级弹窗。
  if (hlsInstance || msePending || (mseUrl && !mseReady)) return;
  if (playRetryDone) {
    const plat = playlist[currentIndex]?.platform || "当前音源";
    // 自动换源尝试次数超限：说明这条链路整体不通，继续重试只会形成热循环（反复请求 /api/url-alt、
    // 反复弹 toast、把上游打满）。此时停止自动兜底，改为把候选列表摆给用户手动选。
    if (altFailTries >= ALT_MAX_TRIES) {
      // 播放失败策略（对齐桌面端 playError）：pause=停在这首，skip=跳下一首，auto=展示候选让用户手选
      if (playErrorMode === "pause") {
        audio.pause();
        showPlayError(`${plat} 无法播放，已暂停`);
        toast("播放失败，已暂停", "error");
        return;
      }
      if (playErrorMode === "skip") {
        toast("播放失败，正在跳到下一首", "error");
        manualNext();
        return;
      }
      showPlayError(`${plat} 多次播放失败，已停止自动换源，请手动选择其他音源`);
      toast("多次播放失败，请从歌词面板手动选择其他音源", "error");
      $("trialPanel").style.display = "block";
      $("trialPanelSub").textContent = "自动换源已停止（多次失败），请手动点选候选音源：";
      openLyricIfNotDismissed();
      return;
    }
    altFailTries++;
    // 正在播的正是某个换源候选：把这个候选标记为失败，避免下一轮又选中同一个坏源
    if (altIndex >= 0 && altSources[altIndex]) {
      failedAltUrls.add(altSources[altIndex].url);
      const badPlatform = altSources[altIndex].platform;
      markSourceFail(badPlatform);
      toast(`${plat} 无法播放，正在为你寻找其他音源...`, "error");
      showPlayError(`${plat} 无法播放，正在自动换源`);
      findAlternatives(playlist[currentIndex], playToken, true);
      return;
    }
    toast(`${plat} 无法播放，正在为你寻找其他音源...`, "error");
    showPlayError(`${plat} 无法播放，正在自动换源`);
    // 自动模式：该音源实测失效，下次搜索自动剔除
    markSourceFail(playlist[currentIndex]?.platform);
    // 自动在其他音源找同一首歌，找到就直接播放（真兜底）
    findAlternatives(playlist[currentIndex], playToken, true);
    return;
  }
  // 首次失败：极可能是缓存的签名 URL 过期，强制重新解析一次
  playRetryDone = true;
  toast("音频链接可能已过期，正在重新解析...");
  const i = currentIndex;
  const retryToken = playToken; // 捕获令牌：期间切歌/换源后丢弃过期结果
  const song = playlist[i];
  if (!song) return;
  resolveMediaUrl(song, { fresh: true }).then((r) => {
    if (currentIndex !== i || retryToken !== playToken || r.error || !r.url) return;
    const deferred = setAudioSource(r.url, (r.headers && r.headers.Referer) || "https://music.163.com/");
    if (!deferred) safePlay();
  }).catch(() => {
    if (retryToken !== playToken || currentIndex !== i) return;
    const plat = playlist[currentIndex]?.platform || "当前音源";
    // 重解析失败时 src 没变，不会再产生新的 audio.error 事件；若这里只弹 toast 就收手，
    // playErrorMode 的 pause/skip/auto 三种策略永远不会执行（用户只能手动点换源）。
    // 按 audio.onerror 多次失败分支同样的语义继续分发。
    if (playErrorMode === "pause") {
      audio.pause();
      showPlayError(`${plat} 无法播放，已暂停`);
      toast("播放失败，已暂停", "error");
      return;
    }
    if (playErrorMode === "skip") {
      toast("播放失败，正在跳到下一首", "error");
      manualNext();
      return;
    }
    showPlayError(`${plat} 无法播放，正在为你寻找其他音源...`);
    toast("重新解析失败，正在为你寻找其他音源...", "error");
    findAlternatives(song, retryToken, true);
  });
};
// 进度条：支持点击跳转 + 按住拖动预览，松开才真正 seek（避免拖动时反复 seek 卡顿）
let seeking = false;
let seekLastX = 0;   // 指针可能在窗口外释放，保留最后的预览位置用于提交
function updateTime() {
  // 拖动预览期间不要被 timeupdate 覆盖，否则进度条与时间会来回抖动
  if (seeking) return;
  $("timeInfo").textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(audio.duration)}`;
  const d = audio.duration;
  const playable = Number.isFinite(d) && d > 0;
  const pct = playable ? (audio.currentTime / d) * 100 : 0;
  $("progressFill").style.width = pct + "%";
  // 进度条是 role=slider，必须同步 aria 值，否则读屏用户只知道有个滑块却读不到进度。
  const wrap = $("progressWrap");
  if (wrap) {
    wrap.setAttribute("aria-valuenow", String(Math.round(pct)));
    wrap.setAttribute("aria-valuetext", `${fmtTime(audio.currentTime)} / ${fmtTime(d)}`);
    wrap.setAttribute("aria-disabled", playable ? "false" : "true");
  }
}
// 直播/电台流的 duration 是 Infinity，此时不能按比例换算（会得到 NaN，赋给 currentTime 直接抛 TypeError）
function playableDuration() {
  const d = audio.duration;
  return Number.isFinite(d) && d > 0 ? d : 0;
}
function seekAt(clientX) {
  const d = playableDuration();
  if (!d) return 0;
  const rect = $("progressWrap").getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return ratio * d;
}
/**
 * 拖拽时的时间气泡（对齐桌面端 Slider 的实时预览）。
 * 气泡跟随鼠标位置显示目标时间，用户在松手前就知道会跳到哪。
 */
function showProgressTip(clientX, time) {
  const tip = $("progressTip");
  const wrap = $("progressWrap");
  if (!tip || !wrap) return;
  tip.textContent = fmtTime(time);
  tip.hidden = false;
  const rect = wrap.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  // 用 left 百分比定位，跟随鼠标；超出边缘时贴边
  tip.style.left = (ratio * 100) + "%";
  tip.classList.toggle("tip-left", ratio < 0.12);
  tip.classList.toggle("tip-right", ratio > 0.88);
}
function hideProgressTip() {
  const tip = $("progressTip");
  if (tip) tip.hidden = true;
}
$("progressWrap").addEventListener("pointerdown", (e) => {
  const d = playableDuration();
  if (!d) return;
  seeking = true;
  seekLastX = e.clientX;
  $("progressWrap").classList.add("seeking");
  $("progressWrap").setPointerCapture(e.pointerId);
  const t = seekAt(e.clientX);
  $("progressFill").style.width = (t / d * 100) + "%";
  $("timeInfo").textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
  showProgressTip(e.clientX, t);
  // 拖拽期间暂停歌词跟随：跟着旧位置滚的歌词会让人以为播放器失灵
  pauseLyricFollow();
});
$("progressWrap").addEventListener("pointermove", (e) => {
  const d = playableDuration();
  if (!seeking || !d) return;
  seekLastX = e.clientX;
  const t = seekAt(e.clientX);
  $("progressFill").style.width = (t / d * 100) + "%";
  $("timeInfo").textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
  showProgressTip(e.clientX, t);
});
/** commit=true 提交最后预览位置；false 表示系统取消，只复位 UI */
const endSeek = (commit) => {
  if (!seeking) return;
  seeking = false;
  $("progressWrap").classList.remove("seeking");
  hideProgressTip();
  if (commit) audio.currentTime = seekAt(seekLastX);
  // 预览期间 timeupdate 被屏蔽，收尾时必须把填充条/时间/ARIA 同步回真实播放位置，
  // 否则取消或窗口外释放后会留下一个「进度停在 50% 但还在 12 秒处」的假进度条。
  updateTime();
};
$("progressWrap").addEventListener("pointerup", (e) => {
  if (!seeking) return;
  seekLastX = e.clientX;
  endSeek(true);
});
$("progressWrap").addEventListener("pointercancel", () => endSeek(false));
// 指针在窗口外释放时不会触发 pointerup，但会触发 lostpointercapture：
// 此时若仍在 seeking，用最后预览位置提交，别让拖到的位置悄悄丢失。
$("progressWrap").addEventListener("lostpointercapture", () => { if (seeking) endSeek(true); });
// 进度条键盘可达：聚焦后 ←/→ ±5 秒、Home/End 跳到首尾。
// 必须 stopPropagation —— 全局快捷键的 ←/→ 是切歌，不拦住会导致「跳进度」同时「换歌」。
$("progressWrap").addEventListener("keydown", (e) => {
  const d = playableDuration();
  if (!d) return;
  let t;
  if (e.key === "ArrowLeft" || e.key === "ArrowDown") t = audio.currentTime - 5;
  else if (e.key === "ArrowRight" || e.key === "ArrowUp") t = audio.currentTime + 5;
  else if (e.key === "Home") t = 0;
  else if (e.key === "End") t = d;
  else return;
  e.preventDefault();
  e.stopPropagation();
  audio.currentTime = Math.max(0, Math.min(d, t));
  updateTime();
});
/** 音量图标随音量变化：静音显示 🔇、小音量 🔉，让「为什么没声音」一眼可见 */
function syncVolumeIcon() {
  const icon = $("volumeIcon");
  if (!icon) return;
  const v = audio.volume;
  const text = v === 0 ? "🔇" : v < 0.35 ? "🔉" : "🔊";
  if (icon.textContent !== text) icon.textContent = text;
  const title = v === 0 ? "已静音，点击恢复" : `音量 ${Math.round(v * 100)}%`;
  icon.title = title;
  icon.setAttribute("aria-label", v === 0 ? "取消静音" : "静音");
  $("volume").title = title;
  const val = $("volumeValue");
  if (val) val.textContent = Math.round(v * 100) + "%";
  // 气泡里的竖向滑块要跟主滑块同值，否则用户看到两处音量不一致
  const br = $("volumeBubbleRange");
  if (br && Math.abs(Number(br.value) - v) > 0.005) br.value = String(v);
}
/** 静音/取消静音：对齐桌面端 VolumeBtn 的点击行为（0 → 恢复上次音量 → 0） */
let volumeBeforeMute = 0.8;
function toggleMute() {
  if (audio.volume > 0) {
    volumeBeforeMute = audio.volume;
    audio.volume = 0;
  } else {
    // 恢复用「静音前」的值，而不是固定 100%：用户上次听到的音量才是他想要的
    audio.volume = volumeBeforeMute > 0 ? volumeBeforeMute : 0.8;
  }
  $("volume").value = audio.volume;
  if (rememberVolume) saveJSON("mf_volume", audio.volume);
  syncVolumeIcon();
}
/** 统一设置音量的入口：主滑块与气泡滑块都走这里，保证持久化与图标同步 */
function setVolume(v, { remember = true } = {}) {
  const val = Math.min(1, Math.max(0, Number(v)));
  if (!Number.isFinite(val)) return;
  audio.volume = val;
  $("volume").value = val;
  // 拖动滑块恢复音量时，静音前音量也要跟着更新，否则下次点图标会跳回旧值
  if (val > 0) volumeBeforeMute = val;
  if (remember && rememberVolume) saveJSON("mf_volume", val);
  syncVolumeIcon();
}
$("volumeIcon").onclick = toggleMute;
$("volumeIcon").addEventListener("mouseenter", () => { $("volumeBubble").style.display = "flex"; });
$("volumeWrap").addEventListener("mouseleave", () => { $("volumeBubble").style.display = "none"; });
// 气泡内的竖向滑块：调音量而不是静音（桌面端气泡内 stopPropagation，不冒泡到图标）
const bubbleRange = $("volumeBubbleRange");
if (bubbleRange) {
  bubbleRange.oninput = (e) => {
    e.stopPropagation();
    setVolume(parseFloat(e.target.value));
  };
  bubbleRange.onclick = (e) => e.stopPropagation();
}
// 点气泡本体（不是滑块）不应触发图标静音
$("volumeBubble").onclick = (e) => e.stopPropagation();
$("volume").oninput = (e) => {
  setVolume(parseFloat(e.target.value));
};
// 「记住音量」开关：关闭后每次刷新都回到默认 80%。
// 用独立键而不是删掉 mf_volume —— 删掉会让"重新打开时恢复"这个行为无法还原。
let rememberVolume = loadJSON("mf_remember_volume", true) !== false;
// 音量做数值域校验：localStorage 里被写成 "abc" 或 5 时，赋值会抛 IndexSizeError，
// 而这行在顶层，异常会中断后面所有初始化（音质、歌词、快捷键、导航恢复全部失效）。
const savedVolume = Number(loadJSON("mf_volume", 0.8));
audio.volume = rememberVolume && Number.isFinite(savedVolume) ? Math.min(1, Math.max(0, savedVolume)) : 0.8;
$("volume").value = audio.volume;
syncVolumeIcon();
syncPlayBtn();
updateFavBtn(); // 初始化收藏态：未选歌时禁用并给出可读标签
// 应用持久化的歌词字号与配色（必须在顶层：面板打开前就要有正确的样式）
$("lyricPanel").style.setProperty("--lyric-font", lyricFontSize + "px");
$("lyricPanel").style.setProperty("--lyric-color", lyricColor);
$("lyricPanel").style.setProperty("--lyric-stroke", lyricStroke);
// 音质是 select 的 value：坏持久化值会让 value 变成空串，之后所有 /api/url 都收到空音质。
// 按实际 option 列表校验，既不硬编码也不依赖 QUALITY_LABELS 的声明顺序。
(() => {
  const sel = $("quality");
  const saved = loadJSON("mf_quality", "standard");
  sel.value = [...sel.options].some((o) => o.value === saved) ? saved : "standard";
})();
/**
 * 窄屏（≤460px）播放器横向空间不足，音质下拉只放得下 1~2 个字，
 * 原生 select 会把「标准」裁成「标」，用户看不懂。
 * 窄屏改用单字文案（标/高/无），宽屏恢复全称。
 * 只改 option 的显示文本，不改 value —— 所有逻辑读的都是 value。
 * QUALITY_LABELS 定义已上移到文件开头（QUALITY_ORDER 旁）。
 */
const narrowQuality = window.matchMedia("(max-width: 460px)");
function applyQualityLabels(narrow) {
  const sel = $("quality");
  for (const opt of sel.options) {
    const l = QUALITY_LABELS[opt.value];
    if (!l) continue;
    const text = narrow ? l.short : l.full;
    if (opt.textContent !== text) opt.textContent = text;
  }
  sel.title = narrow ? "音质（当前：" + (QUALITY_LABELS[sel.value]?.full || sel.value) + "）" : "音质";
}
applyQualityLabels(narrowQuality.matches);
narrowQuality.addEventListener("change", (e) => applyQualityLabels(e.matches));
$("quality").onchange = () => {
  saveJSON("mf_quality", $("quality").value);
  if (currentIndex < 0) return;
  // 用户若已手动切到某个换源候选，切音质不能把他悄悄切回原平台的 30 秒试听：
  // 直接按候选平台 + 新音质重新解析。
  if (activeAlt && activeAlt.song) {
    const keep = activeAlt;
    activeAlt = null;
    playIndex(currentIndex, { song: keep.song, platform: keep.platform, keepAlt: true });
    return;
  }
  playIndex(currentIndex);
};

// ── 桌面歌词（独立窗口，BroadcastChannel 跨窗口同步）───────────────
// 对齐桌面端 renderer-lrc：浏览器做不了无边框置顶窗口，改用 popup + 透明页面。
// 主窗口负责广播歌曲/歌词/高亮/播放态；歌词窗口只回传控制命令，避免双向状态互相覆盖。
function desktopLyricState() {
  return {
    type: "state", from: MINI_TAB_ID,
    title: currentSong ? currentSong.title : "",
    artist: currentSong ? currentSong.artist : "",
    lines: lrcLines.map((l) => ({ time: l.time, content: l.content })),
    active: lastLyric,
    playing: !!audio && !audio.paused,
  };
}
/** force=true 用于切歌/歌词/播放态变化；进度类更新走 200ms 节流，别把每行 DOM 都推一遍 */
function broadcastDesktopLyric(force) {
  // 迷你播放器与桌面歌词共享同一批触发时机（切歌/播放态/歌词行/进度），
  // 在这里顺带推送，避免在每个调用点重复写一遍；broadcastMini 是函数声明，提升后此处可安全调用。
  broadcastMini(force);
  if (!dlChannel) return;
  const push = () => { try { dlChannel.postMessage(desktopLyricState()); } catch { /* 窗口已关 */ } };
  if (force) { clearTimeout(dlTimer); dlTimer = 0; push(); return; }
  if (dlTimer) return;
  dlTimer = setTimeout(() => { dlTimer = 0; push(); }, 200);
}
function openDesktopLyric() {
  if (dlWindow && !dlWindow.closed) { dlWindow.focus(); broadcastDesktopLyric(true); return; }
  const features = "width=760,height=130,menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=yes";
  dlWindow = window.open("/api/lyric-window?from=" + encodeURIComponent(MINI_TAB_ID), "musicfree_desktop_lyric", features);
  if (!dlWindow) return toast("浏览器拦截了弹窗，请允许本站弹出窗口后重试", "error");
  broadcastDesktopLyric(true);
  toast("桌面歌词已打开，可拖到屏幕角落；鼠标移入可唤出控制条");
}
function closeDesktopLyric() {
  if (dlChannel) { try { dlChannel.postMessage({ type: "bye", from: MINI_TAB_ID }); } catch {} }
  if (dlWindow && !dlWindow.closed) { try { dlWindow.close(); } catch {} }
  dlWindow = null;
}
if (dlChannel) {
  dlChannel.onmessage = (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.from !== MINI_TAB_ID) return; // 忽略其他标签页的消息（同源频道会广播）
    if (msg.type === "hello") broadcastDesktopLyric(true);
    else if (msg.type === "command") {
      if (!dlWindow || dlWindow.closed) return;
      if (msg.action === "prev") manualPrev();
      else if (msg.action === "next") manualNext();
      else if (msg.action === "toggle") $("playBtn").click();
      else if (msg.action === "close") { dlWindow = null; toast("桌面歌词已关闭"); }
    } else if (msg.type === "config") {
      // 歌词窗口改了字号/颜色，同源 localStorage 直接共享；写回是为了让设置页能读到。
      // 落盘前必须校验形状：msg.cfg 来自另一个窗口，不能无条件信任。
      // 桌面歌词窗自己会 sanitizeCfg，但主窗这边也要挡一层 —— 纵深防御，
      // 否则一个坏配置会永久留在 mf_dl_config 里（桌面歌词窗能自愈，主窗读到的却是坏的）。
      saveJSON("mf_dl_config", sanitizeDlConfig(msg.cfg));
    } else if (msg.type === "bye") {
      // 歌词窗的 beforeunload 广播：**真闭窗和刷新都会走这里**。
      // 所以不能把引用清掉 —— 刷新后窗口还在（还带着同一个 from），
      // 清了引用它就会变成孤儿：控制条点了没反应，再点「桌面歌词」还会开出第二个窗。
      // 引用是否还有效交给 dlWindow.closed 判断（真关了它自己会变 true）；
      // 待推送定时器可以停，收到 hello 会立刻补一帧。
      if (dlTimer) { clearTimeout(dlTimer); dlTimer = 0; }
    }
  };
}
const openDesktopLyricBtn = $("openDesktopLyric");
if (openDesktopLyricBtn) openDesktopLyricBtn.onclick = openDesktopLyric;

// ── 展开态歌曲详情（对齐桌面端 MusicInfo 展开面板）────────────
// 封面与歌名可点开歌曲详情（桌面端两者都是 role=button + title 提示）
const trackArtBtn = $("trackArtBtn");
if (trackArtBtn) trackArtBtn.onclick = () => { if (currentSong) showSongDetail(currentSong); };
const trackTitleBtn = $("trackTitleBtn");
if (trackTitleBtn) trackTitleBtn.onclick = () => { if (currentSong) showSongDetail(currentSong); };
const trackDetailToggle = $("trackDetailToggle");
if (trackDetailToggle) {
  trackDetailToggle.onclick = () => toggleTrackDetail();
  // 没选歌时不能展开：展开后是一片空白，用户以为坏了
  trackDetailToggle.disabled = true;
}
const tdFav = $("trackDetailFav");
if (tdFav) tdFav.onclick = () => {
  if (!currentSong) return toast("请先选择歌曲");
  toggleFavorite(currentSong);
};
const tdDl = $("trackDetailDownload");
if (tdDl) tdDl.onclick = () => {
  if (!currentSong) return toast("请先选择歌曲");
  downloadSong(currentSong);
};
const tdLyric = $("trackDetailLyric");
if (tdLyric) tdLyric.onclick = () => {
  if (!currentSong) return toast("请先选择歌曲");
  openLyricIfNotDismissed();
};
const tdComment = $("trackDetailComment");
if (tdComment) tdComment.onclick = () => {
  if (!currentSong) return toast("请先选择歌曲");
  openCommentPanel(currentSong);
};
/** 打开评论面板（对齐桌面端 Panel/MusicComment） */
function openCommentPanel(song) {
  if (!song) return;
  closeQueue();
  const panel = $("commentPanel");
  if (!panel) return;
  panel.classList.add("open");
  $("commentScrim").classList.add("show");
  $("commentSong").textContent = song.title || "未命名";
  $("commentList").innerHTML = "";
  $("commentFooter").innerHTML = "";
  commentState = { song, page: 1, isEnd: false, loading: false, items: [] };
  loadComments();
}
function closeCommentPanel() {
  const panel = $("commentPanel");
  if (panel) panel.classList.remove("open");
  const scrim = $("commentScrim");
  if (scrim) scrim.classList.remove("show");
  commentState = null;
}
/** 评论加载状态（对齐桌面端 useComment 的分页状态机） */
let commentState = null;
/** 评论面板是否开着 */
function commentPanelOpen() {
  const panel = $("commentPanel");
  return !!(panel && panel.classList.contains("open"));
}
/**
 * 切歌后重载评论：面板留着但内容换成新歌的。
 * 对齐桌面端 —— MusicComment 绑定 musicItem prop，musicItem 一变整个面板就跟着换。
 * 不这么做的话，用户看着播放条在放 B、面板标题写着 A、评论也是 A 的评论。
 */
function reloadCommentsForSong(song) {
  if (!song) return;
  $("commentSong").textContent = song.title || "未命名";
  $("commentList").innerHTML = "";
  $("commentFooter").innerHTML = "";
  commentState = { song, page: 1, isEnd: false, loading: false, items: [] };
  loadComments();
}
async function loadComments() {
  const st = commentState;
  if (!st || st.loading) return;
  st.loading = true;
  $("commentFooter").innerHTML = `<div class="comment-loading">加载评论中...</div>`;
  try {
    const r = await api(`/api/comment?platform=${encodeURIComponent(st.song.platform || "")}&id=${encodeURIComponent(st.song.id || "")}&song=${encodeURIComponent(JSON.stringify(st.song))}&page=${st.page}`);
    // 期间用户可能换了歌或关了面板：过期响应不落盘
    if (commentState !== st) return;
    const list = Array.isArray(r.data) ? r.data : [];
    // 不能复用 freshPagedItems()：它按 favKey 去重，评论没有 platform/title/artist，
    // 所有缺 id 的评论会被合并成同一条。评论用自己的键：id 优先，退化为内容指纹。
    const ckey = (c) => String(c?.id || "") || `${c?.nickName || ""}|${c?.createAt || 0}|${c?.comment || ""}`;
    const seen = new Set(st.items.map(ckey));
    const fresh = list.filter((c) => {
      if (!c || typeof c !== "object" || !c.comment) return false;
      const k = ckey(c);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    st.items = st.items.concat(fresh);
    // 空页也要终止：部分上游忽略 page 参数、每页都返回同一批评论，
    // 不去重且不终止时「加载更多」会变成永远点不完的按钮。
    st.isEnd = r.isEnd === true || fresh.length === 0;
    if (!st.items.length) {
      $("commentList").innerHTML = `<div class="comment-empty">${r.error ? esc(r.error) : "还没有评论"}</div>`;
      // 上游明确报错时给重试入口；纯空评论不给（点了也只是重复请求）
      $("commentFooter").innerHTML = r.error ? `<button class="comment-more" id="commentRetry">重试</button>` : "";
      if (r.error) {
        const retry = $("commentRetry");
        if (retry) retry.onclick = () => loadComments();
      }
      return;
    }
    $("commentList").innerHTML = st.items.map((c) => `
      <div class="comment-item">
        <div class="comment-head">
          ${c.avatar ? `<img class="comment-avatar" src="${escUrl(proxy(c.avatar))}" alt="" onerror="this.classList.add('art-error')">` : `<span class="comment-avatar comment-avatar-ph">👤</span>`}
          <span class="comment-nick">${esc(c.nickName || "匿名用户")}</span>
          ${Number.isFinite(Date.parse(c.createAt)) ? `<span class="comment-date">${new Date(Date.parse(c.createAt)).toLocaleDateString("zh-CN")}</span>` : ""}
        </div>
        <div class="comment-body">${esc(c.comment || "")}</div>
        ${c.like !== null && c.like !== undefined ? `<div class="comment-like">👍 ${esc(String(c.like))}</div>` : ""}
      </div>`).join("");
    $("commentFooter").innerHTML = st.isEnd
      ? `<div class="comment-end">已到底</div>`
      : `<button class="comment-more" id="commentMore">加载更多评论</button>`;
    const more = $("commentMore");
    if (more) more.onclick = () => { st.page++; loadComments(); };
  } catch (e) {
    if (commentState !== st) return;
    // 翻页失败不能抹掉已加载的评论：用户只是暂时拿不到下一页，
    // 不是前面几页失效了。保留列表，只在底部提示 + 重试。
    showCommentRetry(e.message || "未知错误", st.items.length > 0);
  } finally {
    st.loading = false;
  }
}
/** 评论错误提示：keepList=true 时保留已加载列表，仅在底部提示 */
function showCommentRetry(msg, keepList) {
  if (!keepList) $("commentList").innerHTML = `<div class="comment-empty">加载失败：${esc(msg)}</div>`;
  $("commentFooter").innerHTML = `<div class="comment-empty">加载失败：${esc(msg)}</div><button class="comment-more" id="commentRetry">重试</button>`;
  const retry = $("commentRetry");
  if (retry) retry.onclick = () => loadComments();
}
$("commentClose").onclick = closeCommentPanel;
$("commentScrim").onclick = closeCommentPanel;

// ── 迷你播放器（对齐桌面端 renderer-minimode）──────────────
function miniState() {
  const line = lastLyric >= 0 && lrcLines[lastLyric] ? lrcLines[lastLyric].content : "";
  const pct = audio && Number.isFinite(audio.duration) && audio.duration > 0
    ? (audio.currentTime / audio.duration) * 100 : 0;
  return {
    type: "state", from: MINI_TAB_ID,
    title: currentSong ? currentSong.title : "",
    artist: currentSong ? currentSong.artist : "",
    artwork: currentSong ? currentSong.artwork : "",
    line, playing: !!audio && !audio.paused, progress: pct,
  };
}
/** force=true 用于切歌/播放态；进度走 200ms 节流（与桌面歌词同理，别每次 ontimeupdate 都推） */
function broadcastMini(force) {
  if (!miniChannel) return;
  const push = () => { try { miniChannel.postMessage(miniState()); } catch { /* 窗口已关 */ } };
  if (force) { clearTimeout(miniTimer); miniTimer = 0; push(); return; }
  if (miniTimer) return;
  miniTimer = setTimeout(() => { miniTimer = 0; push(); }, 200);
}
function openMiniWindow() {
  if (miniWindow && !miniWindow.closed) { miniWindow.focus(); broadcastMini(true); return; }
  const features = "width=300,height=104,menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=yes";
  miniWindow = window.open("/api/mini-window?from=" + encodeURIComponent(MINI_TAB_ID), "musicfree_mini_player", features);
  if (!miniWindow) return toast("浏览器拦截了弹窗，请允许本站弹出窗口后重试", "error");
  broadcastMini(true);
  toast("迷你播放器已打开；鼠标移入显示控制，双击封面返回主窗口");
}
function closeMiniWindow() {
  if (miniChannel) { try { miniChannel.postMessage({ type: "bye", from: MINI_TAB_ID }); } catch {} }
  if (miniWindow && !miniWindow.closed) { try { miniWindow.close(); } catch {} }
  miniWindow = null;
}
if (miniChannel) {
  miniChannel.onmessage = (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== "object") return;
    // 只处理属于本标签页的消息（同源其他标签页共享频道，消息会广播过来）
    if (msg.from !== MINI_TAB_ID) return;
    if (msg.type === "hello") broadcastMini(true);
    else if (msg.type === "command") {
      // 双重保险：即便 from 匹配，也确认还持有窗口引用，避免关窗后残留消息触发控制
      if (!miniWindow || miniWindow.closed) return;
      if (msg.action === "prev") manualPrev();
      else if (msg.action === "next") manualNext();
      else if (msg.action === "toggle") $("playBtn").click();
      else if (msg.action === "close") { miniWindow = null; toast("迷你播放器已关闭"); }
      else if (msg.action === "focus") window.focus();
    } else if (msg.type === "bye") {
      // 同歌词窗：刷新也会广播 bye，清引用会让刷新后的迷你窗变孤儿。
      // 真关闭时 miniWindow.closed 会变 true，控制命令自然被下面那层守卫挡住。
      if (miniTimer) { clearTimeout(miniTimer); miniTimer = 0; }
    }
  };
}
// 主窗口刷新/关闭时让两个弹窗一起退出。弹窗侧收到 bye 会自行 close；
// 少了这一步，F5 后屏幕上会留下显示旧歌词/旧封面的孤儿窗口，
// 它发出的控制命令还会因归属标识不匹配而被新页面忽略（按钮点了没反应）。
window.addEventListener("beforeunload", () => {
  if (dlChannel) { try { dlChannel.postMessage({ type: "bye", from: MINI_TAB_ID }); } catch {} }
  if (miniChannel) { try { miniChannel.postMessage({ type: "bye", from: MINI_TAB_ID }); } catch {} }
});
const openMiniBtn = $("openMini");
if (openMiniBtn) openMiniBtn.onclick = openMiniWindow;

// ── 歌词 ───────────────────────────────────────────────
/**
 * 歌词空态：对齐桌面端 MusicDetail/Lyric 的「暂无歌词 + 搜索歌词」两个入口。
 * Web 之前只有一行「暂无歌词」，用户不知道还能做什么 —— 桌面端直接给出「搜索歌词」按钮。
 */
function lyricEmptyState(reason) {
  const song = currentSong;
  const canSearch = !!song && !song._local;
  const hints = {
    nosong: "先选一首歌，再来查看歌词",
    failed: "歌词接口请求失败，可能是音源暂时不可用",
    empty: "这个音源没有提供这首歌的歌词",
  };
  const text = hints[reason] || hints.empty;
  return `<div class="lyric-empty">
    <div class="lyric-empty-title">${esc(text)}</div>
    ${canSearch ? `<button class="lyric-empty-action" id="lyricSearchBtn">搜索歌词</button>` : ""}
  </div>`;
}
function showLyricEmpty(reason) {
  $("lyricContent").innerHTML = lyricEmptyState(reason);
  const btn = $("lyricSearchBtn");
  if (btn) btn.onclick = () => { if (currentSong) openLyricLink(currentSong); };
}

async function loadLyric(song, token) {
  $("lyricContent").innerHTML = loadingHtml("加载歌词...");
  // 关联歌词：主歌没有自己的歌词时，用来源歌去取。先查关联，命中就用来源歌请求；
  // 若来源歌也取不到词，回退到主歌自己再试一次（关联不应让原本有词的歌变成无词）。
  const linked = linkedLyricOf(song);
  const source = linked || song;
  try {
    let r = await api("/api/lyric", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: source.platform, song: source }),
    });
    if (token !== undefined && token !== playToken) return; // 快切歌时丢弃旧歌词
    let usedLinked = !!(linked && r.lyric); // 只有来源歌真的取到词才算用了关联歌词
    if (!r.lyric && linked) {
      r = await api("/api/lyric", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: song.platform, song }),
      });
      usedLinked = false; // 回退到主歌自己的词了，不能仍标成「歌词来自关联歌」
      if (token !== undefined && token !== playToken) return;
    }
    parseLyric(r.lyric || "");
    // 上游故障与「本来就没歌词」是两件事：
    // 服务端对歌词缺失返回 200 + 空 lyric（正常），对上游故障也返回 200 + lyric:"" + error。
    // 前端原来只看 lyric，把故障也显示成「暂无歌词」——用户以为这歌没词，其实是接口挂了。
    // 有 error 且无歌词 → 显示失败态。
    if (!r.lyric && r.error) {
      if (token !== undefined && token !== playToken) return;
      showLyricEmpty("failed");
      const n2 = $("lyricSourceNote");
      if (n2) n2.style.display = "none";
      return;
    }
    // 标注歌词来源，避免用户以为这是主歌自己的歌词
    const note = $("lyricSourceNote");
    if (note) {
      note.textContent = usedLinked ? `歌词来自：${linked.title || "关联歌曲"}` : "";
      note.style.display = usedLinked ? "block" : "none";
    }
  } catch {
    if (token !== undefined && token !== playToken) return;
    showLyricEmpty("failed");
    const note = $("lyricSourceNote");
    if (note) note.style.display = "none";
  }
}
function parseLyric(text) {
  lrcLines = [];
  lastLyric = -1; // 新歌歌词行已重建，强制重新计算高亮，避免沿用上一首的索引而漏高亮
  lyricFollow = true; // 换歌后恢复跟随，并收起上一首歌的「回到当前歌词」按钮
  const locate = $("lyricLocate");
  if (locate && locate.style) locate.style.display = "none";
  syncLyricFollowBtn();
  // 一行可能有多个时间戳（副歌重复写法：[00:10.00][00:30.00]同样的词），
  // 每个时间戳都要生成一行；正文取最后一个时间戳之后的内容。
  const lineRegex = /((?:\[\d{1,3}:\d{1,2}(?:\.\d+)?\])+)(.*)/g;
  const tsRegex = /\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]/g;
  let m;
  while ((m = lineRegex.exec(text)) !== null) {
    const stamps = [];
    let ts;
    tsRegex.lastIndex = 0;
    while ((ts = tsRegex.exec(m[1])) !== null) {
      stamps.push(parseInt(ts[1]) * 60 + parseFloat(ts[2]));
    }
    const content = m[2].trim();
    if (!content) continue;
    for (const time of stamps) lrcLines.push({ time, content });
  }
  lrcLines.sort((a, b) => a.time - b.time);
  if (!lrcLines.length) {
    showLyricEmpty("empty");
    broadcastDesktopLyric(true);
    return;
  }
  $("lyricContent").innerHTML = lrcLines.map((l, i) => `<div class="lyric-line" data-i="${i}">${esc(l.content)}</div>`).join("");
  broadcastDesktopLyric(true);
}
function highlightLyric(t) {
  let active = -1;
  for (let i = 0; i < lrcLines.length; i++) {
    if (lrcLines[i].time <= t) active = i;
    else break;
  }
  if (active === lastLyric) return;
  const prev = lastLyric;
  lastLyric = active;
  broadcastDesktopLyric(); // 歌词行变化立刻推给独立窗口（200ms 节流）
  // 只改「旧高亮行」和「新高亮行」两处，不要每次全量遍历所有歌词行：
  // highlightLyric 挂在 audio.ontimeupdate 上（约 4 次/秒），
  // 100 行歌词每首歌词变化一次就重建 100 元素的 NodeList —— 白白烧 CPU。
  if (prev >= 0) {
    const old = document.querySelector(`.lyric-line[data-i="${prev}"]`);
    if (old) old.classList.remove("active");
  }
  if (active >= 0) {
    const now = document.querySelector(`.lyric-line[data-i="${active}"]`);
    if (now) now.classList.add("active");
  }
  // 面板未打开时不要滚动定位：此时 .lyric-content 宽度为 0、内容不可见，
  // scrollIntoView 找不到可滚动空间会连带滚动整个页面，把用户从当前阅读位置拽走。
  // 用户手动滚上去看别处时不能每行都把他拽回来 —— 这会让人以为歌词面板卡死。
  const panel = $("lyricPanel");
  if (lyricFollow && active >= 0 && panel && panel.classList.contains("open")) {
    const el = document.querySelector(`.lyric-line[data-i="${active}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}
function pauseLyricFollow() {
  if (!lyricFollow) return;
  lyricFollow = false;
  const btn = $("lyricLocate");
  if (btn && btn.style) btn.style.display = "block";
  syncLyricFollowBtn();
}
function resumeLyricFollow() {
  lyricFollow = true;
  const btn = $("lyricLocate");
  if (btn && btn.style) btn.style.display = "none";
  syncLyricFollowBtn();
  const panel = $("lyricPanel");
  if (!panel || !panel.classList.contains("open") || lastLyric < 0) return;
  const el = document.querySelector(`.lyric-line[data-i="${lastLyric}"]`);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
}
/**
 * 跟随开关的可见状态：对齐桌面端歌词面板的显式跟随控制。
 * 之前跟随状态只体现在「回到当前歌词」按钮出不出现 —— 用户看不到自己处于
 * 暂停跟随态，只能靠猜。按钮把当前状态说清楚：开启=⇣，暂停=⇡ 且高亮。
 */
function syncLyricFollowBtn() {
  const btn = $("lyricFollowBtn");
  if (!btn) return;
  btn.textContent = lyricFollow ? "⇣" : "⇡";
  btn.setAttribute("aria-pressed", String(lyricFollow));
  btn.setAttribute("aria-label", lyricFollow ? "自动跟随播放位置（已开启）" : "自动跟随播放位置（已暂停）");
  btn.title = lyricFollow ? "自动跟随播放位置（点击暂停）" : "已暂停跟随（点击恢复）";
  btn.classList.toggle("off", !lyricFollow);
}
// wheel 覆盖桌面，touchmove 覆盖手机，pointerdown 覆盖键盘/触摸点击滚动条。
// 只监听输入事件而不是 scroll：程序自身的 scrollIntoView 也会触发 scroll，
// 用 scroll 判断会把自动跟随误判成用户操作。
(() => {
  const box = $("lyricContent");
  if (!box) return;
  ["wheel", "touchmove", "pointerdown"].forEach((evt) =>
    box.addEventListener(evt, pauseLyricFollow, { passive: true })
  );
  const btn = $("lyricLocate");
  if (btn) btn.onclick = resumeLyricFollow;
  // 显式跟随开关：点一下在「跟随」与「暂停」之间切换
  const followBtn = $("lyricFollowBtn");
  if (followBtn) followBtn.onclick = () => {
    if (lyricFollow) pauseLyricFollow();
    else resumeLyricFollow();
  };
  syncLyricFollowBtn();
})();
// 歌词面板的开关统一走这两个函数，保证「面板状态」与「遮罩状态」永远同步。
// 之前只切面板的 .open 类，遮罩（.lyric-scrim）无从得知面板开没开。
//
// 用户手动关闭后，自动换源/播放失败回调不应该再把面板顶开：
// 用户明确表达过「我不想看这个面板」，异步回调再打开就是无视用户操作。
// 这里用一个「用户手动关闭」的标记，异步路径只在自己没关过时才打开面板。
let lyricPanelDismissedByUser = false;
function openLyric() {
  closeQueue(); // 与队列面板互斥：两者都从右侧滑出，同时开会叠在一起
  $("lyricPanel").classList.add("open");
  const scrim = $("lyricScrim");
  if (scrim) scrim.classList.add("show");
}
function closeLyric(userInitiated = false) {
  $("lyricPanel").classList.remove("open");
  const scrim = $("lyricScrim");
  if (scrim) scrim.classList.remove("show");
  if (userInitiated) lyricPanelDismissedByUser = true;
}
/** 异步路径用：用户已手动关过就不再自动弹面板 */
function openLyricIfNotDismissed() {
  if (lyricPanelDismissedByUser) return;
  openLyric();
}
function toggleLyric() {
  if ($("lyricPanel").classList.contains("open")) closeLyric(true);
  else { lyricPanelDismissedByUser = false; openLyric(); }
}
$("lyricBtn").onclick = toggleLyric;
$("lyricClose").onclick = () => closeLyric(true);

/**
 * 应用歌词字号与配色。
 * 用 CSS 变量下发，不重渲染歌词 DOM —— 重渲染会丢掉滚动位置和高亮状态。
 */
function applyLyricFont() {
  const panel = $("lyricPanel");
  if (panel) {
    panel.style.setProperty("--lyric-font", lyricFontSize + "px");
    panel.style.setProperty("--lyric-color", lyricColor);
    panel.style.setProperty("--lyric-stroke", lyricStroke);
  }
  saveJSON("mf_lyric_font", lyricFontSize);
  saveJSON(LYRIC_COLOR_KEY, lyricColor);
  saveJSON(LYRIC_STROKE_KEY, lyricStroke);
  // 字号输入框（面板与设置页各一个）都要回填当前值
  const clearBtn = $("clearLyricStroke");
  if (clearBtn) clearBtn.disabled = lyricStroke === "transparent";
  ["lyricSizeInput", "setLyricSizeInput"].forEach((id) => {
    const el = $(id);
    if (el && String(el.value) !== String(lyricFontSize)) el.value = String(lyricFontSize);
  });
  // 桌面歌词窗是独立窗口，不共享主窗 CSS 变量 —— 通过 config 消息把配色推过去
  syncLyricWindowStyle();
  // 字号变了，当前高亮行可能已经滚出视野 —— 重新定位一次
  if (lastLyric >= 0 && panel && panel.classList.contains("open")) {
    const el = document.querySelector(`.lyric-line[data-i="${lastLyric}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  announce(`歌词字号 ${lyricFontSize}px`);
}
/**
 * 桌面歌词窗配置的形状校验（主窗侧副本）。
 * 与 desktop-lyric.js 的 sanitizeCfg 保持同一套规则：
 * 数值有区间、颜色必须 #rrggbb、字体在白名单内、locked 必须是布尔。
 * 目的是：外部写进 mf_dl_config 的坏值在这里就被挡掉，不会一路传到界面。
 */
const DL_FONT_CHOICES = ["", "PingFang SC, -apple-system, sans-serif", "Microsoft YaHei, sans-serif",
  "Songti SC, serif", "KaiTi, serif", "Arial, sans-serif"];
function sanitizeDlConfig(raw) {
  const c = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const num = (v, min, max, def) => {
    if (v === null || v === undefined || v === "") return def;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
  };
  const hex = (v, def) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : def);
  return {
    size: num(c.size, 16, 80, 48),
    font: DL_FONT_CHOICES.indexOf(c.font) >= 0 ? c.font : "",
    color: hex(c.color, "#ffffff"),
    stroke: hex(c.stroke, "#000000"),
    strokeWidth: num(c.strokeWidth, 0, 8, 3),
    locked: typeof c.locked === "boolean" ? c.locked : false,
  };
}

/** 把主窗的歌词字号/配色推给桌面歌词窗（它有自己的一套配置存储） */
function syncLyricWindowStyle() {
  if (!dlChannel) return;
  const cfg = { ...sanitizeDlConfig(loadJSON("mf_dl_config", {})), color: lyricColor, stroke: lyricStroke };
  saveJSON("mf_dl_config", cfg);
  try { dlChannel.postMessage({ type: "config", from: MINI_TAB_ID, cfg }); } catch { /* 窗口已关 */ }
}
/**
 * 桌面歌词锁定状态：对齐桌面端 lyric.lockLyric。
 * 锁定后歌词窗隐藏控制条（鼠标移入 1 秒才唤出），避免用户误点走歌词。
 * 状态存在 mf_dl_config.locked —— 桌面歌词窗自己也用这个键。
 */
function desktopLyricLocked() {
  return sanitizeDlConfig(loadJSON("mf_dl_config", {})).locked;
}
/** 设置锁定状态并推给歌词窗 */
function setDesktopLyricLocked(v) {
  // 读-改-写前先过校验：mf_dl_config 可能被外部写成坏形状，
  // 直接 {...cfg} 展开会把坏值原样带回去。校验后写回的是干净配置。
  const cfg = { ...sanitizeDlConfig(loadJSON("mf_dl_config", {})), locked: !!v };
  saveJSON("mf_dl_config", cfg);
  if (dlChannel) {
    try { dlChannel.postMessage({ type: "config", from: MINI_TAB_ID, cfg }); } catch { /* 窗口已关 */ }
  }
}
/** 设置歌词颜色 / 描边色 */
function setLyricColor(kind, value) {
  const raw = String(value == null ? "" : value).trim().toLowerCase();
  // 描边允许 transparent（默认值 = 不加描边）。只收 hex 的话，
  // 用户一旦选过颜色就再也回不到「无描边」——界面上没有别的入口能写这个值。
  // 正文颜色不允许 transparent：字直接看不见，属于把可读性改坏。
  const v = kind === "stroke" && raw === "transparent" ? "transparent" : normHexColor(raw, null);
  if (!v) return toast("颜色格式不正确", "error");
  if (kind === "stroke") lyricStroke = v;
  else lyricColor = v;
  applyLyricFont();
}
function changeLyricFont(delta) {
  const next = Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN, lyricFontSize + delta));
  if (next === lyricFontSize) {
    // 到达上下限：给个提示，而不是静默无反应
    toast(next === LYRIC_FONT_MAX ? "已是最大字号" : "已是最小字号");
    return;
  }
  lyricFontSize = next;
  applyLyricFont();
}
/**
 * 直接设定歌词字号（对齐桌面端 Lyric 面板的数字输入框）。
 * 越界值夹到合法区间；非数字回落当前值 —— 输入框允许临时留空，
 * 空值提交不能把字号变成 NaN（NaN 写进 CSS 会让整条声明失效）。
 */
function setLyricFontSize(n) {
  const num = Math.round(Number(n));
  if (!Number.isFinite(num)) {
    toast("字号必须是数字", "error");
    return false;
  }
  const next = Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN, num));
  if (next === lyricFontSize) return true;
  lyricFontSize = next;
  applyLyricFont();
  return true;
}
const lyricBigger = $("lyricBigger");
if (lyricBigger) lyricBigger.onclick = () => changeLyricFont(1);
const lyricSmaller = $("lyricSmaller");
if (lyricSmaller) lyricSmaller.onclick = () => changeLyricFont(-1);
// 歌词面板里的数字输入（对齐桌面端 Lyric 面板的 font-size number input）
const lyricSizeInput = $("lyricSizeInput");
if (lyricSizeInput) {
  lyricSizeInput.value = String(lyricFontSize);
  lyricSizeInput.onchange = (e) => {
    const n = Math.round(Number(e.target.value));
    if (!Number.isFinite(n)) { e.target.value = String(lyricFontSize); return; }
    setLyricFontSize(n);
    e.target.value = String(lyricFontSize); // 越界时回填夹紧后的值
  };
}
// 复制歌词：navigator.clipboard 在非 HTTPS 环境不可用（本地 http 访问时），
// 降级到 execCommand 老方案，否则按钮在本地开发环境里完全没反应。
const lyricCopy = $("lyricCopy");
if (lyricCopy) lyricCopy.onclick = async () => {
  const text = lrcLines.map((l) => l.content).join("\n");
  if (!text.trim()) return toast("暂无歌词可复制");
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    toast("歌词已复制到剪贴板");
  } catch (e) {
    toast("复制失败：" + e.message, "error");
  }
};
// 点击遮罩关闭歌词面板：面板宽 380px 会盖住右侧内容，没有遮罩用户点不到被挡住的界面
const lyricScrim = $("lyricScrim");
if (lyricScrim) lyricScrim.onclick = closeLyric;

// ── 键盘快捷键 ─────────────────────────────────────────
document.addEventListener("keydown", (e) => {
  // 长按不放会持续触发 keydown（key repeat）：空格反复切换播放/暂停，方向键连续切歌跳过一整张列表
  if (e.repeat) return;
  // document.activeElement 可能是 null（页面刚加载、焦点在 iframe 外、页面隐藏时）。
  // 直接取 .tagName 会抛 TypeError → 整个 keydown 处理器中断 → 本次按键后续逻辑全不执行
  // （切歌、Esc 关闭面板等全部失效）。其余 9 处 activeElement 用法都有 && 保护，这里补齐。
  const activeTag = document.activeElement ? document.activeElement.tagName : "";
  const typing = /INPUT|TEXTAREA|SELECT/.test(activeTag);
  if (e.key === "/" && !typing) {
    e.preventDefault();
    // 非搜索视图下搜索框是隐藏的，focus 无效 —— 先切到搜索视图
    if (currentView !== "search") switchView("search");
    $("searchInput").focus();
    return;
  }
  if (e.key === "Escape") {
    hideModal();
    hideContextMenu();
    closeSongDetail();
    closeLyricLink();
    closePicker();
    // 必须走 closeLyric()/closeSidebar()，不能直接 classList.remove("open")：
    // 那样只会隐藏面板，遮罩会留在屏幕上挡住整个界面。
    closeLyric();
    closeQueue();
    closeCommentPanel();
    closeSidebar();
    $("searchHistory").classList.remove("show");
    hidePlayGate();
    return;
  }
  if (typing) return;
  // 弹窗打开时不能响应播放/切歌快捷键：否则空格会触发弹窗背后开始/停止播放
  if ($("modal") && $("modal").style.display !== "none") return;
  // 右键菜单打开时方向键属于菜单（↑↓ 移动、→ 进子菜单、← 返回），
  // 不能被「上一首/下一首」抢走 —— 否则在菜单里按 → 会直接跳歌。
  const ctxOpen = $("ctxMenu") && $("ctxMenu").style.display !== "none";
  if (ctxOpen) return;
  // 歌词面板打开时方向键属于歌词滚动（用户手动翻词），不能被切歌快捷键抢走
  if ($("lyricPanel") && $("lyricPanel").classList.contains("open")) return;
  // 评论面板同理：方向键用于滚动评论列表，不能切走正在评论的那首歌
  if ($("commentPanel") && $("commentPanel").classList.contains("open")) return;
  // 焦点在按钮上时，空格/回车属于这个按钮（HTML 原生行为），不能抢来当播放快捷键。
  // 之前只判断了 INPUT/TEXTAREA/SELECT，按钮被漏掉：实测在「搜索」按钮上按空格，
  // 触发的却是播放/暂停，搜索按钮自己完全没反应。
  const onButton = document.activeElement && document.activeElement.tagName === "BUTTON";
  if (e.code === "Space" && !onButton) { e.preventDefault(); $("playBtn").click(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); $("prevBtn").click(); }
  else if (e.key === "ArrowRight") { e.preventDefault(); $("nextBtn").click(); }
});

/**
 * 刷新后恢复上次页面：读取持久化导航状态，重建视图 + 子页面 + 搜索关键词。
 * 整个恢复过程置 navRestoring=true，抑制 saveNav 写回，避免中途覆盖最终状态。
 */
function restoreNav() {
  const nav = getNav();
  if (!nav || !nav.view) return;
  // 未知视图：五个分支全不命中会让页面停在初始空状态、导航高亮仍是"搜索"。
  // 直接回落到搜索视图，保证界面与状态一致。
  const knownViews = ["search", "favorites", "recent", "recommend", "latest", "toplists", "plugins", "novel", "settings", "shortcuts", "sheet", "starredSheet", "album", "artist", "download", "local", "theme"];
  if (!knownViews.includes(nav.view)) {
    switchView("search");
    pushNavHistory("search");
    return;
  }
  navRestoring = true;
  // 抑制只需要覆盖「同步写入 nav 的那一刻」——
  // 恢复路径里所有会写 nav 的函数（loadSheetSongs / loadAlbumDetail /
  // loadArtistDetail / loadToplistDetail / loadRecommendSheets / loadRecommendTags）
  // 都是**先 saveNav 再 await**，所以同步解除就能挡住它们，
  // 而不必用宏任务把抑制窗口拉长到一个事件循环。
  //
  // 用 setTimeout(0) 解除会有一个真实后果：恢复完成后到宏任务执行之间，
  // 用户的任何导航写入（点歌单、点专辑）都会被静默丢弃 ——
  // 用户点了歌单，刷新后却回不到那张歌单，而且没有任何提示。
  const done = () => { navRestoring = false; };
  const view = nav.view;
  const sub = nav.sub;
  try {
    if (view === "search") {
      switchView("search", { restore: true, skipLoad: true });
      if (nav.searchType && nav.searchType !== searchType) {
        searchType = nav.searchType;
        document.querySelectorAll(".search-tab").forEach((b) => {
          const on = b.dataset.type === searchType;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
          b.tabIndex = on ? 0 : -1;
        });
      }
      if (nav.keyword) {
        $("searchInput").value = nav.keyword;
        // 恢复目标是「歌单详情」时不要并发 doSearch：
        // 两者都会整块替换 #content，谁后返回谁赢 —— 详情页可能被搜索结果覆盖，
        // 反之搜索结果也可能被详情覆盖（顺序不确定）。
        // 而且 doSearch 在「没有启用的音源」时会 switchView("plugins")，
        // 把正要从详情页恢复的用户直接甩到音源管理页。
        // 详情优先：搜索词留在输入框里，用户点「← 返回搜索」时再补搜。
        if (sub?.type !== "sheetSongs") doSearch();
      }
      // 从搜索结果点开的歌单详情：刷新后要回到这张歌单，而不是退回搜索列表。
      if (sub?.type === "sheetSongs" && sub.sheet) {
        loadSheetSongs(sub.sheet);
      }
    } else if (view === "toplists") {
      switchView("toplists", { restore: true, skipLoad: true });
      if ($("toplistSource") && sub?.platform) $("toplistSource").value = sub.platform;
      if (sub?.type === "toplistDetail" && sub.list) loadToplistDetail(sub.list, sub.platform);
      else loadToplists();
    } else if (view === "recommend") {
      switchView("recommend", { restore: true, skipLoad: true });
      if ($("recommendSource") && sub?.platform) $("recommendSource").value = sub.platform;
      if (sub?.type === "sheetSongs" && sub.sheet) loadSheetSongs(sub.sheet);
      else if (sub?.type === "recommendSheets" && sub.tag) loadRecommendSheets(sub.tag);
      else loadRecommendTags();
    } else if (view === "latest") {
      switchView("latest", { restore: true, skipLoad: true });
      loadLatest();
    } else if (view === "plugins") {
      switchView("plugins", { restore: true, skipLoad: true });
      renderPluginList();
    } else if (view === "novel") {
      switchView("novel", { restore: true, skipLoad: true });
      renderNovelSources();
    } else if (view === "favorites") {
      // 收藏页是纯本地数据，必须显式补一个分支：
      // 少了它，刷新时页面会停在初始空状态、导航高亮还停在"搜索"。
      switchView("favorites", { restore: true, skipLoad: true });
      renderFavorites();
    } else if (view === "recent") {
      // 最近播放同样是纯本地数据，理由同上
      switchView("recent", { restore: true, skipLoad: true });
      renderRecent();
    } else if (view === "download") {
      switchView("download", { restore: true, skipLoad: true });
      if (sub?.type === "downloadTab" && DOWNLOAD_TABS.includes(sub.tab)) downloadTab = sub.tab;
      renderDownloads();
    } else if (view === "local") {
      switchView("local", { restore: true, skipLoad: true });
      renderLocalMusic();
    } else if (view === "settings") {
      switchView("settings", { restore: true, skipLoad: true });
      renderSettings();
    } else if (view === "theme") {
      switchView("theme", { restore: true, skipLoad: true });
      renderTheme();
    } else if (view === "shortcuts") {
      switchView("shortcuts", { restore: true, skipLoad: true });
      renderShortcuts();
    } else if (view === "sheet") {
      switchView("sheet", { restore: true, skipLoad: true });
      if (sub?.id && findSheet(sub.id)) renderSheetView(sub.id);
      else switchView("favorites", { restore: true });
    } else if (view === "starredSheet") {
      switchView("starredSheet", { restore: true, skipLoad: true });
      if (sub?.key) openStarredSheet(sub.key);
      else switchView("recommend", { restore: true });
    } else if (view === "album" || view === "artist") {
      // 详情视图（专辑/歌手）不是可分享的顶层视图：没有侧边栏 nav-item，
      // 也不该改 hash —— 改了之后刷新时 hash 与 nav.view 不一致，
      // init() 的深链判断会让 hash 赢，详情页就被冲掉了。
      // 所以这里手工铺视图状态（沿用 search 的布局：搜索框 + Tab 可见），
      // 但既不调 switchView 也不写 hash。
      currentView = view;
      $("searchBox").style.display = "flex";
      $("searchTabs").style.display = "flex";
      $("toplistSource").style.display = "none";
      $("recommendSource").style.display = "none";
      syncNavNavigator();
      // 恢复搜索词与分类：专辑/歌手详情是从搜索结果点开的，
      // 用户点「← 返回搜索」时靠它回到那次搜索。
      // 不恢复的话输入框是空的 → backToSearch() 判定「没有关键词」→
      // 只 switchView("search") → 落到空搜索页，用户的搜索上下文整个丢了。
      if (nav.keyword) $("searchInput").value = nav.keyword;
      if (nav.searchType && nav.searchType !== searchType) {
        searchType = nav.searchType;
        document.querySelectorAll(".search-tab").forEach((b) => {
          const on = b.dataset.type === searchType;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
          b.tabIndex = on ? 0 : -1;
        });
      }
      if (sub?.item) (view === "album" ? loadAlbumDetail : loadArtistDetail)(sub.item);
    }
  } finally {
    // 子页面加载函数是异步的，用宏任务延迟解除抑制，确保它们内部的 saveNav 被忽略
    done();
  }
  // 恢复出来的视图作为历史栈起点：此时「后退」应不可用，「前进」也不可用
  pushNavHistory(view);
  // 列表异步渲染后再滚回原位置：等 loading 态消失，最多重试约 4 秒
  // 优先用按视图记录的位置（旧数据只有单一 scrollY）
  const targetY = (nav.scrollByView && nav.scrollByView[nav.view] != null)
    ? nav.scrollByView[nav.view]
    : (nav.scrollY || 0);
  if (targetY > 0) {
    let tries = 0;
    let aborted = false;
    let scrollTimer = null;
    // 用户一旦自己滚动/操作就放弃回滚，否则会把页面从用户当前位置拽回去。
    // 三个监听器共用一个回调：任一触发后把另外两个也摘掉 ——
    // once:true 只保证"自己"只触发一次，用户只滚了 wheel，touchstart/pointerdown
    // 就会一直挂在 window 上（本次影响很小，但这是模式问题）。
    const EVENTS = ["wheel", "touchstart", "pointerdown"];
    const cleanup = () => EVENTS.forEach((e) => window.removeEventListener(e, abort));
    const abort = () => {
      aborted = true;
      if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = null; }
      cleanup();
    };
    EVENTS.forEach((e) => window.addEventListener(e, abort, { passive: true, once: true }));
    const scrollBack = () => {
      if (aborted) return;
      const stillLoading = $("content").querySelector(".loading-state");
      // 列表还在加载就继续等，但必须有上限，且用户中断后不再重试
      if (stillLoading && tries++ < 40) { scrollTimer = setTimeout(scrollBack, 100); return; }
      cleanup();
      window.scrollTo(0, targetY);
    };
    scrollTimer = setTimeout(scrollBack, 150);
  }
}

/**
 * 前端版本自检：与服务器比对资源 hash，不一致则强制刷新。
 * 背景：Cloudflare 面板的 Cache Everything 规则会缓存 HTML，源站的
 * Cache-Control / CDN-Cache-Control 都被忽略 —— 用户可能长时间加载到旧前端。
 * /api/version 在 Cloudflare 侧是 DYNAMIC（永不缓存），用它做运行时兜底。
 * 刷新用 cache-busting 查询参数，绕开 CDN 的旧缓存对象。
 */
async function checkFrontendVersion() {
  const KEY = "mf_ver_checked";
  // 同一会话只强制刷新一次，避免刷新后仍不匹配导致无限刷新循环
  const alreadyChecked = sessionStorage.getItem(KEY);
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    if (!res.ok) return;
    const v = await res.json();
    if (!v || !v.version) return;
    const cur = `${window.__MF_VER__ || ""}`;
    if (!cur) return; // 版本号没注入（如本地 file:// 打开）→ 跳过
    if (cur === v.version) { sessionStorage.setItem(KEY, "1"); return; }
    if (alreadyChecked === v.version) return; // 刷新过仍不一致 → 不再刷
    sessionStorage.setItem(KEY, v.version);
    const url = location.pathname + "?_r=" + Date.now() + location.hash;
    location.replace(url);
  } catch {
    /* 网络异常：忽略，页面照常使用旧版本 */
  }
}

init().then(() => {
  // URL hash 深链优先：带 #latest 打开的分享链接不能被本地 nav 状态覆盖掉
  // （否则 hash 会被 replaceState 静默改写，分享链接实际不可用）
  const nav = getNav();
  const hashView = location.hash.replace("#", "");
  const hashBtn = hashView ? document.querySelector(`.nav-item[data-view="${hashView}"]`) : null;
  // **但 hash 与 nav 指向同一个视图时，nav 优先**：
  // 详情页（歌单/专辑/歌手/榜单）不改 hash —— 从搜索页点开一张歌单，hash 仍是 #search。
  // 无条件让 hash 赢就会跳过 restoreNav → 刷新后回不到那张歌单，用户丢掉了当前上下文。
  // 判据是「hash 视图 === nav 的宿主视图」：
  //  - 同一宿主 → 是同一个视图内的子页面恢复，nav 该赢
  //  - 不同宿主 → 是明确的深链意图（别人分享的链接），hash 该赢
  //    （用「有没有 sub」判断会让「本地停在某张歌单时收到 #latest 分享链接」也失效）
  // album/artist 的宿主是 search（它们是搜索结果点开的子页面，hash 保持 #search）；
  // starredSheet 的宿主是 favorites（收藏歌单详情是「我的收藏」下的子页面）。
  // 两边都要归一 —— hash 侧也可能是详情视图自己的名字（#starredSheet）。
  const hostView = (v) => (v === "album" || v === "artist") ? "search"
    : (v === "starredSheet" || v === "sheet") ? "favorites"
    : v;
  const sameView = nav && hostView(nav.view) === hostView(hashView);
  if (hashBtn && !sameView) {
    // 深链进的是顶层视图，旧的子页面状态不该继续生效：
    // 不清掉的话下次刷新会又被它劫持（restoreNav 会恢复 sub）。
    // 必须在 click 之前清 —— switchView 里的 saveNav 是合并写，
    // 之后清会把刚写的 view 一起冲掉（saveNav 用 {...old, ...state}）。
    saveNav({ sub: null });
    hashBtn.click();
    // 初始化完成标志：init() 内部有网络 await，restoreNav 会在它 resolve 之后才跑。
    // 自动化测试需要等这个标志 —— 否则可能在 restoreNav 之前就操作页面，
    // 然后被 restoreNav 覆盖（restoreNav 会整块重建 content）。
    window.__initDone = true;
    checkFrontendVersion();
    return;
  }
  // 无有效 hash 时才用持久化状态恢复
  if (nav) restoreNav();
  // restoreNav 之后才置位：测试等它就是在等「恢复流程已结束」，
  // 否则可能在 restoreNav 之前就操作页面，随后被 restoreNav 整块覆盖。
  window.__initDone = true;
  // 启动后异步校验前端版本，不阻塞首屏
  checkFrontendVersion();
});
