/**
 * MusicFree Web - 后端服务
 * 复用 MusicFreeDesktop 的插件目录与依赖，把插件能力暴露为 HTTP API
 */
// 插件的后台请求失败不应导致服务崩溃
process.on("unhandledRejection", (e) => {
  console.warn("忽略未捕获的插件请求异常:", e?.message || e);
});
// 未捕获的同步异常同样不能让进程退出 —— 一处小 bug 就让整个网站下线，
// 而且 launchd 会立刻重启服务（用户看到的是反复闪断）。
// 记录后继续运行；状态已不可恢复的致命错误（如 ENOMEM）才退出。
process.on("uncaughtException", (e) => {
  console.error("未捕获异常（已忽略，服务继续运行）:", e?.stack || e);
  const fatal = e && (e.code === "ENOMEM" || e.code === "EADDRINUSE");
  if (fatal) {
    console.error("致命错误，退出进程:", e.code);
    process.exit(1);
  }
});

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const http = require("http");
const https = require("https");
const dns = require("dns");
const os = require("os");

// 依赖优先取 Web 项目自身 node_modules；本地开发时可回退到相邻的 MusicFreeDesktop
function loadModule(name) {
  try {
    return require(name);
  } catch (e) {
    // 兼容两种本地布局：web/ 位于仓库内，或 Web 项目与 MusicFreeDesktop 同级
    for (const base of [
      path.resolve(__dirname, "..", "node_modules"),
      path.resolve(__dirname, "..", "MusicFreeDesktop", "node_modules"),
    ]) {
      try {
        return require(path.join(base, name));
      } catch (e2) {
        // 继续尝试下一个位置
      }
    }
    throw new Error(`缺少依赖 ${name}，请先在项目目录执行 npm install`);
  }
}

const express = loadModule("express");
const axiosModule = loadModule("axios");
const axios = axiosModule.default || axiosModule;
const cheerio = loadModule("cheerio");
const CryptoJS = loadModule("crypto-js");
const dayjs = loadModule("dayjs");
const bigInt = loadModule("big-integer");
const qs = loadModule("qs");
const he = loadModule("he");
let webdav = null;
try {
  webdav = loadModule("webdav");
} catch (e) {
  console.warn("webdav 模块不可用（WebDAV 音源将失效）");
}

// 插件目录：环境变量 > macOS 桌面版目录；其他平台请显式设置 MUSICFREE_PLUGIN_DIR
const PLUGIN_DIR =
  process.env.MUSICFREE_PLUGIN_DIR ||
  path.join(process.env.HOME || "", "Library/Application Support/MusicFree/musicfree-plugins");
const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || "0.0.0.0";

// 插件可用的模块白名单（对齐 MusicFree 主进程的 _require）
const packages = {
  cheerio,
  "crypto-js": CryptoJS,
  axios,
  dayjs,
  "big-integer": bigInt,
  qs,
  he,
  webdav,
};
if (!webdav) delete packages.webdav;
const _require = (name) => {
  const pkg = packages[name];
  if (!pkg) return null;
  return pkg;
};

// 简易 plugin storage（落盘到当前项目）
const storageFile = path.join(__dirname, "data", "plugin-storage.json");
let storageCache = null;
function loadStorage() {
  if (storageCache) return storageCache;
  try {
    storageCache = JSON.parse(fs.readFileSync(storageFile, "utf8"));
  } catch {
    storageCache = {};
  }
  return storageCache;
}
// 原子写入：先写临时文件再 rename，避免写入中断导致 JSON 损坏、下次加载静默丢失全部数据
// 写失败必须自己处理，不能让异常冒泡到插件调用栈：
//  - 抛出去 → 插件的 setItem 失败 → 上层请求 500，用户看到的是「服务器内部错误」
//  - 不回滚内存 → storageCache 已改成新值、磁盘还是旧值，两者永久分叉
function saveStorage(s) {
  fs.mkdirSync(path.dirname(storageFile), { recursive: true });
  const tmp = storageFile + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(s));
    fs.renameSync(tmp, storageFile);
    return true;
  } catch (e) {
    console.error("[storage] 写入失败:", e.message);
    try { fs.unlinkSync(tmp); } catch { /* 临时文件可能不存在 */ }
    return false;
  }
}
const pluginStorage = {
  getItem: async (key) => loadStorage()[key],
  setItem: async (key, value) => {
    const s = loadStorage();
    const prev = s[key];
    s[key] = typeof value === "string" ? value : JSON.stringify(value);
    // 写失败必须回滚内存：loadStorage 的缓存是权威副本，
    // 不回滚的话内存是新值、磁盘是旧值，两者永久分叉（插件读到的和重启后的不一致）。
    if (!saveStorage(s)) {
      if (prev === undefined) delete s[key];
      else s[key] = prev;
    }
  },
  removeItem: async (key) => {
    const s = loadStorage();
    const prev = s[key];
    delete s[key];
    // 补齐 mkdir：全新安装下 data/ 尚不存在时 removeItem 曾抛 ENOENT
    if (!saveStorage(s)) {
      if (prev !== undefined) s[key] = prev;
    }
  },
};
packages["musicfree/storage"] = pluginStorage;

/** 加载单个插件，结构与 MusicFree 主进程一致 */
function loadPlugin(code, filePath) {
  const mod = { exports: {} };
  const env = {
    getUserVariables: () => ({}),
    os: process.platform,
    appVersion: "0.0.8",
    lang: "zh-CN",
  };
  const proc = {
    platform: process.platform,
    version: "0.0.8",
    env,
    ensurePluginInitialized: Promise.resolve(),
  };
  try {
    const factory = Function(
      "'use strict'; return function(require, __musicfree_require, module, exports, console, env, process) {\n" +
        code +
        "\n}",
    )();
    factory(_require, _require, mod, mod.exports, console, env, proc);
    const instance = mod.exports.default || mod.exports;
    if (!instance || !instance.platform) throw new Error("缺少 platform");
    return { instance, filePath, name: instance.platform, hash: crypto.createHash("sha256").update(code).digest("hex") };
  } catch (e) {
    console.error("插件加载失败:", filePath, e.message);
    return null;
  }
}

// 实测失效的插件黑名单：搜索被上游拒绝、或能搜到但 100% 播不出来。
// 保留插件文件不动，只是不加载 —— 想恢复直接从这里删掉即可。
// 禁用它们是为了避免搜索结果里出现"有歌但点开就失败"的假源。
// 公开源标准：无需登录 Cookie，搜索有结果且能取到可播放的完整版。
const DISABLED_PLUGINS = new Set([
  "bilibili",      // 搜索接口 HTTP 400（B 站 wbi 签名失效），有 Z·哔哩哔哩 替代
  "Z·酷狗",        // 能搜到但取链 100% 失败
  // Z·QQ音乐 已复活：搜索/歌单/榜单可用，匿名取链需登录票据（vkey 返回 104003），
  // 播放失败时由前端现有的自动换源链路接管（实测可切到 Z·网易云的完整版）。
  "音悦台",        // 网络连接失败
  "Audiomack",     // 请求超时
  "歌曲宝",        // 需要授权
  "Navidrome",     // 需用户自建服务，空响应
  // 2026-12-02 全源实测：以下 9 个插件在 4~5 组匹配关键词下均 0 结果 / 需登录 / 上游 403+503，
  // 属于"公开源"里的假源 —— 留着只会让搜索分组空转、点开榜单没有内容。
  "快手",          // DJ/热门/网红/音乐/社会摇 全部 0 结果
  "网易云电台",    // 故事/情感/夜听/电台/睡前 全部 0 结果
  "书音FM",        // 有声书/小说/三体/斗罗/有声 全部 0 结果
  "歌词网",        // 只有 search+getLyric，搜索 0 结果，无播放能力
  "歌词千寻",      // 同上
  "WebDAV",        // 需用户自建 WebDAV 服务，未配置时永远 0 结果
  "udio",          // 搜索有结果但自带直链 403 Forbidden，getMediaSource 返回字符串不被识别
  "Youtube",       // 搜索有结果但官方 player API 返回 LOGIN_REQUIRED，匿名拿不到流
  "suno",          // 无 search，榜单上游 studio-api.suno.ai 返回 503，榜单详情恒空
]);
let plugins = [];
function loadAllPlugins() {
  plugins = [];
  if (!fs.existsSync(PLUGIN_DIR)) return;
  for (const name of fs.readdirSync(PLUGIN_DIR)) {
    if (!name.endsWith(".js")) continue;
    const filePath = path.join(PLUGIN_DIR, name);
    try {
      const code = fs.readFileSync(filePath, "utf8");
      const plugin = loadPlugin(code, filePath);
      if (!plugin) continue;
      if (DISABLED_PLUGINS.has(plugin.name)) {
        console.warn(`[plugins] 已禁用实测失效的插件: ${plugin.name} (${name})`);
        continue;
      }
      plugins.push(plugin);
    } catch (e) {
      console.error("读取插件失败:", name, e.message);
    }
  }
  console.log(`已加载 ${plugins.length} 个插件:`, plugins.map((p) => p.name).join(", "));
}
loadAllPlugins();
// 插件文件变化时热重载。注意 fs.watch 对不存在的目录会同步抛 ENOENT，
// 若插件目录未安装（如首次部署/非 macOS 未设环境变量）不能让整个服务启动失败。
try {
  fs.watch(PLUGIN_DIR, () => {
    clearTimeout(loadAllPlugins._t);
    loadAllPlugins._t = setTimeout(() => {
      loadAllPlugins();
      clearApiCaches(); // 插件变更使旧结果缓存失效，避免最长 30 分钟仍返回旧插件行为
    }, 500);
  });
} catch (e) {
  console.warn(`插件目录无法监听（${PLUGIN_DIR}）：${e.message}。服务仍将启动，但插件变更需重启生效。`);
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", false);
app.use(express.json({ limit: "256kb" }));

// 基础安全响应头：不影响同源功能（前端用 window.open 弹窗，不用 iframe），
// 但能挡住 MIME 嗅探、把referrer 泄露限制到同源、禁止第三方站点嵌套本站。
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

// CORS：只允许同源访问（前端与 API 同域部署），可用 CORS_ORIGIN 显式放行单个来源
const CORS_ORIGIN = process.env.CORS_ORIGIN || "";
app.use((req, res, next) => {
  const origin = req.headers.origin;
  // 同源判据必须比对 host，不能用 req.protocol：
  // app.set("trust proxy", false) 时 req.protocol 恒为 "http"（不认 X-Forwarded-Proto），
  // 公网入口是 CF Tunnel → 127.0.0.1:8080，浏览器发来的 Origin 是
  // "https://music.ytn520.top"，与 "http://music.ytn520.top" 不等 →
  // 公网同源请求被判成跨源，预检直接 403。
  // Origin 的 host 与请求的 Host 头一致就是同源，协议差异（http/https）不算跨源。
  let sameOrigin = false;
  if (origin) {
    try {
      const o = new URL(origin);
      const host = String(req.headers.host || "");
      sameOrigin = !!host && o.host.toLowerCase() === host.toLowerCase();
    } catch { /* 畸形 Origin：按跨源处理 */ }
  }
  const allowed = origin && (CORS_ORIGIN ? origin === CORS_ORIGIN : sameOrigin);
  if (allowed) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  }
  // 只有真正放行的来源才回 204；之前只要带 Origin 就 204，
  // 虽然没下发 CORS 头浏览器仍会拦截，但语义上等于「预检通过」，误导调试。
  if (req.method === "OPTIONS") return res.sendStatus(allowed ? 204 : 403);
  next();
});

// 简单限流：同一来源 IP 每秒最多 N 次请求，防止公网滥用
const rateLimit = new Map();
const RATE_MAX = Number(process.env.RATE_MAX || 40);
const RATE_WINDOW = 1000;
// 清缓存接口的独立频控：清缓存会让后续请求全部重新打上游，
// 不能像普通读接口那样放开到 40 次/秒。
let clearCacheWindow = { start: Date.now(), count: 0 };
// 内部自请求令牌：缓存的 stale-while-revalidate 后台刷新需要绕过用户限流，
// 但这个标记必须不可伪造——否则任何客户端带上同名头即可让限流完全失效。
// 每次进程启动随机生成，仅在本进程内使用，不出现在任何响应里。
const BG_TOKEN = crypto.randomBytes(24).toString("hex");
// 限流键：转发头只有在「可信代理」路径上才采纳。
// 本站的公网入口是本机 cloudflared（CF Tunnel）→ 127.0.0.1:8080，
// Cloudflare 会覆盖 CF-Connecting-IP / X-Forwarded-For，因此回环来源的这两个头可信；
// 但局域网直连 8080 的用户完全控制自己的请求头，若照单全收，
// 只需换个 X-Forwarded-For 就能换一个新桶，限流形同虚设（实测可绕过）。
function rateLimitIp(req) {
  const remote = req.socket?.remoteAddress || req.ip || "";
  const loopback = remote === "127.0.0.1" || remote === "::1" || remote.startsWith("::ffff:127.");
  if (loopback) {
    const cf = req.headers["cf-connecting-ip"];
    const xff = req.headers["x-forwarded-for"]?.split(",")[0]?.trim();
    if (cf || xff) return cf || xff;
  }
  return remote;
}
app.use((req, res, next) => {
  const bg = req.headers["x-mf-bg"];
  if (bg) {
    // 必须先比 Buffer 字节长度再进 timingSafeEqual：
    // 守卫用的是字符串 .length（字符数），而 timingSafeEqual 要求字节长度一致。
    // 多字节头值（48 个中文字符 = 144 字节）能骗过字符数守卫，却在
    // timingSafeEqual 内部抛 RangeError —— 每个恶意请求都会变成一次 500 + 堆栈日志。
    const a = Buffer.from(bg);
    const b = Buffer.from(BG_TOKEN);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
  }
  const ip = rateLimitIp(req);
  // 静态资源豁免限流。
  //
  // 为什么必须豁免：/api/static/* 是前端版本自检脚本（ver.js）、
  // app.js、style.css 的唯一入口。被限流时服务端返回 429 + application/json，
  // 浏览器按 MIME 检查拒绝执行 ver.js → 版本自检静默失效 →
  // 用户拿到的旧前端永久钉死，刷新也救不回来（这套无缓存通道正是为此而建）。
  // 网络慢或多人共用出口 IP 时很容易触发，属真实故障而非滥用。
  //
  // 为什么可以豁免：静态资源无副作用、命中本地磁盘、且不走上游，
  // 不构成「刷接口」的攻击面。豁免范围严格限定在 /api/static/ 前缀，
  // 不放开任何 API（滥用者刷静态资源也拿不到任何有价值的东西）。
  if (req.path.startsWith("/api/static/")) return next();
  const now = Date.now();
  let bucket = rateLimit.get(ip);
  if (!bucket || now - bucket.start > RATE_WINDOW) {
    bucket = { start: now, count: 0 };
    rateLimit.set(ip, bucket);
  }
  bucket.count++;
  if (bucket.count > RATE_MAX) return res.status(429).json({ error: "请求过于频繁，请稍后再试" });
  // 容量控制：只淘汰「已过窗口期」的桶，绝不整表 clear()。
  // 整表清空会让伪造 IP 的攻击者（注入几千个假 IP 触发 clear）
  // 把所有正常用户的计数一起清零 —— 限流直接失效。
  if (rateLimit.size > 5000) {
    for (const [k, b] of rateLimit) {
      if (now - b.start > RATE_WINDOW) rateLimit.delete(k);
      if (rateLimit.size <= 4000) break;
    }
    // 全部都在窗口期内：按「计数降序」保留高计数桶（真实用户），
    // 优先淘汰只请求过 1 次的桶（伪造 IP）。
    // 注意：不能简单淘汰最早的 —— 那正好会踢掉最早创建的真实用户桶，同样可被绕过。
    if (rateLimit.size > 5000) {
      const entries = [...rateLimit.entries()].sort((a, b) => a[1].count - b[1].count);
      const drop = entries.slice(0, rateLimit.size - 4000);
      drop.forEach(([k]) => rateLimit.delete(k));
    }
  }
  next();
});

const withTimeout = (promise, ms = 15000) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("超时")), ms); }),
  ]).finally(() => clearTimeout(timer)); // 主 Promise 先完成时清掉悬挂定时器，避免高并发下堆积
};

/**
 * 把插件/上游抛出的异常翻译成用户看得懂的话。
 *
 * 背景：插件内部用 axios，并把上游返回的 message 原样抛出（`throw new Error(response.data?.message)`）。
 * 上游对"内容失效/参数不匹配"这类情况返回的是「请求参数错误」这种通用兜底文案。
 * 原实现直接 res.status(500).json({ error: e.message })，结果是：
 *  - 用户看到「请求参数错误」——以为是自己的请求错了，实际是上游歌单/歌曲失效了
 *  - 状态码一律 500，把上游的 400/404（资源不存在）谎报成服务器内部错误，
 *    前端无法据此区分「暂时失败」和「永久失效」，也没法做重试决策
 *
 * 这里做两件事：
 *  1. 识别 axios 风格的错误与上游的通用兜底文案，还原出可判断的语义
 *  2. 按语义给出人话与正确的状态码
 */
function friendlyError(e, fallback = "请求失败，请稍后再试") {
  const raw = String(e?.message || e || "");
  // axios 的标准错误形态：error.response.status
  const status = Number(e?.response?.status || e?.status || e?.statusCode) || 0;
  // 「Request failed with status code 400」这类 axios 默认文案
  const m = raw.match(/status code (\d{3})/i);
  const code = status || (m ? Number(m[1]) : 0);
  let message = fallback;
  let httpStatus = 0;
  if (code === 400) { message = "请求被上游拒绝，内容可能已失效或参数不匹配"; httpStatus = 400; }
  else if (code === 401 || code === 403) { message = "该内容需要授权或被限制访问"; httpStatus = code; }
  else if (code === 404) { message = "内容不存在或已被删除"; httpStatus = 404; }
  else if (code === 429) { message = "访问过于频繁，请稍后再试"; httpStatus = 429; }
  else if (code >= 500) { message = "上游服务暂时不可用，请稍后再试"; httpStatus = 502; }
  else if (code > 0) { message = `上游返回异常（${code}）`; httpStatus = 502; }
  else if (/超时|timeout|ETIMEDOUT/i.test(raw)) { message = "请求超时，请稍后再试"; httpStatus = 504; }
  else if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EPIPE|ENETUNREACH|EHOSTUNREACH/i.test(raw)) { message = "网络连接失败，请检查网络"; httpStatus = 502; }
  else if (/^(请求参数错误|参数错误|请求错误|系统错误|服务器错误|未知错误|error)$/i.test(raw.trim())) {
    // 上游返回的通用兜底文案（插件原样抛出）。这类文案对用户毫无意义 ——
    // 用户的歌没消失，是上游接口不认这个请求了。说清楚"内容可能已失效"比复读"参数错误"有用。
    message = "上游接口拒绝了这次请求，内容可能已失效";
    httpStatus = 404; // 资源级失效：按"内容不存在"处理，前端可以据此提示用户换一首/换一个源
  }
  else if (isInternalJsError(e, raw)) {
    // 服务端自己的代码 bug（ReferenceError / TypeError 之类），不是用户的错，
    // 更不是上游的问题。这类文案必须挡住：用户看到「platform is not defined」
    // 既看不懂也无从下手，只会以为是自己的歌单坏了。
    // 实测真出过：/api/toplist 引用了未声明的变量，502 响应把
    // 「platform is not defined」原样透给了前端界面。
    message = fallback;
    httpStatus = 500;
  }
  else if (raw && raw.length <= 60 && !/^Request failed with status code/i.test(raw)) {
    // 插件自己写的错误文案（"无法识别歌单 ID"、"该歌曲暂无音源"…）——本来就能给人看，原样保留
    message = raw;
    httpStatus = 502;
  }
  return { message, status: httpStatus || 502, code };
}

/**
 * 判断异常是不是「服务端自己的 JS 运行时错误」。
 *
 * 判据：异常类型是 ReferenceError/TypeError/SyntaxError/RangeError，
 * 或消息形如 "xxx is not defined" / "Cannot read properties of undefined"。
 * 这些是代码 bug，不是资源失效也不是上游故障 —— 绝不能原样透给用户。
 */
function isInternalJsError(e, raw) {
  if (e instanceof ReferenceError || e instanceof TypeError || e instanceof SyntaxError || e instanceof RangeError) return true;
  if (e?.name === "ReferenceError" || e?.name === "TypeError" || e?.name === "SyntaxError") return true;
  return /\bis not defined\b/i.test(raw) || /\bCannot read (properties|property) of\b/i.test(raw);
}
/** 把错误友好化后写进响应 */
function sendError(res, e, fallback) {
  const { message, status, code } = friendlyError(e, fallback);
  console.error("[api]", status, message, "| 原始:", String(e?.message || e));
  // status 字段一律给最终 HTTP 状态码：前端据此区分"资源失效(404)"与"临时故障(502/504)"。
  // code 只在能还原出上游状态码时才有值（没有就省略，不要给 0 冒充有效值）。
  res.status(status).json({ error: message, status, ...(code ? { upstreamStatus: code } : {}) });
}

/**
 * 源站参数校验：统一返回「语义正确的状态码 + 人话错误」。
 *
 * 之前这些情况一律返回 200 + { data: [] }，前端只能显示空态：
 *  - 音源名不存在 → 用户以为「这个源没歌」，其实是自己传错了参数；
 *  - 缺少必填 id → 同上。
 * 状态码必须区分三种语义（记忆里的硬性规矩）：
 *  400 = 请求本身不合法（缺参数 / 参数畸形）
 *  404 = 资源不存在（音源不支持这个能力）
 *  5xx = 临时故障（上游挂了）
 */
function requirePlatform(req, res) {
  const platform = req.query.platform;
  if (!platform || typeof platform !== "string" || !platform.trim()) {
    res.status(400).json({ error: "缺少参数 platform（音源名称）", status: 400 });
    return null;
  }
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin) {
    res.status(404).json({ error: `音源「${platform}」不存在`, status: 404 });
    return null;
  }
  return plugin;
}
function requireCapability(res, plugin, method, label) {
  if (typeof plugin.instance[method] !== "function") {
    res.status(404).json({ error: `该音源不支持${label}`, status: 404 });
    return false;
  }
  return true;
}
function requireParam(res, value, name) {
  if (value === undefined || value === null || value === "") {
    res.status(400).json({ error: `缺少参数 ${name}`, status: 400 });
    return false;
  }
  return true;
}

// 列表类 GET 接口：只有成功的 2xx 结果才允许浏览器/CDN缓存。
//
// 之前在中间件里无条件写 `public, max-age=600`，连 requirePlatform 的 404、
// requireParam 的 400、上游全挂的 502 都一起被缓存 10 分钟：
//  - 插件热重载后刚补上的音源，用户浏览器里仍是「音源不存在」；
//  - `_allFailed` 明明被服务端结果缓存拒绝，浏览器却又把空结果钉住 10 分钟。
// 写头时机放在 res.json 上，此时 res.statusCode 已经确定，可按状态与负载分流。
app.use((req, res, next) => {
  if (req.method === "GET" && /^\/api\/(plugins|search|recommend-tags|recommend-sheets|sheet|latest|toplists|toplist|all-toplists)$/.test(req.path)) {
    const origJson = res.json.bind(res);
    res.json = (data) => {
      const cacheable =
        res.statusCode >= 200 && res.statusCode < 300 &&
        !(data && (data._allFailed || data.error));
      res.setHeader("Cache-Control", cacheable ? "public, max-age=600" : "no-store");
      return origJson(data);
    };
  }
  next();
});

// ── 列表接口服务端结果缓存 ──────────────────────────────────────────
// 榜单/推荐/歌单/搜索等Aggregate 接口每次都要打音源后端（榜单还要逐个探测可用性），
// 冷启动代价高。这里统一缓存成功结果：命中即直接返回；过期则先返回旧数据（零等待），
// 后台自请求静默刷新，下次请求即新数据（stale-while-revalidate）。
// fresh（前端带 _t）时强制穿透并刷新缓存，供用户显式「重试」使用。
const listCache = new Map();       // key -> { data, ts }
const listRefreshing = new Map();  // key -> 本次刷新 token（对象）；热重载清标记后旧请求不能误删新标记
const listFailCooldown = new Map(); // key -> 冷却截止时间；上游持续失败时暂停派生后台刷新，防放大风暴
// 插件热重载时递增。飞行中的请求若用的是旧插件，完成后不得把结果写进新缓存 ——
// 否则清完缓存又被旧结果填回去，用户要吃 30 分钟旧插件行为。
let cacheGeneration = 0;
// 后台自请求的全局并发上限。
//
// 没有闸门时的自我放大：每个过期的缓存 key 都会派生一个后台自请求，
// 而每个自请求又要打一次音源上游。listCache 上限 800 —— 也就是说
// 一次「不同关键词的批量搜索」就能派生 800 个并发上游请求。
// 这是用户请求放大成上游 DDoS 的典型形态（公网上极易被随机关键词触发）。
//
// 超出上限时直接跳过本次刷新：数据稍后自然过期，用户再次访问时会命中
// 「过期但有旧值」的分支返回旧数据 —— 用一点点数据新鲜度换上游健康。
const MAX_BG_REFRESH = 4;
let bgRefreshActive = 0;
// 插件返回值的元素级防御：外层是数组不代表元素是对象。
// 一个 [null] 会让 .map(item => item.id) 抛错，把同批所有正常结果一起毁掉
// （搜索里是整个音源被标记不可用，推荐歌单里是整个请求 502）。
const safeItems = (arr) => (Array.isArray(arr) ? arr : []).filter((x) => x && typeof x === "object");
// 归一化时必须保留插件私有字段：bilibili 的 cid/bvid、部分源的 aid 等，
// 播放时插件要靠它们定位资源；只留通用字段会让 getMediaSource 直接崩。
// 过滤危险键，避免上游 JSON 里的 __proto__ 污染原型。
function keepPluginFields(item, normalized) {
  const extra = {};
  for (const [k, v] of Object.entries(item || {})) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    extra[k] = v;
  }
  return { ...extra, ...normalized };
}
const LIST_TTL = {
  // 插件列表必须「一改就生效」：插件文件热重载后 clearApiCaches() 会清掉服务端缓存，
  // 但前端 localStorage 那层缓存与代次无关，仍会返回旧列表（原来 TTL 30 分钟，
  // 且插件页没有刷新入口 → 用户装了新插件后要等半小时才看得到）。
  // 这个接口极轻量（实测 2KB / 几毫秒），短 TTL 足够。
  "/api/plugins": 30 * 1000,
  "/api/search": 10 * 60 * 1000,
  "/api/recommend-tags": 30 * 60 * 1000,
  "/api/recommend-sheets": 30 * 60 * 1000,
  "/api/toplists": 30 * 60 * 1000,
  "/api/toplist": 30 * 60 * 1000,
  "/api/all-toplists": 30 * 60 * 1000,
  "/api/sheet": 30 * 60 * 1000,
  "/api/album": 30 * 60 * 1000,
  "/api/artist": 30 * 60 * 1000,
  "/api/latest": 15 * 60 * 1000,
};
/**
 * 搜索/详情结果的按类型归一化。
 * 后端过去不管 type 是什么都按歌曲字段映射，专辑/歌手/歌单的封面和名称全丢，
 * 前端自然做不出桌面端那样的四类搜索结果。
 */
function normalizeSearchItem(item, platform, type = "music") {
  const art = item.artwork || item.picUrl || item.coverImgUrl || item.cover || "";
  if (type === "album") {
    return keepPluginFields(item, {
      id: item.id, platform,
      title: item.title || item.name || "未知专辑",
      artist: item.artist || "未知歌手",
      artwork: art,
    });
  }
  if (type === "artist") {
    return keepPluginFields(item, {
      id: item.id, platform,
      name: item.name || item.title || "未知歌手",
      title: item.name || item.title || "未知歌手",
      artwork: art,
    });
  }
  if (type === "sheet") {
    return keepPluginFields(item, {
      id: item.id, platform,
      title: item.title || item.name || "未知歌单",
      artist: item.artist || "",
      artwork: art,
      description: item.description || item.desc || "",
    });
  }
  return keepPluginFields(item, {
    id: item.id, platform,
    title: item.title || item.name || "未知",
    artist: item.artist || "未知歌手",
    album: item.album || "",
    artwork: art,
    duration: toSeconds(item.duration),
    _songId: item._songId,
  });
}
function cachedList(ttl) {
  return (req, res, next) => {
    const q = { ...req.query };
    delete q._t; // fresh 的时间戳不参与缓存 key
    // 键名排序：?a=1&b=2 与 ?b=2&a=1 应命中同一缓存
    const stable = Object.keys(q).sort().map((k) => k + "=" + JSON.stringify(q[k])).join("&");
    const key = req.path + "?" + stable;
    const force = req.query._t !== undefined;
    const hit = listCache.get(key);
    const now = Date.now();

    // 拦截 res.json，把成功结果写入缓存（错误结果不缓存）
    // 捕获发起时的代次：若请求飞行期间插件热重载，旧插件的结果不能再写回缓存
    const cacheGen = cacheGeneration;
    const origJson = res.json.bind(res);
    let returningCache = false;
    res.json = (data) => {
      // 全源失败的结果（_allFailed）不写缓存：短暂网络故障不该被放大成 10 分钟"无结果"
      // 写入前先验证可序列化：插件返回的数据若含循环引用，JSON.stringify 会抛，
      // 而这个拦截器在 res.json 的调用栈上，抛错会让响应变成 HTML 500 错误页。
      if (!returningCache && data && !data.error && !data._allFailed && cacheGeneration === cacheGen) {
        try {
          JSON.stringify(data);
          // 用 cacheSet 逐出最旧的一条，而不是直接 listCache.set：
          // 直接 set 会让 size 超过上限（上限检查在 next() 之前，命中路径不执行），
          // 而 clear() 一次全清会让命中率断崖下跌 —— 公网上几百个不同 key 时缓存等于没有。
          cacheSet(listCache, key, { data, ts: Date.now() }, MAX_LIST_CACHE);
        } catch (e) {
          console.warn("[cache] 结果无法序列化，跳过缓存:", key, e.message);
        }
      }
      return origJson(data);
    };

    if (hit && !force) {
      if (now - hit.ts < ttl) {
        returningCache = true;
        return res.json(hit.data);
      }
      // 缓存过期：先返回旧数据，后台自请求刷新（带 _t 穿透，结果由上面的拦截写回）
      // 上游持续失败时进入 10s 冷却，避免每个用户请求都派生一次自请求、把短暂故障放大成风暴
      if (now >= (listFailCooldown.get(key) || 0) && !listRefreshing.has(key)) {
        // 并发闸门：已在刷新的后台请求太多就跳过本次刷新。
        // 跳过后 listRefreshing 不加这个 key，下次用户请求会再尝试（数据会自然过期）。
        if (bgRefreshActive >= MAX_BG_REFRESH) {
          // 这里返回的仍是「旧数据」，必须标记为 returningCache。
          // 漏掉标记会让 res.json 拦截器把它当新结果写回并重置 ts ——
          // 后台刷新名额长期被占满时，过期缓存的 TTL 会被每次请求无限续命，
          // 用户永远拿不到新数据（stale-while-revalidate 彻底饿死）。
          returningCache = true;
          return res.json(hit.data);
        }
        const bgToken = {};
        listRefreshing.set(key, bgToken);
        bgRefreshActive++;
        // 三种结束路径（正常 end / 20s 超时 destroy / error）都必须释放计数，
        // 且只能释放一次 —— end 与 timeout 可能竞态同时触发。
        let settled = false;
        const finishBg = () => {
          if (settled) return;
          settled = true;
          bgRefreshActive = Math.max(0, bgRefreshActive - 1);
          // 只在标记仍属于本次请求时删除：插件热重载会 clear 掉标记，
          // 之后同一 key 可能派生新的刷新；旧的 finish 不能把新标记删掉。
          if (listRefreshing.get(key) === bgToken) listRefreshing.delete(key);
        };
        const sep = req.originalUrl.includes("?") ? "&" : "?";
        const bg = http.get(
          `http://127.0.0.1:${PORT}${req.originalUrl}${sep}_t=bg${now}`,
          { headers: { "x-mf-bg": BG_TOKEN } }, // 内部自请求不占用户限流配额（令牌不可伪造）
          (r) => {
            if (r.statusCode >= 500) {
              listFailCooldown.set(key, Date.now() + 10000);
              // 冷却表只增不减：公网上用随机关键词制造上游 500 就能无限撑大它。
              // 这里顺手清掉已经过期的条目，并限制上限（与限流桶同理，不能整表 clear）。
              if (listFailCooldown.size > 2000) {
                const cut = Date.now();
                for (const [k, until] of listFailCooldown) {
                  if (until <= cut) listFailCooldown.delete(k);
                  if (listFailCooldown.size <= 1500) break;
                }
                // 全都还在冷却期内：丢掉最早写的那批（它们会最先过期，危害最小）
                if (listFailCooldown.size > 2000) {
                  const entries = [...listFailCooldown.entries()].sort((a, b) => a[1] - b[1]);
                  entries.slice(0, listFailCooldown.size - 1500).forEach(([k]) => listFailCooldown.delete(k));
                }
              }
            }
            r.resume();
            r.on("end", finishBg);
          },
        );
        // 自请求若挂起（如音源无响应），必须超时释放刷新标记，否则缓存永久陈旧
        bg.setTimeout(20000, () => { bg.destroy(); finishBg(); });
        bg.on("error", finishBg);
      }
      returningCache = true;
      return res.json(hit.data);
    }
    // 容量控制交给 cacheSet 的逐出（见 MAX_LIST_CACHE）：
    // 原来的 listCache.clear() 是一次全清 —— 公网上几百个不同 key 时缓存等于没有。
    next();
  };
}

// 插件变更时清空所有派生缓存，避免旧插件行为被缓存最长 30 分钟。
// 用函数声明提升，fs.watch 回调在模块初始化完成后才可能触发，届时各 Map 均已定义。
function clearApiCaches() {
  cacheGeneration++;
  [listCache, altCache, sheetCache, topListProbe, listFailCooldown].forEach((m) => { try { m.clear(); } catch { /* ignore */ } });
  // 插件热重载时，正在飞行的旧后台刷新若写回缓存会覆盖新插件的数据；一并清掉刷新标记
  listRefreshing.clear();
  // 进行中的榜单探测也必须清：旧插件的探测 Promise 完成后会把结果写回 topListProbe，
  // 而 topListProbe 刚被清空 —— 这会让旧插件的可用性结论混进新插件的缓存。
  topListProbing.clear();
}

/** 插件列表 */
/**
 * 前端版本校验端点。
 * Cloudflare 面板上配置了 Cache Everything，会把 HTML 也缓存住，源站的
 * Cache-Control / CDN-Cache-Control 全部被忽略 —— 用户可能长时间拿到旧前端。
 * /api/* 路径在 Cloudflare 侧是 DYNAMIC（永不缓存），所以用这个接口做运行时校验：
 * 前端启动时比对本地版本号与服务器版本号，不一致就强制刷新一次，
 * 从根上摆脱「CDN 缓存旧前端」的问题。
 */
/**
 * 静态资源「永不缓存」通道（走 /api/ 前缀，路径不带扩展名）。
 * 实测 Cloudflare 的缓存规则只覆盖含扩展名的路径（*.js/*.css/HTML），
 * 不含扩展名的 /api/xxx 一律是 DYNAMIC（永不缓存）。
 * 所以版本自检脚本用 /api/ver 这种无扩展名路径，保证即便页面本身是旧版本，
 * 注入的自检脚本也一定是最新的，能可靠发现问题并触发刷新。
 */
const NEVER_CACHED_FILES = {
  ver: "ver.js", app: "app.js", style: "style.css", hls: "hls.min.js",
  // 桌面歌词独立窗口的 JS/CSS 同样走无缓存通道，改了样式用户立刻能看到
  lyricjs: "desktop-lyric.js", lyriccss: "desktop-lyric.css",
  // 迷你模式窗口同样走无缓存通道
  mini: "mini-window.js", minicss: "mini-window.css",
};
app.get("/api/static/:file", (req, res) => {
  // 只接受不带扩展名的 key：带扩展名的路径会命中 Cloudflare 的缓存规则，
  // 那样就失去「永不缓存」的意义了。
  const key = String(req.params.file || "");
  const file = NEVER_CACHED_FILES[key];
  if (!file) return res.status(404).send("not found");
  const filePath = path.join(PUBLIC_DIR, file);
  if (!filePath.startsWith(PUBLIC_DIR)) return res.status(403).send("forbidden");
  try {
    const buf = fs.readFileSync(filePath);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.type(file.endsWith(".css") ? "css" : "js").send(buf);
  } catch {
    res.status(404).send("not found");
  }
});

/**
 * 桌面歌词窗口入口（/api/* 永不缓存）。
 * 独立 HTML 走 /api/ 路径，避免 Cloudflare 把歌词窗口页面钉成旧版；
 * 它引用的 JS/CSS 也一律走 /api/static/* 无缓存通道。
 */
app.get("/api/lyric-window", (req, res) => {
  try {
    let html = fs.readFileSync(path.join(PUBLIC_DIR, "desktop-lyric.html"), "utf8");
    html = html.replace(/(["'])desktop-lyric\.js\1/g, (m, q) => `${q}/api/static/lyricjs${q}`);
    html = html.replace(/(["'])desktop-lyric\.css\1/g, (m, q) => `${q}/api/static/lyriccss${q}`);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.type("html").send(html);
  } catch {
    res.status(404).send("not found");
  }
});

/**
 * 迷你模式窗口入口（对齐桌面端 renderer-minimode，/api/* 永不缓存）。
 */
app.get("/api/mini-window", (req, res) => {
  try {
    let html = fs.readFileSync(path.join(PUBLIC_DIR, "mini-window.html"), "utf8");
    html = html.replace(/(["'])mini-window\.js\1/g, (m, q) => `${q}/api/static/mini${q}`);
    html = html.replace(/(["'])mini-window\.css\1/g, (m, q) => `${q}/api/static/minicss${q}`);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.type("html").send(html);
  } catch {
    res.status(404).send("not found");
  }
});

app.get("/api/version", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    version: contentVersion("app.js") + "-" + contentVersion("style.css"),
    appJs: contentVersion("app.js"),
    styleCss: contentVersion("style.css"),
    buildAt: new Date().toISOString(),
  });
});

/**
 * 清空服务端接口缓存。
 *
 * 背景：设置页的「清除接口缓存」按钮原先只清了浏览器 localStorage，
 * 而服务端 listCache/sheetCache/altCache 的 TTL 最长 60 分钟 ——
 * 音源插件更新后，用户清了半天缓存还是拿到旧数据，行为与按钮文案不符。
 *
 * 安全：这是公开服务，任何人都能调就会变成「刷缓存放大上游压力」的武器
 * （每次调用都让所有后续请求重新打上游）。
 * 因此用窗口计数保护：全局每窗口最多 3 次（约 1 秒），超过返回 429。
 * 这里刻意用全局桶而不是 per-IP —— per-IP 会被伪造 IP 无限刷（每个假 IP 各得 3 次），
 * 反而放大上游压力；全局桶的代价是极端情况下一个高频调用者会短暂影响他人，
 * 但窗口只有 1 秒，正常用户点一次就够用。
 */
app.post("/api/clear-cache", (req, res) => {
  const now = Date.now();
  if (!clearCacheWindow || now - clearCacheWindow.start > RATE_WINDOW) {
    clearCacheWindow = { start: now, count: 0 };
  }
  clearCacheWindow.count++;
  if (clearCacheWindow.count > 3) {
    return res.status(429).json({ error: "清缓存过于频繁，请稍后再试" });
  }
  const before = listCache.size + sheetCache.size + altCache.size;
  clearApiCaches();
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, cleared: before });
});

/**
 * 小说书源清单（阅读 / Legado 可网络导入）。
 *
 * 只返回核验过的静态订阅地址，服务端不代为抓取书源内容：
 *  - 避免把本站变成任意 URL 代理（SSRF 面）；
 *  - 书源规则由阅读 App 解析执行，本站既不需要也不应该解释它。
 * 数量与核验日期随代码一起维护，文案上不声称「实时」。
 * legado:// scheme 的 src 必须 encodeURIComponent，否则 URL 里的 ? & 会被当成 scheme 自身参数。
 */
const NOVEL_SOURCES_VERIFIED_AT = "2026-12-04";
const NOVEL_SOURCES = [
  { name: "XIU2 精品", url: "https://raw.githubusercontent.com/XIU2/Yuedu/master/shuyuan", count: 22, note: "规则简洁、维护活跃，适合入门" },
  { name: "XIU2 CDN 镜像", url: "https://cdn.jsdelivr.net/gh/XIU2/Yuedu@master/shuyuan", count: 22, note: "与 XIU2 同源，raw 被墙时可换此条" },
  { name: "tickmao", url: "https://cdn.jsdelivr.net/gh/tickmao/Novel@master/sources/legado/full.json", count: 380, note: "数量适中，规则较新" },
  { name: "aoaostar 全量", url: "https://legado.aoaostar.com/sources/b778fe6b.json", count: 3907, note: "量大，建议先禁用一半再逐条启用" },
  { name: "yckceo", url: "https://www.yckceo.com/yuedu/shuyuans/json/id/489.json", count: 534, note: "中文站点，源较全" },
  { name: "Gitee YiJieSS", url: "https://gitee.com/YiJieSS/Yuedu/raw/master/bookSource.json", count: 30, note: "Gitee 托管，国内访问快" },
].map((s) => ({ ...s, scheme: `legado://import/bookSource?src=${encodeURIComponent(s.url)}` }));
/**
 * 免配置直用清单：从上面 6 份订阅里筛掉「需登录 / 需手填 Cookie / 默认禁用 /
 * 规则不全 / 响应慢于 15 秒 / 站点重复」的源，生成一份导入即用的合并清单。
 * 构建产物落在 public/novel-ready.json（约 200 条），服务端启动时读入内存，
 * 通过 /api/novel/ready 以 JSON 数组返回（阅读 App 网络导入要求顶层是数组）。
 */
let novelReadyCache = null;
function novelReadyData() {
  if (novelReadyCache === null) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(__dirname, "public", "novel-ready.json"), "utf8"));
      novelReadyCache = Array.isArray(parsed) ? parsed : [];
    } catch {
      novelReadyCache = [];
    }
  }
  return novelReadyCache;
}
app.get("/api/novel/ready", (req, res) => {
  const data = novelReadyData();
  if (!data.length) return res.status(404).json({ error: "免配置清单暂不可用" });
  res.setHeader("Cache-Control", "no-store");
  res.json(data);
});
app.get("/api/novel/sources", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    verifiedAt: NOVEL_SOURCES_VERIFIED_AT,
    ready: { path: "/api/novel/ready", count: novelReadyData().length },
    sources: NOVEL_SOURCES,
  });
});
// 在线听书：只列「实测能取到无加密直链 + 浏览器能播」的公开有声书。
// 番茄/猫耳/蜻蜓/喜马拉雅等源要么 CENC/DRM 加密、要么上游 403，前端播不出来，
// 不列进来避免用户点了没声音。keyword 直接喂给现有 /api/search。
const AUDIOBOOK_PLATFORM = "Internet Archive";
const AUDIOBOOK_PICKS = [
  { keyword: "The Three-Body Problem", label: "三体", note: "刘慈欣 · 英文有声" },
  { keyword: "Dream of the Red Chamber", label: "红楼梦", note: "公版名著 · 英文有声" },
  { keyword: "Pride and Prejudice", label: "傲慢与偏见", note: "Austen · 英文有声" },
  { keyword: "Jane Eyre", label: "简·爱", note: "Bronte · 英文有声" },
  { keyword: "Journey to the West", label: "西游记", note: "古典名著 · 英文有声" },
];
// 国内音源（猫耳/网易云/QQ音乐/哔哩哔哩/5sing/好听轻音乐）的音频均为 DRM/CENC 加密，
// 实测网页端播不出来。本地区只列平台，不放点了没声音的书卡。
const AUDIOBOOK_LOCAL_PLATFORMS = [
  "猫耳FM", "Z·网易云", "Z·QQ音乐", "Z·哔哩哔哩", "5sing", "好听轻音乐",
];
// 按平台分组：国际=公开馆藏可播；本地=加密平台仅展示。
// 顶层 platform / picks 保留给旧版前端与回归脚本，避免升级时白屏。
const AUDIOBOOK_GROUPS = [
  {
    id: "international", label: "国际平台", tag: "公开馆藏 · 可直接播",
    platform: AUDIOBOOK_PLATFORM, picks: AUDIOBOOK_PICKS,
    hint: "MP3 直链无加密，点击书卡切到搜索页自动播放；走本站代理，支持倍速。",
  },
  {
    id: "local", label: "本地平台", tag: "音频加密 · 网页端不可播",
    platform: "", picks: [], platforms: AUDIOBOOK_LOCAL_PLATFORMS,
    hint: "国内音源音频均为 DRM / CENC 加密，本站无法解码，故不提供在线播放。要听这些平台的内容，请到对应 App 内收听。",
  },
];
app.get("/api/novel/audiobooks", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    platform: AUDIOBOOK_PLATFORM,
    picks: AUDIOBOOK_PICKS,
    groups: AUDIOBOOK_GROUPS,
  });
});

app.get("/api/plugins", cachedList(LIST_TTL["/api/plugins"]), (req, res) => {
  res.json({
    plugins: plugins.map((p) => ({
      name: p.name,
      version: p.instance.version,
      hash: p.hash,
      methods: Object.keys(p.instance).filter((k) => typeof p.instance[k] === "function"),
    })),
  });
});

/** 搜索：并发调用所有支持 search 的插件 */
app.get("/api/search", cachedList(LIST_TTL["/api/search"]), async (req, res) => {
  const { keyword, platform, page = "1" } = req.query;
  // type 白名单：插件的 search 内部按 type 分支（music / album / artist / sheet），
  // 非法值会落进最后的 else 分支被当成别的类型 —— 静默给错结果。
  const type = ["music", "album", "artist", "sheet"].includes(req.query.type) ? req.query.type : "music";
  if (!keyword) return res.json({ data: [] });
  const allowed = platform ? String(platform).split(",").filter(Boolean) : null;
  const targets = allowed
    ? plugins.filter((p) => allowed.includes(p.name) && typeof p.instance.search === "function")
    : plugins.filter((p) => typeof p.instance.search === "function");

  const results = await Promise.all(
    targets.map(async (p) => {
      try {
        // 单源搜索 8s 超时：正常源 2s 内返回，失效源不必让用户等满 15s
        const r = await withTimeout(p.instance.search(keyword, normalizePage(page), type), 8000);
        const data = safeItems(r?.data);
        // 归一化为播放器需要的字段
        return {
          platform: p.name,
          // 与其它分页接口同语义：插件不返回 isEnd 时不能当成已到底，
          // 否则顶层 allEnd 会被算成 true，「加载更多」按钮直接消失。
          // 由前端空页终止收敛。
          isEnd: r?.isEnd ?? false,
          data: data.map((item) => normalizeSearchItem(item, p.name, type)),
        };
      } catch (e) {
        // 分组级错误要人话化：这是用户最常看到的错误位置（搜索结果里每个失效音源都显示它）。
        // 直接透传 e.message 会让界面上出现 "Request failed with status code 404" 这种英文天书。
        const { message } = friendlyError(e, "该音源暂时不可用");
        return { platform: p.name, error: message, data: [] };
      }
    }),
  );
  const visible = results.filter((r) => r.data.length || r.error);
  // 顶层分页信号：空结果的分组会被上面的 visible 过滤掉，
  // 但它们携带的 isEnd:true 是「该源没有下一页」的唯一证据。丢掉它以后
  // 前端 groups 里旧分组仍是 isEnd:false，「加载更多」永远点不完。
  // 失败的源不计入判断（它们没机会给出分页信号），否则一个失效源就能让按钮永不消失。
  const allEnd = results.every((r) => r.error || r.isEnd !== false);
  // 全源失败时打标记：cachedList 不缓存这种结果，避免短暂网络故障被缓存成 10 分钟"无结果"
  res.json({ data: visible, _allFailed: visible.length > 0 && visible.every((r) => r.error), allEnd });
});

/**
 * 抓取 URL 文本（最多 limit 字节），用于探测「二次解析 API」。
 * 只放行白名单域名 + 拦截内网，语义与代理一致，避免引入 SSRF。
 */
function fetchText(targetUrl, limit = 512 * 1024, redirects = 5) {
  return new Promise((resolve) => {
    if (redirects <= 0) return resolve(null); // 防止自环/互环重定向无限占用 socket
    let u;
    try { u = new URL(targetUrl); } catch { return resolve(null); }
    if (!/^https?:$/.test(u.protocol) || isPrivateAddress(u.hostname) || !isAllowedProxyHost(u.hostname)) {
      return resolve(null);
    }
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.get(u, { headers: { "User-Agent": "Mozilla/5.0", Range: `bytes=0-${limit - 1}` }, lookup: safeLookup }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        let next;
        try { next = new URL(r.headers.location, u); } catch { return resolve(null); }
        if (isPrivateAddress(next.hostname) || !isAllowedProxyHost(next.hostname)) return resolve(null);
        return resolve(fetchText(next.href, limit, redirects - 1));
      }
      let buf = "";
      r.setEncoding("utf8");
      r.on("data", (c) => { if (buf.length < limit) buf += c; });
      r.on("end", () => resolve(buf));
      r.on("error", () => resolve(null));
    });
    req.setTimeout(8000, () => { req.destroy(); resolve(null); });
    req.on("error", () => resolve(null));
  });
}

/**
 * 解析插件返回的「伪音频地址」：
 * 部分插件（如 Z·哔哩哔哩）的 getMediaSource 返回的是一个 JSON 解析 API（如 suol.cc/parse/audio），
 * 而非真实音频。浏览器直接播放会得到 JSON。这里探测并提取真实音频 URL。
 */
async function resolveMediaUrl(result) {
  if (!result?.url) return result;
  let u;
  try { u = new URL(result.url); } catch { return result; }
  // 常见音频扩展名直接视为真实地址
  if (/\.(mp3|m4a|m4s|aac|flac|ogg|wav|opus)(\?|$)/i.test(u.pathname)) return result;
  // 抓取内容判断：JSON 则尝试提取音频地址字段
  const text = await fetchText(result.url);
  if (!text) return result;
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return result;
  try {
    const data = JSON.parse(trimmed);
    const candidates = [
      data?.data?.audio_url, data?.data?.url, data?.data?.playurl,
      data?.audio_url, data?.url, data?.playurl,
      data?.data?.backupUrls?.[0],
    ].filter((x) => typeof x === "string" && /^https?:\/\//.test(x));
    if (!candidates.length) return { ...result, resolveNote: "解析 API 未返回音频地址" };
    // 逐个尝试候选：优先选白名单内、公网可达的真实地址，避免首个候选被拦截就放弃
    let real = null, realHost = "", blocked = [];
    for (const c of candidates) {
      // 候选 URL 可能格式非法（如缺协议）→ new URL 会抛 SyntaxError。
      // 这个 catch 在整个函数的外层 try 里，一旦抛出就会中断候选循环，
      // 导致后面所有合法候选都被跳过 —— 必须逐个候选单独兜住。
      let host;
      try {
        host = new URL(c).hostname;
      } catch {
        blocked.push("(URL 格式非法)");
        continue;
      }
      if (isPrivateAddress(host)) { blocked.push(host + "(内网)"); continue; }
      if (!isAllowedProxyHost(host)) { blocked.push(host); continue; }
      real = c; realHost = host; break;
    }
    if (!real) {
      return { ...result, resolveNote: `真实音频域名均不在白名单: ${blocked.join(", ")}` };
    }
    // 合并 headers：优先保留解析 API 给的 Referer，但 B站 CDN 通常需要 bilibili Referer
    const headers = { ...(result.headers || {}) };
    if (/bilivideo\.|bilibili/.test(realHost) && !headers.Referer) {
      headers.Referer = "https://www.bilibili.com/";
    }
    return { ...result, url: real, headers, resolvedFromApi: true };
  } catch {
    return result;
  }
}

/**
 * 探测音频的**真实时长**（秒）。
 *
 * 为什么需要：song.duration 常常不是音频时长。
 * B 站搜索结果给的是**整个视频的时长**（合集视频动辄 6~7 小时），
 * 而实际下发的音轨只有单首/单个分P 的长度（几分钟后）。
 * 用它做试听判定会得出「6MB ÷ 23462s ≈ 244 B/s ≪ 8KB/s → 试听片段」，
 * 于是一个完整的 227 秒音频被误标成 30 秒试听，还触发无谓的自动换源。
 *
 * 做法：Range 取文件头 64KB，解析 MP4 容器里的 mvhd box 拿 duration/timescale。
 * B 站的 m4s 把 moov 放在**文件头**（实测偏移 36~40 字节），所以 64KB 足够。
 * 只支持 MP4/M4A（ISO BMFF）；其它格式（mp3 等）返回 null，调用方回退到 song.duration。
 *
 * 返回 null 表示「探不到」（网络失败 / 非 MP4 / moov 不在头部），不是 0。
 */
/**
 * 一次 Range 请求同时拿到音频的**总字节数**与**真实时长**。
 *
 * 为什么合并：
 * - 原来分两次探测（probeAudioSize 走 HEAD、probeAudioDuration 走 Range GET），
 *   同一个 URL 发了两个请求。多音源并行时这个往返很明显。
 * - Range 响应的 Content-Range 尾部就是总大小（`bytes 0-65535/12345678`），
 *   一次请求就够，不必再单独 HEAD。
 *
 * 时长的意义：song.duration 常常不是音频时长。B 站搜索结果给的是**整个视频的时长**
 * （合集视频 6~7 小时），而实际下发的音轨只有单首/单个分P 的长度（几分钟后）。
 * 用它做试听判定会得出「6MB ÷ 23462s ≈ 244 B/s ≪ 8KB/s → 试听片段」，
 * 于是一个完整的 227 秒音频被误标成 30 秒试听，还触发无谓的自动换源。
 *
 * 时长来源：MP4 容器的 mvhd box。B 站的 m4s 把 moov 放在**文件头**
 * （实测偏移 36~40 字节），所以取前 64KB 足够；只支持 MP4/M4A，
 * 其它格式返回 duration=null，调用方回退到 song.duration。
 *
 * @returns {Promise<{size: number|null, duration: number|null}>}
 *          两个字段都可能为 null（网络失败/非 MP4/上游不支持 Range）
 */
function probeAudioInfo(targetUrl, headers = {}) {
  return new Promise((resolve) => {
    let target;
    try { target = new URL(targetUrl); } catch { return resolve({ size: null, duration: null }); }
    // **m3u8 是 HLS 播放列表，不是媒体文件** —— 对它做 Range/HEAD 探测没有意义：
    // 拿到的要么是播放列表文本，要么是分片清单，算不出音频大小与时长。
    // 猫耳FM/咪咕等 HLS 音源直接跳过探测（judgeTrial 对它们靠 URL 路径判定）。
    if (/\.m3u8(\?|$|#)/i.test(targetUrl)) {
      return resolve({ size: null, duration: null });
    }
    if (!/^https?:$/.test(target.protocol) || isPrivateAddress(target.hostname) || !isAllowedProxyHost(target.hostname)) {
      return resolve({ size: null, duration: null });
    }
    const reqHeaders = { ...headers, "User-Agent": headers["User-Agent"] || "Mozilla/5.0" };
    // Range 取头部：moov 在 B 站文件的前 40 字节内，64KB 足够覆盖
    reqHeaders.Range = "bytes=0-65535";
    // 必须按当前 URL 选协议模块：跨 http/https 重定向时沿用初始 mod 会同步抛
    // ERR_INVALID_PROTOCOL，且 rejection 未被捕获会让 /api/url 永久挂起。
    const fetchInfo = (urlObj, redirects) =>
      new Promise((r) => {
        const mod = urlObj.protocol === "https:" ? https : http;
        const req = mod.request(urlObj, { method: "GET", headers: reqHeaders, lookup: safeLookup }, (response) => {
          // B 站 CDN 会 302 换镜像节点（upos-sz-mirrorXXX.bilivideo.com），
          // 不跟重定向就会拿到 3xx → 探测直接失败。
          if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && redirects > 0) {
            response.resume();
            let next;
            try { next = new URL(response.headers.location, urlObj); } catch { return r({ size: null, duration: null }); }
            if (!/^https?:$/.test(next.protocol) || isPrivateAddress(next.hostname) || !isAllowedProxyHost(next.hostname)) {
              return r({ size: null, duration: null });
            }
            return r(fetchInfo(next, redirects - 1));
          }
          // 非 2xx 响应（403/404/500 的错误页）也常带 Content-Length，
          // 拿它当音频大小会把整首歌误判成试听片段（几百字节 / 200 秒 ≪ 8KB/s）。
          const status = Number(response.statusCode) || 0;
          if (status < 200 || status >= 300) {
            response.resume();
            return r({ size: null, duration: null });
          }
          // 总大小：Content-Range 的 `/total` 优先（Range 响应里 content-length 只是这一段的长度）
          let size = null;
          const range = response.headers["content-range"];
          if (range) {
            const m = String(range).match(/\/(\d+)\s*$/);
            if (m) size = Number(m[1]);
          }
          if (!size) size = Number(response.headers["content-length"]) || null;
          const chunks = [];
          let total = 0;
          response.on("data", (c) => {
            total += c.length;
            // 最多收 128KB：防止上游无视 Range 硬发整个文件把内存吃光
            if (total <= 128 * 1024) chunks.push(c);
          });
          response.on("end", () => {
            let duration = null;
            try { duration = parseMp4Duration(Buffer.concat(chunks)); } catch { duration = null; }
            r({ size, duration });
          });
          response.on("error", () => r({ size, duration: null }));
        });
        req.setTimeout(6000, () => { req.destroy(); r({ size: null, duration: null }); });
        req.on("error", () => r({ size: null, duration: null }));
        req.end();
      });
    // catch 兜底：任何异常都必须 resolve，否则外层 await 永久挂起
    fetchInfo(target, 3)
      .catch(() => ({ size: null, duration: null }))
      .then(async (info) => {
        // Range 探测没拿到 size 时回退到 HEAD：
        // 有些音源（mp3 等非 MP4 容器）不支持 Range，或上游忽略 Range 直接返回全量。
        // 这时 size 仍有用（judgeTrial 要靠它算码率），只是拿不到精确时长。
        if (info.size === null) {
          const fallback = await withTimeout(probeAudioSize(targetUrl, headers), 6000).catch(() => null);
          if (fallback) info.size = fallback;
        }
        resolve(info);
      });
  });
}

/**
 * 从 ISO BMFF（MP4/M4A）字节流里解析时长。
 * 只取 mvhd box 的 timescale 与 duration —— 不解 trak/stsd，避免为一个时长
 * 拉全量索引。找不到 mvhd 返回 null（调用方回退）。
 */
function parseMp4Duration(buf) {
  if (!buf || buf.length < 32) return null;
  // moov 可能在文件头，也可能在文件尾（有的封装把 moov 放最后）。
  // 这里只扫已取到的字节里有没有 mvhd；找不到就返回 null（不猜）。
  // 注意 indexOf 命中的是 **type 字段**的起始位置，不是 box 起点（box 起点在 i-4）。
  // mvhd 的字段布局（type 起算）：
  //   +0 type(4) | +4 version(1) | +5 flags(3) | +8 creation(4) | +12 modification(4)
  //   | +16 timescale(4) | +20 duration(4)      ← version 0
  //   version 1 则是 creation/modification 各 8 字节：timescale@+24, duration@+28(8B)
  const idx = buf.indexOf("mvhd");
  if (idx < 0) return null;
  const version = buf[idx + 4];
  let timescale = 0;
  let duration = 0;
  if (version === 1) {
    if (idx + 36 > buf.length) return null;
    timescale = buf.readUInt32BE(idx + 24);
    duration = Number(buf.readBigUInt64BE(idx + 28));
  } else {
    if (idx + 24 > buf.length) return null;
    timescale = buf.readUInt32BE(idx + 16);
    duration = buf.readUInt32BE(idx + 20);
  }
  // **分段 MP4（fragmented）**：mvhd 的 duration 恒为 0，真实时长在 mehd box 的
  // fragment_duration 里。B 站的 m4s 既有普通封装也有分段封装（实测同一插件
  // 两种都遇到：BV1q4FTeBEMj 的 mvhd.duration=226836，BV11A411D7vf 的 mvhd.duration=0
  // 而 mehd.fragment_duration=143592 → 143.6 秒，与歌曲声明的 144 秒吻合）。
  // 不回退读 mehd 的话，这类文件一律探不到时长 → 退回 song.duration → 试听误判复发。
  if ((!timescale || !duration) && timescale) {
    const mehdIdx = buf.indexOf("mehd");
    if (mehdIdx >= 0 && mehdIdx + 12 <= buf.length) {
      const mehdVersion = buf[mehdIdx + 4];
      const frag =
        mehdVersion === 1
          ? Number(buf.readBigUInt64BE(mehdIdx + 8))
          : buf.readUInt32BE(mehdIdx + 8);
      if (frag > 0) duration = frag;
    }
  }
  if (!timescale || !duration) return null;
  const seconds = duration / timescale;
  // 合理区间：0.1s ~ 24h。异常值说明解析错位，宁可不给也不要给错的
  if (!Number.isFinite(seconds) || seconds < 0.1 || seconds > 86400) return null;
  return Math.round(seconds * 1000) / 1000;
}

/** 解析带重定向的音频 HEAD/Range 请求，返回文件总字节数 */
function probeAudioSize(targetUrl, headers = {}) {
  return new Promise((resolve) => {
    let target;
    try { target = new URL(targetUrl); } catch { return resolve(null); }
    if (!/^https?:$/.test(target.protocol) || isPrivateAddress(target.hostname) || !isAllowedProxyHost(target.hostname)) {
      return resolve(null);
    }
    const done = (size) => resolve(size || null);
    const fetchSize = (urlObj, redirects, useRange) =>
      new Promise((r) => {
        // 必须按当前 URL 选协议模块：跨 http/https 重定向时沿用初始 mod 会同步抛
        // ERR_INVALID_PROTOCOL，且 rejection 未被捕获会让 /api/url 永久挂起。
        const mod = urlObj.protocol === "https:" ? https : http;
        const reqHeaders = { ...headers, "User-Agent": headers["User-Agent"] || "Mozilla/5.0" };
        if (useRange) reqHeaders.Range = "bytes=0-0";
        const req = mod.request(urlObj, { method: useRange ? "GET" : "HEAD", headers: reqHeaders, lookup: safeLookup }, (response) => {
          if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && redirects > 0) {
            response.resume();
            let next;
            try { next = new URL(response.headers.location, urlObj); } catch { return r(null); }
            if (!/^https?:$/.test(next.protocol) || isPrivateAddress(next.hostname) || !isAllowedProxyHost(next.hostname)) {
              return r(null);
            }
            return r(fetchSize(next, redirects - 1, useRange));
          }
          // 非 2xx 响应（403/404/500 的错误页）也常带 Content-Length，
          // 拿它当音频大小会把整首歌误判成试听片段（几百字节 / 200 秒 ≪ 8KB/s）。
          // 重定向已在上面处理，这里只接受真正的成功响应（含 206 分段）。
          const status = Number(response.statusCode) || 0;
          if (status < 200 || status >= 300) {
            response.resume();
            return r(null);
          }
          let size = Number(response.headers["content-length"]) || null;
          const range = response.headers["content-range"];
          if (range) {
            const m = String(range).match(/\/(\d+)/);
            if (m) size = Number(m[1]);
          }
          response.resume();
          response.on("end", () => r(size));
          response.on("error", () => r(size));
        });
        req.setTimeout(6000, () => { req.destroy(); r(null); });
        req.on("error", () => r(null));
        req.end();
      });
    // catch 兜底：任何异常都必须 resolve，否则外层 await probeAudioSize 永久挂起
    fetchSize(target, 3, false)
      .then((size) => (size ? size : fetchSize(target, 3, true)))
      .then(done)
      .catch(() => resolve(null));
  });
}

/**
 * 时长归一化：部分插件返回毫秒（猫耳FM、Z·酷狗实测全是毫秒），部分返回秒。
 *
 * 判据不能用固定阈值（试过 10000 和 1000，都有副作用）：
 *  - 阈值 10000 → 20 分钟以上的长音频（猫耳FM 的有声书约 2 小时）被当成毫秒折掉
 *  - 阈值 1000  → 同样误伤长音频，界面显示成 7 秒、judgeTrial 还会误判成试听片段
 * 正确做法是按数量级判定：毫秒值必然 ≥ 3 小时（10800000 毫秒），
 * 而真实秒值再长也极少超过 6 小时（21600 秒）。取 100000 为界：
 *  - 100000 以下 → 一定是秒（100000 秒 = 27.7 小时，不存在这种单曲）
 *  - 100000 以上 → 按毫秒折算（100000 毫秒 = 100 秒，是合理的单曲下限）
 */
function toSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n > 100000 ? n / 1000 : n;
}

/**
 * 分页参数归一：插件只接受正整数页码。
 * 直接 Number(page) 的问题：
 *  - "abc" → NaN，插件收到 NaN 页码可能返回异常结果或抛错
 *  - ""    → 0（第 0 页，语义无效）
 *  - "-5"  → 负数；"1e999" → Infinity
 * 统一夹到 [1, 100]，非法值一律回落到第 1 页。
 */
function normalizePage(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  const i = Math.floor(n);
  return i > 100 ? 100 : i;
}

/**
 * 安全解析 query 里的 JSON 参数。
 * 直接 JSON.parse 的问题：
 *  - 参数缺失 → JSON.parse(undefined) 抛 SyntaxError → 路由返回 500 + 内部错误信息
 *  - 参数畸形 → 同样 500，用户看到的是 "Expected property name" 这类天书
 *  - 参数超长 → 交给 JSON.parse 解析超大字符串，白耗 CPU
 * 返回 null 表示解析失败，调用方据此回 400/空结果，而不是抛 500。
 */
function safeParseJsonParam(value, maxLen = 64 * 1024) {
  if (typeof value !== "string" || !value) return null;
  if (value.length > maxLen) return null;
  try {
    const parsed = JSON.parse(value);
    // 必须是普通对象：数组/数字/布尔传给插件没有意义（插件期望 {id, title, ...} 这类对象）
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** 试听片段判定：网易云试听 CDN 路径，或字节数明显小于标称时长所需 */
function judgeTrial(url, size, durationSeconds) {
  // jd-musicrep-ts 是网易云「试听片段」专用路径；正常完整版在 jdymusic/obj 等路径
  if (/jd-musicrep-ts|musicrep-ts/i.test(url)) return true;
  if (size && durationSeconds > 0) {
    // 最低码率的完整 MP3 也约 16KB/s；低于 8KB/s 视为片段（留足余量）
    if (size / durationSeconds < 8000) return true;
  }
  return false;
}

/** 获取播放地址 */
app.post("/api/url", async (req, res) => {
  const { platform, song, quality = "standard" } = req.body;
  // 参数校验先于能力校验：缺参数是 400（请求不合法），
  // 音源不存在/不支持才是 404（资源不存在）。
  if (!platform || typeof platform !== "string" || !platform.trim()) {
    return res.status(400).json({ error: "缺少参数 platform（音源名称）", status: 400 });
  }
  if (!song || typeof song !== "object" || Array.isArray(song)) {
    return res.status(400).json({ error: "缺少参数 song（歌曲信息）", status: 400 });
  }
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin) return res.status(404).json({ error: `音源「${platform}」不存在`, status: 404 });
  if (typeof plugin.instance.getMediaSource !== "function") {
    return res.status(404).json({ error: "该音源不支持播放", status: 404 });
  }
  try {
    let result = await withTimeout(plugin.instance.getMediaSource(song, quality));
    if (!result?.url) return res.status(404).json({ error: "未找到音源（可能需要 VIP 或已下架）" });
    // 处理「二次解析 API」型音源（如 Z·哔哩哔哩返回 suol.cc 的解析接口）
    // 这两步都是网络请求（代理解析、HEAD 探测），必须各自加超时：
    // withTimeout 只包住了插件调用，上游解析接口或音频站挂住时整个请求会无限期挂着，
    // 浏览器 fetch 一直等 → 播放条永远停在「解析中」，用户连失败提示都看不到。
    result = await withTimeout(resolveMediaUrl(result), 12000);
    if (result.resolveNote) console.warn("[url] 二次解析提示:", result.resolveNote, result.url);
    // **一次探测同时拿大小与真实时长**（Range 请求，Content-Range 尾部就是总大小）。
    // 真实时长优先：song.duration 未必是音频时长。
    // B 站搜索结果给的是整个视频的时长（合集视频 6~7 小时），而实际音轨只有
    // 单首/单个分P 的长度（几分钟后）。拿它判试听会算出 244 B/s ≪ 8KB/s →
    // 完整的 227 秒音频被误标成「30 秒试听」，还触发一轮无谓的自动换源。
    // MP4 容器能从 mvhd 拿到精确时长，探不到才回退到 song.duration。
    const probe = await withTimeout(probeAudioInfo(result.url, result.headers || {}), 9000);
    const size = probe.size;
    const realDuration = probe.duration;
    const effectiveDuration = realDuration || toSeconds(song?.duration);
    const trial = judgeTrial(result.url, size, effectiveDuration);
    res.json({
      ...result,
      isTrial: trial,
      fileSize: size || undefined,
      // 真实音频时长（秒）。前端用它显示时长/剩余时间，别再用 song.duration ——
      // 那个是「视频总长」，与用户听到的音频长度不符。
      duration: realDuration || undefined,
      // 声明时长与实测时长差距过大时，把声明值也带回去，前端可提示「视频总长 X」
      durationDeclared: realDuration && song?.duration ? toSeconds(song.duration) : undefined,
    });
  } catch (e) {
    // QQ 音乐匿名请求拿不到 vkey（上游 104003），真源需要登录票据。
    // 明确告诉用户正在自动换源，避免泛泛的「稍后重试」让人以为复活失败。
    if (platform === "Z·QQ音乐") {
      return res.status(502).json({ error: "QQ音乐播放需要登录态，正在自动换源到可用音源" });
    }
    sendError(res, e, "获取播放链接失败，请稍后再试");
  }
});

/** 换源：按标题/歌手在其他音源搜索，找可播放的完整版（结果缓存 5 分钟） */
const altCache = new Map();
function normalizedTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\s（）()\[\]【】·、,，:：-]/g, "")
    .replace(/live|现场版|伴奏|ktv|remix/g, "");
}
function titleScore(candidate, title, artist) {
  const nt = normalizedTitle(title);
  const nc = normalizedTitle(candidate.title);
  if (!nt || !nc) return 0;
  let score = nc === nt ? 100 : nc.includes(nt) || nt.includes(nc) ? 70 : 0;
  if (!score) return 0;
  const na = String(artist || "").split(/[\/、,，]/)[0].toLowerCase();
  if (na && String(candidate.artist || "").toLowerCase().includes(na)) score += 20;
  // 原唱完整版优先：伴奏/纯音乐/翻唱/live/现场 等派生版本降权，避免自动换源切到伴奏
  const raw = String(candidate.title || "");
  if (/伴奏|纯音乐|纯伴奏|inst\.?|翻唱|cover|live|现场|ktv|DJ|remix/i.test(raw)) score -= 45;
  // 标题越接近原曲名越优先（"稻香" > "稻香 周杰伦 纯伴奏"）
  if (nc.length > nt.length * 1.8) score -= 15;
  return score;
}
app.post("/api/url-alt", async (req, res) => {
  const { title, artist, platform, quality = "standard" } = req.body;
  if (!title || typeof title !== "string" || !title.trim()) {
    return res.status(400).json({ error: "缺少参数 title（歌名）", status: 400, data: [] });
  }
  const key = `${title}::${artist || ""}::${platform || ""}::${quality}`;
  const altGen = cacheGeneration;
  const cached = altCache.get(key);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) return res.json({ data: cached.data });

  const targets = plugins.filter(
    (p) => p.name !== platform && typeof p.instance.search === "function" && typeof p.instance.getMediaSource === "function",
  );
  const searchResults = await Promise.all(
    targets.map(async (p) => {
      try {
        const r = await withTimeout(p.instance.search(`${title} ${artist || ""}`.trim(), 1, "music"), 12000);
        const songs = safeItems(r?.data);
        return songs
          .map((s) => ({ platform: p.name, song: s, score: titleScore(s, title, artist) }))
          .filter((x) => x.score >= 70)
          .sort((a, b) => b.score - a.score)
          .slice(0, 2);
      } catch (e) {
        return [];
      }
    }),
  );
  const candidates = searchResults.flat();
  const checked = await Promise.all(
    candidates.map(async (c) => {
      try {
        // 插件可能在热重载后消失，find 返回 undefined → 直接 .instance 会抛 TypeError，
        // 该候选被静默丢弃。这里显式取实例，取不到就跳过。
        const p = c.platform ? plugins.find((x) => x.name === c.platform) : null;
        if (!p || typeof p.instance.getMediaSource !== "function") return null;
        let result = await withTimeout(p.instance.getMediaSource(c.song, quality), 12000);
        if (!result?.url) return null;
        // 同样要加超时：换源候选接口在后台批量探测候选音源，
        // 某一步挂住会让整个 /api/url-alt 无限期挂着，前端换源面板一直转圈。
        result = await withTimeout(resolveMediaUrl(result), 12000);
        // 换源候选的试听判定同样要用真实时长：
        // 用 c.song.duration（可能是整个视频的时长）会把完整音源误判成试听片段，
        // 于是所有候选都被剔除 → 用户点「换源」看到「没有可用的其他音源」。
        const probe = await withTimeout(probeAudioInfo(result.url, result.headers || {}), 9000);
        const candidateDuration = probe.duration || toSeconds(c.song.duration);
        if (judgeTrial(result.url, probe.size, candidateDuration)) return null;
        return {
          platform: c.platform,
          // 必须保留插件私有字段：B站换源靠 bvid/cid/aid 定位视频，
          // 这里手工挑字段会把它们全丢掉 —— 换源结果能播一次，
          // 但用户随后切音质时 /api/url 收到精简 song 就报「缺少视频 BV 号」。
          // keepPluginFields 同时过滤 __proto__ 等危险键。
          song: keepPluginFields(c.song, {
            id: c.song.id,
            // song 内必须带 platform：前端切音质时用 song.platform 请求 /api/url，
            // 缺失会传 platform=undefined → 后端返回「插件不支持播放」，换源后无法切音质。
            platform: c.platform,
            title: c.song.title,
            artist: c.song.artist,
            album: c.song.album || "",
            artwork: c.song.artwork || "",
            duration: toSeconds(c.song.duration),
            _songId: c.song._songId,
          }),
          url: result.url,
          headers: result.headers || {},
          // 这里没有独立的 size 变量 — 探测结果在 probe.size。
          // 曾误写 `size || undefined`：未声明变量抛 ReferenceError，被外层 catch 吞掉，
          // 导致每个通过试听判定的候选在构造返回对象时都被静默丢弃（换源恒 0 候选）。
          fileSize: probe.size || undefined,
          resolvedFromApi: result.resolvedFromApi || false,
        };
      } catch (e) {
        return null;
      }
    }),
  );
  const data = checked.filter(Boolean).slice(0, 6);
  // 找到候选却全部取源失败 = 上游临时故障，不是「这首歌没有可用音源」。
  // 缓存这种空结果会让用户在故障恢复后的 5 分钟内点「候选切换」仍然拿到空列表
  // （对照 /api/search 的 _allFailed：全源失败一律不缓存）。
  const allFailed = candidates.length > 0 && data.length === 0;
  if (!allFailed && cacheGeneration === altGen) cacheSet(altCache, key, { data, ts: Date.now() });
  res.json({ data, ...(allFailed ? { _allFailed: true } : {}) });
});

/** 获取歌词 */
app.post("/api/lyric", async (req, res) => {
  const { platform, song } = req.body;
  if (!platform || typeof platform !== "string" || !platform.trim()) {
    return res.status(400).json({ error: "缺少参数 platform（音源名称）", status: 400, lyric: "" });
  }
  if (!song || typeof song !== "object" || Array.isArray(song)) {
    return res.status(400).json({ error: "缺少参数 song（歌曲信息）", status: 400, lyric: "" });
  }
  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin) return res.status(404).json({ error: `音源「${platform}」不存在`, status: 404, lyric: "" });
  if (typeof plugin.instance.getLyric !== "function") {
    return res.json({ lyric: "" });
  }
  try {
    // 补出 B 站定位资源必需的私有字段（见 mediaItemFromQuery 的同一理由）：
    // 收藏/队列里的歌曲对象可能只有 id，插件拿不到 bvid 就返回空歌词。
    const lyricSong = withBvidFallback(song);
    const result = await withTimeout(plugin.instance.getLyric(lyricSong));
    let lyric = "";
    if (typeof result === "string") lyric = result;
    else if (result?.rawLrc) lyric = result.rawLrc;
    else if (result?.lyric) lyric = result.lyric;
    else if (result?.lrc) lyric = result.lrc;
    // 如果是 URL，复用 fetchText 抓取：白名单 + 内网拦截 + 安全重定向跟随 + 1MB 上限
    // 之前遇到 301/302 直接 reject，导致返回跳转链接的音源歌词永远为空
    if (/^https?:\/\//.test(lyric)) {
      lyric = (await fetchText(lyric, 1024 * 1024)) || "";
    }
    res.json({ lyric });
  } catch (e) {
    // 歌词接口用 200 + 空歌词返回：前端收到空内容会显示「暂无歌词」，
    // 比 500 错误态更贴合实际（大多数情况确实只是这首歌没歌词，不是服务出错）。
    // 但错误信息仍要人话化，否则前端 toast 会弹出「请求参数错误」这种天书。
    // status 一并给出：前端据此区分「本来就没歌词」（无 error）与「上游故障」（有 error）。
    const { message, status } = friendlyError(e, "获取歌词失败");
    res.json({ lyric: "", error: message, status });
  }
});

/** 推荐歌单对象缓存：部分插件(好听轻音乐)把歌曲直接放在歌单.musicList 里 */
const sheetCache = new Map();
const sheetKey = (platform, id) => `${platform}::${id}`;
// Map 容量上限，防止公网滥用导致内存无限增长
const MAX_CACHE = 500;
// 列表缓存的 key 多（每个关键词/平台组合一条），上限要比歌单缓存大；
// 但仍要有上限 —— 攻击者可以用随机关键词把内存撑爆。
const MAX_LIST_CACHE = 800;
function cacheSet(map, key, value, max = MAX_CACHE) {
  // 逐出最旧的一条（Map 保持插入序，keys().next() 就是最早写入的）。
  // 不能用 clear()：一次全清会让整批缓存失效，命中率归零。
  while (map.size >= max) {
    const oldest = map.keys().next();
    if (oldest.done) break;
    map.delete(oldest.value);
  }
  map.set(key, value);
}

/** 推荐歌单分类标签（分组结构）*/
app.get("/api/recommend-tags", cachedList(LIST_TTL["/api/recommend-tags"]), async (req, res) => {
  const { platform } = req.query;
  if (platform) {
    const p = plugins.find((x) => x.name === platform);
    if (!p) return res.status(404).json({ error: `音源「${platform}」不存在`, status: 404 });
    if (typeof p.instance.getRecommendSheetTags !== "function") {
      return res.status(404).json({ error: "该音源不支持推荐分类", status: 404 });
    }
  }
  const targets = platform
    ? plugins.filter((p) => p.name === platform && typeof p.instance.getRecommendSheetTags === "function")
    : plugins.filter((p) => typeof p.instance.getRecommendSheetTags === "function");
  const results = await Promise.all(
    targets.map(async (p) => {
      try {
        const r = await withTimeout(p.instance.getRecommendSheetTags());
        // 插件返回 [{title, data:[{id,title}]}] 或 {data:[...]}
        let groups = Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
        // 归一化：确保每组都有 data 数组
        // 每个分类与分类内的标签都带上 platform —— 前端要靠它判断"这批分类属于哪个源"，
        // 否则用户换源后点旧分类，前端会用错插件去查。
        groups = groups
          .filter((g) => g && (g.title || g.name))
          .map((g) => ({
            title: g.title || g.name || "推荐",
            platform: p.name,
            data: safeItems(g.data).map((t) => ({
              id: t.id,
              title: t.title || t.name || String(t.id),
              platform: p.name,
            })),
          }))
          .filter((g) => g.data.length);
        return { platform: p.name, groups };
      } catch (e) {
        // 同样人话化：推荐页会把每个音源的 error 显示在界面上
        const { message } = friendlyError(e, "该音源暂时不可用");
        return { platform: p.name, error: message, groups: [] };
      }
    }),
  );
  const visible = results.filter((r) => r.groups.length || r.error);
  // 与 /api/search 同语义：全源失败（短暂网络故障）不写缓存，
  // 否则冷门分类会被钉住 30 分钟空结果，上游恢复后用户仍看不到分类。
  res.json({ data: visible, _allFailed: results.length > 0 && results.every((r) => r.error) });
});

/** 按标签获取推荐歌单 */
app.get("/api/recommend-sheets", cachedList(LIST_TTL["/api/recommend-sheets"]), async (req, res) => {
  const { platform, tag, page = "1" } = req.query;
  // tag 缺失/畸形都要挡住：畸形 → JSON.parse 抛错；缺失 → undefined 传给插件同样无效
  const tagItem = safeParseJsonParam(tag);
  if (!tagItem) {
    return res.status(400).json({ error: "缺少参数 tag（推荐分类）", status: 400, data: [] });
  }
  // tag 自带的 platform 才是这批分类真正所属的源；URL 的 platform 是调用方当前选着的源。
  // 两者不一致时用错插件查，必然返回空。tag 无 platform 时退回 URL 的。
  const ownerPlatform = tagItem.platform || platform;
  if (!ownerPlatform) {
    return res.status(400).json({ error: "缺少参数 platform（音源名称）", status: 400, data: [] });
  }
  const ownerPlugin = plugins.find((p) => p.name === ownerPlatform);
  if (!ownerPlugin) {
    return res.status(404).json({ error: `音源「${ownerPlatform}」不存在`, status: 404, data: [] });
  }
  if (typeof ownerPlugin.instance.getRecommendSheetsByTag !== "function") {
    return res.status(404).json({ error: "该音源不支持推荐歌单", status: 404, data: [] });
  }
  try {
    const sheetGen = cacheGeneration;
    const r = await withTimeout(ownerPlugin.instance.getRecommendSheetsByTag({ ...tagItem, platform: ownerPlatform }, normalizePage(page)));
    const rawData = Array.isArray(r)
      ? r
      : Array.isArray(r?.data)
        ? r.data
        : Array.isArray(r?.musicSheets)
          ? r.musicSheets
          : [];
    const data = safeItems(rawData);
    res.json({
      // 多个插件的 getRecommendSheetsByTag 不返回 isEnd；保守当成「还有下一页」，
      // 让前端去请求、由空页终止机制收敛。默认 true 会让这些源只剩第一页。
      isEnd: r?.isEnd ?? false,
      data: data.map((item) => {
        // 缓存完整对象，供 /api/sheet 取回（含 musicList 等插件特有字段）
        // 缓存键必须用 ownerPlatform：写入时与 /api/sheet 取回时的平台要一致，否则永远未命中
        if (cacheGeneration === sheetGen && item.id !== undefined) cacheSet(sheetCache, sheetKey(ownerPlatform, item.id), item);
        const embedded = Array.isArray(item.musicList)
          ? item.musicList
          : Array.isArray(item.data)
            ? item.data
            : [];
        return {
          id: item.id,
          platform: ownerPlatform,
          title: item.title || item.name || "未知歌单",
          artwork: item.artwork || item.picUrl || "",
          description: item.description || "",
          songCount: embedded.length || undefined,
        };
      }),
    });
  } catch (e) {
    sendError(res, e, "加载推荐歌单失败，请稍后再试");
  }
});

/** 榜单列表 */
app.get("/api/toplists", cachedList(LIST_TTL["/api/toplists"]), async (req, res) => {
  const { platform } = req.query;
  if (platform) {
    const plugin = plugins.find((p) => p.name === platform);
    if (!plugin) return res.status(404).json({ error: `音源「${platform}」不存在`, status: 404 });
    if (typeof plugin.instance.getTopLists !== "function") {
      return res.status(404).json({ error: "该音源不支持榜单", status: 404 });
    }
    try {
      const data = await withTimeout(plugin.instance.getTopLists());
      const groups = safeItems(data);
      res.json({
        data: groups.map((g) => {
          const sheets = Array.isArray(g?.musicSheets)
            ? g.musicSheets
            : Array.isArray(g?.data)
              ? g.data
              : [];
          return {
            title: g?.title || g?.name || "榜单",
            data: sheets
              .filter((s) => s && (s.id !== undefined || s._topId !== undefined))
              .map((s) => ({
                id: s.id,
                title: s.title || s.name || "榜单",
                description: s.description || "",
                _topId: s._topId,
              })),
          };
        }),
      });
    } catch (e) {
      sendError(res, e, "加载榜单失败，请稍后再试");
    }
    return;
  }
  // 不指定音源时聚合所有支持榜单的音源（对齐桌面端「榜单广场」）
  const capable = plugins.filter((p) => typeof p.instance.getTopLists === "function");
  if (!capable.length) {
    return res.json({ data: [], platforms: [] });
  }
  const perPlugin = await Promise.all(
    capable.map(async (p) => {
      try {
        const data = await withTimeout(p.instance.getTopLists());
        // 裁剪字段：与 /api/search 等接口保持一致，不把插件原始对象整体透传给前端。
        // 各插件返回结构不一（musicSheets / data / list），统一拍平并只保留榜单必要字段。
        const groups = safeItems(data);
        return {
          platform: p.name,
          groups: groups.map((g) => {
            const sheets = Array.isArray(g?.musicSheets)
              ? g.musicSheets
              : Array.isArray(g?.data)
                ? g.data
                : [];
            return {
              title: g?.title || g?.name || "榜单",
              data: sheets
                .filter((s) => s && (s.id !== undefined || s._topId !== undefined))
                .map((s) => ({
                  id: s.id,
                  title: s.title || s.name || "榜单",
                  description: s.description || "",
                  _topId: s._topId,
                })),
            };
          }),
        };
      } catch (e) {
        // 单个音源失败不影响其它音源：聚合接口的语义是「有多少给多少」
        const { message } = friendlyError(e, "该音源榜单暂不可用");
        return { platform: p.name, groups: [], error: message };
      }
    }),
  );
  const ok = perPlugin.filter((x) => !x.error);
  const failed = perPlugin.filter((x) => x.error);
  // 全部失败时返回 502（临时故障），部分失败时正常返回并带上失败提示
  if (!ok.length && failed.length) {
    return res.status(502).json({ error: "所有音源的榜单都暂时不可用", status: 502, data: [], platforms: [] });
  }
  res.json({
    data: ok.flatMap((x) => x.groups.map((g) => ({ ...g, platform: x.platform }))),
    platforms: ok.map((x) => x.platform),
    ...(failed.length ? { failed: failed.map((x) => ({ platform: x.platform, error: x.error })) } : {}),
  });
});

/** 榜单详情 */
app.get("/api/toplist", cachedList(LIST_TTL["/api/toplist"]), async (req, res) => {
  const { id, page = "1" } = req.query;
  const plugin = requirePlatform(req, res);
  if (!plugin) return;
  if (!requireCapability(res, plugin, "getTopListDetail", "榜单详情")) return;
  if (!requireParam(res, id, "id")) return;
  // 歌曲的 platform 必须用「实际加载这个榜单的音源」。
  // 之前这里写了一个未声明的 platform（作用域里只有 reqPlatform），
  // 一旦有歌曲返回就抛 ReferenceError → 500/502「platform is not defined」——
  // 榜单详情页整个不可用（榜单广场点进去必然失败）。
  // 用 plugin.name 而不是 req.query.platform：requirePlatform 已按 platform 找到插件，
  // plugin.name 就是这个音源的真实名字，二者必然一致。
  const ownerPlatform = plugin.name;
  try {
    // id 缺失或畸形时不能 JSON.parse（会抛 → 500 + 内部错误信息），改回空结果
    const listItem = safeParseJsonParam(id);
    if (!listItem) return res.status(400).json({ error: "参数 id 格式不正确", status: 400 });
    const r = await withTimeout(plugin.instance.getTopListDetail(listItem, normalizePage(page)));
    // 不同插件返回字段不一：musicList / data / list
    // extractSongs 已统一处理 musicList/data/list 三种字段；safeItems 再挡住 null 元素
    const data = safeItems(extractSongs(r));
    res.json({
      data: data.map((item) => keepPluginFields(item, {
        id: item.id,
        platform: ownerPlatform,
        title: item.title || item.name || "未知",
        artist: item.artist || "未知歌手",
        album: item.album || "",
        artwork: item.artwork || item.picUrl || "",
        duration: toSeconds(item.duration),
        _songId: item._songId,
      })),
      // isEnd 缺失时前端无法判断还有没有下一页：保守当作还有更多，
      // 让用户能点「加载更多」（拿不到更多时前端会显示「已到底」）
      isEnd: r?.isEnd ?? false,
    });
  } catch (e) {
    sendError(res, e, "加载榜单详情失败，请稍后再试");
  }
});

/** 榜单详情字段解析（各插件 musicList/data/list 不一） */
function extractSongs(r) {
  return safeItems(
    Array.isArray(r?.musicList)
      ? r.musicList
      : Array.isArray(r?.data)
        ? r.data
        : Array.isArray(r?.list)
          ? r.list
          : [],
  );
}

/** 榜单可用性探测缓存（5 分钟），避免前端点到失效榜单 */
const topListProbe = new Map();
/** 正在进行的探测：同一个榜单并发请求时复用同一个 Promise，避免重复打上游 */
const topListProbing = new Map();
/** 探测并发上限：一次聚合要探测上百个榜单，全并发极易触发上游限流 */
const PROBE_CONCURRENCY = 48;
let probeActive = 0;
const probeQueue = [];

function runProbeSlot(task) {
  return new Promise((resolve) => {
    const run = () => {
      probeActive++;
      Promise.resolve()
        .then(task)
        .then(resolve, resolve)
        .finally(() => {
          probeActive--;
          const next = probeQueue.shift();
          if (next) next();
        });
    };
    if (probeActive < PROBE_CONCURRENCY) run();
    else probeQueue.push(run);
  });
}

function probeTopList(platform, sheet) {
  // 部分插件榜单只有 _topId 没有 id；都用 id 会让它们统一变成 ::undefined 互相污染探测结果
  const key = `${platform}::${sheet.id ?? sheet._topId}`;
  const cached = topListProbe.get(key);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) return Promise.resolve(cached);
  // 同一榜单已在探测中：复用同一个 Promise，不重复打上游
  const inflight = topListProbing.get(key);
  if (inflight) return inflight;

  const plugin = plugins.find((p) => p.name === platform);
  if (!plugin || typeof plugin.instance.getTopListDetail !== "function") {
    return Promise.resolve({ available: false, songCount: 0, ts: Date.now() });
  }

  const probeGen = cacheGeneration;
  const task = runProbeSlot(() =>
    withTimeout(plugin.instance.getTopListDetail(sheet, 1), 8000)
      .then((r) => {
        const songs = extractSongs(r);
        const val = { available: songs.length > 0, songCount: songs.length, ts: Date.now() };
        if (cacheGeneration === probeGen) cacheSet(topListProbe, key, val);
        return val;
      })
      .catch(() => {
        const val = { available: false, songCount: 0, ts: Date.now() };
        if (cacheGeneration === probeGen) cacheSet(topListProbe, key, val);
        return val;
      }),
  );
  topListProbing.set(key, task);
  // 无论成功失败都要清掉 inflight 标记，否则该榜单永远不会再被探测
  const clear = () => topListProbing.delete(key);
  task.then(clear, clear);
  return task;
}

/** 榜单聚合广场：一次返回所有音源的榜单分组（含可用性探测） */
app.get("/api/all-toplists", cachedList(LIST_TTL["/api/all-toplists"]), async (req, res) => {
  const targets = plugins.filter((p) => typeof p.instance.getTopLists === "function");
  let failCount = 0;
  const results = await Promise.all(
    targets
      .map(async (p) => {
        try {
          const raw = await withTimeout(p.instance.getTopLists());
          const rawGroups = safeItems(raw);
          // 并发探测全部榜单可用性，避免串行累积超时
          const groups = await Promise.all(
            rawGroups.map(async (g) => {
              const rawSheets = (Array.isArray(g?.musicSheets) ? g.musicSheets : Array.isArray(g?.data) ? g.data : [])
                .filter((s) => s && (s.id !== undefined || s._topId !== undefined));
              const sheets = await Promise.all(
                rawSheets.map(async (s) => {
                  const probe = await probeTopList(p.name, s);
                  return {
                    id: s.id,
                    title: s.title || s.name || "榜单",
                    description: s.description || "",
                    _topId: s._topId,
                    available: probe.available,
                    songCount: probe.songCount,
                  };
                }),
              );
              return { title: g.title || g.name || "榜单", sheets };
            }),
          );
          const validGroups = groups.filter((g) => g.sheets.length);
          if (!validGroups.length) return null;
          const total = validGroups.reduce((n, g) => n + g.sheets.length, 0);
          const usable = validGroups.reduce((n, g) => n + g.sheets.filter((s) => s.available).length, 0);
          return { platform: p.name, groups: validGroups, total, usable };
        } catch (e) {
          failCount++;
          return null;
        }
      }),
  );
  // 全源异常 = 短暂故障，不缓存空结果；正常无可用榜单仍照常缓存。
  res.json({ data: results.filter(Boolean), _allFailed: targets.length > 0 && failCount === targets.length });
});

/** 从 query 还原歌单对象：优先用前端传来的完整 sheet JSON，否则退回 {id, platform} */
function sheetItemFromQuery(query) {
  // 缓存键要按歌单自己的平台找：缓存写入时用的是歌单所属平台（/api/recommend-sheets），
  // 若这里用调用方的当前平台去查，平台不一致时必然缓存未命中，白白丢掉插件返回的完整歌单对象
  // （完整对象里带 musicList 等插件特有字段，缺失时详情接口只能拿到精简版）。
  const rawItem = safeParseJsonParam(query.sheet);
  const ownerPlatform = rawItem?.platform || query.platform;
  const cached = sheetCache.get(sheetKey(ownerPlatform, query.id));
  const base = cached ? { ...cached } : { id: query.id, platform: ownerPlatform };
  // safeParseJsonParam 内部有长度上限：防止超大 sheet JSON 白耗 CPU 解析
  if (rawItem) {
    return { ...base, ...rawItem, platform: rawItem.platform || ownerPlatform };
  }
  return base;
}

/** 歌单详情 */
app.get("/api/sheet", cachedList(LIST_TTL["/api/sheet"]), async (req, res) => {
  const { platform, id, page = "1" } = req.query;
  // 插件选择以歌单对象自带的 platform 为准：
  // URL 的 platform 只是调用方当时的"当前源"，歌单 JSON 里的才是这张歌单真正所属的平台。
  // 两者不一致时（用户换源后点旧歌单卡片），用错插件去查这个歌单 id 必然返回空。
  const item = sheetItemFromQuery(req.query);
  const ownerPlatform = item.platform || platform;
  const plugin = plugins.find((p) => p.name === ownerPlatform);
  if (!plugin) {
    return res.status(404).json({ error: `音源「${ownerPlatform || "未知"}」不存在`, status: 404, data: [] });
  }
  // 歌单可能整个放在 sheet= 参数里（JSON 串），此时 id 可缺省
  const hasItem = item && item.id !== undefined;
  if (!hasItem && !requireParam(res, id, "id")) return;
  if (typeof plugin.instance.getMusicSheetInfo !== "function") {
    return res.status(404).json({ error: "该音源不支持歌单详情", status: 404, data: [] });
  }
  try {
    const r = await withTimeout(
      plugin.instance.getMusicSheetInfo(item, normalizePage(page)),
    );
    // extractSongs 已统一处理 musicList/data/list 三种字段；safeItems 再挡住 null 元素
    const data = safeItems(extractSongs(r));
    res.json({
      data: data.map((item) => keepPluginFields(item, {
        id: item.id,
        platform: ownerPlatform,
        title: item.title || item.name || "未知",
        artist: item.artist || "未知歌手",
        album: item.album || "",
        artwork: item.artwork || item.picUrl || "",
        duration: toSeconds(item.duration),
        _songId: item._songId,
      })),
      // 与 /api/toplist /api/album 一致：缺省视为还有下一页，由前端空页终止兜底。
      isEnd: r?.isEnd ?? false,
    });
  } catch (e) {
    sendError(res, e, "加载歌单歌曲失败，请稍后再试");
  }
});

/**
 * 专辑 / 歌手详情：对齐桌面端 getAlbumInfo / getArtistWorks。
 * 对象本体从 query 的 JSON 参数还原（插件私有字段必须带上，否则拿不到数据），
 * 同时保留 id/platform 兜底，避免用户直接粘一个只有 id 的链接就 404。
 */
function mediaItemFromQuery(query, key) {
  const raw = safeParseJsonParam(query[key]);
  const platform = raw?.platform || query.platform;
  return withBvidFallback(raw ? { ...raw, platform } : { id: query.id, platform });
}

/**
 * 补出 B 站定位资源必需的私有字段 bvid。
 *
 * B 站插件的 getLyric / getMusicComments 只认 bvid（没有 aid 时），
 * 前端若只传了 id（收藏列表、播放队列、导入的歌单里都是精简对象），
 * 插件拿不到 bvid 就直接返回空 —— 用户看到「暂无歌词」「没有评论」，
 * 其实是请求没带上定位信息，不是真没有。
 *
 * B 站的 id 本身就是 BV 号（搜索结果与分P 列表都是），所以能直接反推。
 * 不修改入参（返回新对象），避免污染调用方的缓存对象。
 */
function withBvidFallback(item) {
  if (!item || typeof item !== "object") return item;
  if (item.bvid) return item;
  if (typeof item.id === "string" && /^BV[0-9A-Za-z]+$/.test(item.id)) {
    return { ...item, bvid: item.id };
  }
  return item;
}
app.get("/api/comment", cachedList(LIST_TTL["/api/comment"] || (LIST_TTL["/api/comment"] = 60 * 1000)), async (req, res) => {
  const { platform, id, page = "1" } = req.query;
  const item = mediaItemFromQuery(req.query, "song");
  const ownerPlatform = item.platform || platform;
  const plugin = plugins.find((p) => p.name === ownerPlatform);
  if (!plugin) {
    return res.status(404).json({ error: `音源「${ownerPlatform || "未知"}」不存在`, status: 404, isEnd: true });
  }
  if (item.id === undefined && !requireParam(res, id, "id")) return;
  if (typeof plugin.instance.getMusicComments !== "function") {
    return res.status(404).json({ error: "该音源不支持评论", status: 404, isEnd: true });
  }
  try {
    const r = await withTimeout(plugin.instance.getMusicComments(item, normalizePage(page)));
    const raw = Array.isArray(r) ? r : (Array.isArray(r?.data) ? r.data : []);
    // 插件返回的评论字段名不统一（昵称/头像/点赞各有多种写法），统一归一化
    const comments = safeItems(raw).map((c) => ({
      id: String(c?.id ?? c?.commentId ?? c?.oid ?? ""),
      nickName: String(c?.nickName ?? c?.nickname ?? c?.userName ?? c?.user?.nickname ?? "匿名用户"),
      avatar: String(c?.avatar ?? c?.avatarUrl ?? c?.user?.avatar ?? ""),
      comment: String(c?.comment ?? c?.content ?? c?.text ?? ""),
      createAt: Number(c?.createAt ?? c?.createTime ?? c?.time ?? 0) || 0,
      like: c?.like ?? c?.likeCount ?? c?.likes ?? null,
    })).filter((c) => c.comment);
    // 缺省与 /api/toplist 保持一致：保守当作还有下一页，
    // 由前端「空页即终止」兜底。默认 true 会让不返回 isEnd 的源失去第二页。
    res.json({ data: comments, isEnd: r?.isEnd ?? false });
  } catch (e) {
    sendError(res, e, "加载评论失败，请稍后再试");
  }
});
app.get("/api/album", cachedList(LIST_TTL["/api/album"]), async (req, res) => {
  const { platform, id, page = "1" } = req.query;
  const item = mediaItemFromQuery(req.query, "album");
  const ownerPlatform = item.platform || platform;
  const plugin = plugins.find((p) => p.name === ownerPlatform);
  if (!plugin) {
    return res.status(404).json({ error: `音源「${ownerPlatform || "未知"}」不存在`, status: 404, album: null });
  }
  // 专辑条目可能整个放在 album= 参数里（JSON 串），此时 id 可缺省
  const hasItem = item && (item.id !== undefined || item.album !== undefined);
  if (!hasItem && !requireParam(res, id, "id")) return;
  if (typeof plugin.instance.getAlbumInfo !== "function") {
    return res.status(404).json({ error: "该音源不支持专辑详情", status: 404, album: null });
  }
  try {
    const r = await withTimeout(plugin.instance.getAlbumInfo(item, normalizePage(page)));
    const rawAlbum = r?.albumItem || {};
    res.json({
      data: safeItems(extractSongs(r)).map((x) => normalizeSearchItem(x, ownerPlatform, "music")),
      album: Object.keys(rawAlbum).length ? normalizeSearchItem(rawAlbum, ownerPlatform, "album") : null,
      // 与 /api/toplist、/api/sheet、/api/comment 一致：不返回 isEnd 的插件
      // 缺省当成「可能还有下一页」，让前端去请求并由空页终止收敛。
      // 这里用 true 会让这些插件永远只有第一页（前端是 r.isEnd !== false 才显示按钮）。
      isEnd: r?.isEnd ?? false,
    });
  } catch (e) {
    sendError(res, e, "加载专辑失败，请稍后再试");
  }
});
app.get("/api/artist", cachedList(LIST_TTL["/api/artist"]), async (req, res) => {
  const { platform, id, page = "1" } = req.query;
  // type 必须白名单：插件的 getArtistWorks 内部是
  // 「if (type === 'music') … else if (type === 'album') …」，
  // 传任意非法值都会落进 else 分支被当成「专辑」——
  // 用户传 type=album2 拿到的却是专辑数据，接口静默给了错的结果。
  // 非法值一律回落成默认的 music。
  const type = req.query.type === "album" ? "album" : "music";
  const item = mediaItemFromQuery(req.query, "artist");
  const ownerPlatform = item.platform || platform;
  const plugin = plugins.find((p) => p.name === ownerPlatform);
  if (!plugin) {
    return res.status(404).json({ error: `音源「${ownerPlatform || "未知"}」不存在`, status: 404 });
  }
  const hasItem = item && (item.id !== undefined || item.artist !== undefined);
  if (!hasItem && !requireParam(res, id, "id")) return;
  if (typeof plugin.instance.getArtistWorks !== "function") {
    return res.status(404).json({ error: "该音源不支持歌手详情", status: 404 });
  }
  try {
    const r = await withTimeout(plugin.instance.getArtistWorks(item, normalizePage(page), type));
    res.json({
      data: safeItems(r?.data).map((x) => normalizeSearchItem(x, ownerPlatform, type)),
      // 同上：缺省 true 会让不返回 isEnd 的音源（猫耳/好听轻音乐等）少掉第二页。
      isEnd: r?.isEnd ?? false,
    });
  } catch (e) {
    sendError(res, e, "加载歌手作品失败，请稍后再试");
  }
});

/** 最新歌曲：聚合各音源的"新歌/最新/飙升"榜单 */
const normalizeSong = (item, platform) => keepPluginFields(item, {
  id: item.id,
  platform,
  title: item.title || item.name || "未知",
  artist: item.artist || "未知歌手",
  album: item.album || "",
  artwork: item.artwork || item.picUrl || "",
  duration: toSeconds(item.duration),
  _songId: item._songId,
});
app.get("/api/latest", cachedList(LIST_TTL["/api/latest"]), async (req, res) => {
  const targets = plugins.filter((p) => typeof p.instance.getTopLists === "function" && typeof p.instance.getTopListDetail === "function");
  let failCount = 0; // 只有真正抛异常的算失败；「没有新歌榜」是正常结果，不该让空结果永不缓存
  const results = await Promise.all(
    targets
      .map(async (p) => {
        try {
          const groups = await withTimeout(p.instance.getTopLists());
          const flat = safeItems(groups).flatMap((g) =>
            safeItems(g?.musicSheets).length ? g.musicSheets : safeItems(g?.data),
          );
          // 挑选"新歌/最新/新曲/飙升/趋势"类榜单
          const target = flat.find((t) => /新歌|最新|新曲|飙升|趋势/.test(t.title || t.name || ""));
          if (!target) return null;
          const r = await withTimeout(p.instance.getTopListDetail(target, 1));
          const songs = safeItems(r?.musicList).length
            ? safeItems(r?.musicList)
            : safeItems(r?.data);
          if (!songs.length) return null;
          return {
            platform: p.name,
            listTitle: target.title || target.name || "最新歌曲",
            data: songs.slice(0, 30).map((s) => normalizeSong(s, p.name)),
          };
        } catch (e) {
          failCount++;
          return null;
        }
      }),
  );
  // 所有 capable 插件都抛异常 = 短暂故障，不缓存；否则（含正常无内容）照常缓存。
  res.json({ data: results.filter(Boolean), _allFailed: targets.length > 0 && failCount === targets.length });
});

/** 音频/图片代理：解决跨域 + 防盗链（白名单域名，防止被当作开放代理） */
const PROXY_ALLOWED_HOSTS = new Set(
  (process.env.PROXY_ALLOWED_HOSTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
);
// 默认放行的音源/CDN 域名（精确匹配或一级后缀匹配）
const DEFAULT_PROXY_HOSTS = [
  // 音乐平台与 CDN
  "music.163.com", "126.net", "kugou.com", "kuwo.cn", "qq.com", "qpic.cn", "gtimg.cn",
  "bilibili.com", "hdslb.com", "biliimg.com", "bilivideo.com", "bilivideo.cn", "biliapi.net", "bilibili.cn", "missevan.com", "yinyuetai.com",
  "5sing.com", "htqyy.com", "gequbao.com", "shuyinfm.com", "lrcgc.com", "followlyrics.com",
  "kugou.com", "music.126.net", "suol.cc",
  "youtube.com", "ytimg.com", "googlevideo.com", "audiomack.com", "suno.ai", "udio.com",
  // 开放音源：Audius 流媒体 302 → creatornode.audius.co → validator.*.r2.cloudflarestorage.com
  // （Cloudflare R2 对象存储，只放行 validator 子域，不放行整个 cloudflare 域）
  // 注意：r2.cloudflarestorage.com 绝不能加进这个列表 —— isAllowedProxyHost 的
  // endsWith("." + domain) 会放行任意 <bucket>.r2.cloudflarestorage.com，
  // 让下面那段精确 validator 正则变成死代码，等于开放所有 R2 bucket 当开放代理。
  // Internet Archive 音频在 *.archive.org
  "audius.co", "archive.org",
  // Audius 的封面托管在**创作者自建节点**上，域名各不相同 ——
  // 实测一次搜索的 30 条结果就散落在 18 个域名（v.monophonic.digital、
  // audius-creator-9.theblueprint.xyz、audius-content-3.figment.io、
  // audius-03.staked.cloud、cn4.mainnet.audiusindex.org、val00N.open-audio-validator.com …），
  // 白名单只放 audius.co 的话几乎所有封面都 403，界面全是灰色占位图。
  // 这些都是公开的内容分发节点（图片/音频直链，实测直连 200），
  // 放行的是「域名后缀」—— 即该后缀下的所有子域。
  "audiusindex.org", "open-audio-validator.com", "figment.io",
  "theblueprint.xyz", "staked.cloud", "altego.net", "monophonic.digital",
  "audius-nodes.com", "audius.co",
  // 封面图床：猫耳FM(static.maoercdn.com) / udio(imagedelivery.net)
  // 实测这两个域名的封面走代理会被 403 拦掉，界面全是灰色占位图。
  "maoercdn.com", "imagedelivery.net",
  // 歌词与工具
  "jsdelivr.net", "gitee.com", "kuaishou.com", "xiaomi.com",
  // 代理后端
  "suol.cc", "ytn520.top",
];
function isAllowedProxyHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\./, "");
  const allowed = new Set([...DEFAULT_PROXY_HOSTS, ...PROXY_ALLOWED_HOSTS]);
  for (const domain of allowed) {
    if (h === domain || h.endsWith("." + domain)) return true;
  }
  // Audius 的音频最终落在 Cloudflare R2：只放行 validator.<bucket>.r2.cloudflarestorage.com，
  // 不放行整个 r2.cloudflarestorage.com（那等于开放所有 R2 bucket）。
  if (/^validator\.[a-z0-9-]+\.r2\.cloudflarestorage\.com$/.test(h)) return true;
  return false;
}
// 阻止私有/环回地址（即使白名单也不能访问内网）
function isPrivateAddress(hostname) {
  // URL.hostname 对 IPv6 保留方括号（如 "[::1]"），必须先剥掉再判断，
  // 否则 h === "::1" / h.startsWith("fc") 全部落空 —— 内网 IPv6 直接放行。
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h === "0.0.0.0") return true;
  // 整个 0.0.0.0/8 段都是"本机"（0.0.0.1 在 Linux 上等于 127.0.0.1）
  if (/^0\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return true; // CGNAT
  // IPv6 判断必须先确认"这确实是 IPv6 字面量"。
  // 原实现直接 h.startsWith("fc")/("fd")/("fe80")，把 fc.example.com、fdmusic.com、
  // fe80.example.com 这类正常域名全当成内网拦掉 —— 白名单里正好有 fc/fe80 开头的
  // 合法 CDN 时就会误伤（表现为"图加载不出来"却查不出原因）。
  // 判据：含冒号（IPv6 字面量必含）且不是普通域名。
  if (h.includes(":")) {
    if (h === "::1" || h === "::") return true;
    // fc00::/7（唯一本地地址）、fe80::/10（链路本地）
    if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return true;
    if (/^fe[89ab][0-9a-f]?:/.test(h)) return true;
    // IPv4 映射地址：::ffff:127.0.0.1 与 NAT64 前缀 64:ff9b::/96 都能指向内网 IPv4
    if (h.startsWith("::ffff:")) return true;
    if (h.startsWith("64:ff9b::")) return true;
  }
  return false;
}

/**
 * 判断一个 IP 字面量是否指向内网/保留地址。
 * 与 isPrivateAddress 的区别：这里处理的是**解析后的 IP**，不是主机名。
 */
function isPrivateIp(ip) {
  if (!ip) return true;
  const h = String(ip).toLowerCase().replace(/^\[|\]$/g, "");
  // IPv6
  if (h.includes(":")) {
    if (h === "::1" || h === "::") return true;
    if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return true;
    if (/^fe[89ab][0-9a-f]?:/.test(h)) return true;
    if (h.startsWith("::ffff:")) {
      // IPv4 映射：取后半段再判一次 IPv4
      const v4 = h.slice(7);
      return isPrivateIp(v4.includes(".") ? v4 : "");
    }
    if (h.startsWith("64:ff9b::")) return true; // NAT64
    return false;
  }
  // IPv4
  const parts = h.split(".");
  if (parts.length !== 4) return true; // 不是合法 IPv4，保守处理
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (a === 0) return true;                   // 0.0.0.0/8 本机
  if (a === 10) return true;                  // 私有
  if (a === 127) return true;                 // 环回
  if (a === 169 && b === 254) return true;    // 链路本地（含云元数据 169.254.169.254）
  if (a === 172 && b >= 16 && b <= 31) return true; // 私有
  if (a === 192 && b === 168) return true;    // 私有
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0) return true;      // 保留
  if (a >= 224) return true;                  // 组播/保留
  return false;
}

/**
 * DNS 重绑定防护：给 http/https 请求用的 lookup 钩子。
 *
 * 背景：现有防护只校验**主机名**（域名是否在白名单、是否字面内网地址）。
 * 但域名背后的 IP 由 DNS 决定，攻击者可控制一个白名单下的域名，
 * 让它先解析到公网 IP（通过校验），再解析到 127.0.0.1（真正发请求时）。
 * 这就是 DNS rebinding，能绕过一切基于域名的 SSRF 防护。
 *
 * 解法：在真正建连的那一刻（DNS 已解析）再校验一次解析出的 IP。
 * Node 的 http/https 支持传入 lookup 选项，拿到解析结果即可拦截。
 *
 * 与白名单校验互补：白名单管"能不能访问这个域名"，
 * lookup 管"这个域名这次解析到了哪里"。
 */
function safeLookup(hostname, options, callback) {
  const done = typeof options === "function" ? options : callback;
  const opts = typeof options === "function" ? {} : (options || {});
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) return done(err);
    const list = Array.isArray(addresses) ? addresses : [];
    if (!list.length) return done(new Error("DNS 未返回任何地址"));
    // 所有解析结果都必须指向公网：只要有一个是内网就整体拒绝，
    // 否则攻击者用「公网 IP + 内网 IP」混合返回也能绕过。
    const priv = list.find((a) => isPrivateIp(a.address));
    if (priv) {
      console.warn("[dns] 拒绝解析到内网地址:", hostname, "→", priv.address);
      const e = new Error("目标解析到内网地址，已拒绝");
      e.code = "EBLOCKED";
      return done(e);
    }
    // 按 Node 的回调约定还原：单地址模式给 (err, address, family)，all 模式给 (err, addresses)
    if (opts.all) return done(null, list);
    return done(null, list[0].address, list[0].family);
  });
}

app.get("/api/proxy", async (req, res) => {
  // 从原始 query string 解析，避免 express 把 URL 签名里的 + 解码成空格
  const raw = req.originalUrl.split("?")[1] || "";
  const getParam = (key) => {
    const m = raw.match(new RegExp("(?:^|&)" + key + "=([^&]*)"));
    if (!m) return undefined;
    // 畸形百分号编码（如 %ZZ）会让 decodeURIComponent 抛 URIError；
    // 在 async handler 顶层抛出会被全局吞掉、客户端永远收不到响应。
    try { return decodeURIComponent(m[1]); } catch { return undefined; }
  };
  let target;
  try {
    target = new URL(getParam("url") || "");
  } catch {
    return res.status(400).send("invalid url");
  }
  if (!/^https?:$/.test(target.protocol)) return res.status(400).send("invalid protocol");
  const host = target.hostname;
  if (isPrivateAddress(host)) return res.status(403).send("private address blocked");
  if (!isAllowedProxyHost(host)) return res.status(403).send("host not allowed");
  // 限制 Referer/UA 只能来自本服务生成的合法值，避免任意注入
  const referer = getParam("referer");
  let requestedReferer = "https://music.163.com/";
  if (referer) {
    try {
      const ru = new URL(referer);
      if (/^https?:$/.test(ru.protocol)) requestedReferer = referer;
    } catch { /* 用默认值 */ }
  }
  // 部分图床有防盗链策略，两种方向都踩过坑：
  //  - 猫耳 static.maoercdn.com：只要带了 Referer 就被「Referer ACL」403，
  //    完全不带反而 200（它校验的是"有没有可疑来源"，不是"对不对"）。
  //  - udio imagedelivery.net：需要站点根 Referer。
  // 前端不该知道每个图床的规矩，这里按域名自动调整。
  const HOST_REFERER = {
    "imagedelivery.net": "https://udio.com/",
  };
  // 这些域名必须「不带 Referer」，否则上游直接 403
  const STRIP_REFERER_HOSTS = ["maoercdn.com"];
  // 防盗链规则必须按「当前这一跳的 host」计算，不能在入口算一次就固定：
  // Audius 封面从 audius.co 302 到 imagedelivery.net（必须带 udio.com 的 Referer），
  // 猫耳 CDN 也可能是重定向目标（必须完全不带 Referer）。沿用入口 host 的规则
  // 会把上一家的 Referer 带给下一家 → 上游 403，表现为「封面有时灰、有时正常」。
  const refererFor = (hostname) => {
    const h = String(hostname || "").toLowerCase();
    for (const domain of STRIP_REFERER_HOSTS) {
      if (h === domain || h.endsWith("." + domain)) return null;
    }
    for (const [domain, ref] of Object.entries(HOST_REFERER)) {
      if (h === domain || h.endsWith("." + domain)) return ref;
    }
    return requestedReferer;
  };
  try {
    const ua = getParam("ua") || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";
    // 用原生 http/https，避免插件对 axios 全局实例的污染；重定向也要经过白名单校验
    const doRequest = (urlObj, redirects = 5) =>
      new Promise((resolve, reject) => {
        const mod = urlObj.protocol === "https:" ? https : http;
        const headers = { "User-Agent": ua };
        // 该图床带 Referer 会被 ACL 拒绝 → 完全不发 Referer 头
        const ref = refererFor(urlObj.hostname);
        if (ref) headers.Referer = ref;
        if (req.headers.range) headers.Range = req.headers.range;
        const r = mod.get(urlObj, { headers, lookup: safeLookup }, (response) => {
          if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && redirects > 0) {
            response.resume();
            let next;
            try { next = new URL(response.headers.location, urlObj); } catch (e) { return reject(e); }
            if (!/^https?:$/.test(next.protocol) || isPrivateAddress(next.hostname) || !isAllowedProxyHost(next.hostname)) {
              return reject(new Error("重定向目标不在白名单"));
            }
            return resolve(doRequest(next, redirects - 1));
          }
          resolve(response);
        });
        r.setTimeout(30000, () => r.destroy(new Error("请求超时")));
        r.on("error", reject);
      });
    const response = await doRequest(target);
    // ClientRequest 的 error 只覆盖连接阶段；响应体传输途中上游断开（CDN 限流/移动网络）
    // 会以 IncomingMessage 的 'error' 事件抛出，未监听会直接崩掉整个进程。
    response.on("error", (err) => {
      console.error("[proxy] 上游响应流中断:", err.message, "url:", target.href);
      if (!res.headersSent) res.status(502).send("上游响应流中断");
      else res.destroy();
    });
    res.status(response.statusCode);
    for (const key of ["content-type", "content-length", "accept-ranges", "content-range"]) {
      if (response.headers[key]) res.setHeader(key, response.headers[key]);
    }
    // B站/猫耳等的音频是 DASH 分段流（.m4s），上游错误地标为 video/mp4。
    // 浏览器 <audio> 对 video/mp4 的兼容性差，改写为 audio/mp4 让音频元素正确解码。
    const isAudioM4s = /\.(m4s|m4a)(\?|$|%3F|%26)/i.test(target.pathname + target.search);
    if (isAudioM4s && /video\/mp4|application\/octet-stream/i.test(String(response.headers["content-type"] || ""))) {
      res.setHeader("Content-Type", "audio/mp4");
    }
    // 有些图床（猫耳 static.maoercdn.com）把图片标成 application/force-download，
    // 浏览器 <img> 遇到非 image/* 类型会拒绝渲染 → 界面全是灰色占位图。
    // 按扩展名推断真实类型补回去。
    const rawCtype = String(response.headers["content-type"] || "");
    if (!/^image\//i.test(rawCtype) && /\.(jpe?g|png|gif|webp|avif|svg|bmp)(\?|$|%3F)/i.test(target.pathname + target.search)) {
      const ext = (target.pathname.match(/\.(jpe?g|png|gif|webp|avif|svg|bmp)$/i) || [])[1]?.toLowerCase();
      const map = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", bmp: "image/bmp" };
      if (map[ext]) res.setHeader("Content-Type", map[ext]);
    }
    // 浏览器/CDN 缓存：封面图片可长缓存；音频签名 URL 有效期有限，短缓存即可。
    // 206 是「本次 Range 的一段」，不是完整资源：按完整 URL 缓存后再被无 Range 的请求
    // 命中，浏览器会拿半张图/半段音频当完整文件用。分段响应一律不缓存。
    const ctype = String(res.getHeader("Content-Type") || response.headers["content-type"] || "");
    if (response.statusCode === 206) {
      res.setHeader("Cache-Control", "no-store");
    } else if (/^image\//i.test(ctype)) {
      res.setHeader("Cache-Control", "public, max-age=86400");
    } else if (/audio|video|octet-stream/i.test(ctype)) {
      res.setHeader("Cache-Control", "public, max-age=300");
    }
    response.pipe(res);
  } catch (e) {
    console.error("[proxy] 失败:", e.message, "url:", target.href);
    // 客户端看到的是人话，不是 axios 原文（图片加载失败时这个文本会出现在浏览器控制台）
    const { message } = friendlyError(e, "资源获取失败");
    res.status(502).type("text/plain").send(message);
  }
});

// 静态资源：HTML 每次取最新（避免前端升级后 CDN 旧缓存），JS/CSS 带长缓存
const PUBLIC_DIR = path.join(__dirname, "public");

// 缓存穿透：给 HTML 里的 JS/CSS 引用注入「内容 hash」版本号（?v=xxxx）。
// 这样前端文件一改动，URL 随之变化，浏览器与 Cloudflare CDN 都会自动取新版本，
// 无需手动清缓存。文件未变时 hash 稳定，长缓存照常生效。
function contentVersion(file) {
  try {
    return crypto.createHash("md5").update(fs.readFileSync(path.join(PUBLIC_DIR, file))).digest("hex").slice(0, 8);
  } catch { return "0"; }
}
/**
 * 渲染首页 HTML：注入资源版本号 + 把 JS/CSS 引用改到永不缓存的 /api/static/xxx。
 */
function renderIndexHtml() {
  let html = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
  // 关键：JS/CSS 引用改走 /api/static/xxx。
  // 实测 Cloudflare 的缓存规则只覆盖非 /api/ 路径（/api/* 一律 DYNAMIC，永不缓存），
  // 这样即使 HTML 被 CDN 缓存住，它引用的 app.js 也会每次回源拿最新文件 ——
  // 用户拿到的旧 HTML 依然运行最新前端代码，从根上消除「CDN 钉死旧前端」。
  // 注意：必须先替换路径再注入版本号，否则 app.js?v=xxx 不再匹配 app\.js 正则。
  html = html.replace(/(["'])app\.js\1/g, (m, q) => `${q}/api/static/app${q}`);
  html = html.replace(/(["'])hls\.min\.js\1/g, (m, q) => `${q}/api/static/hls${q}`);
  html = html.replace(/(["'])style\.css\1/g, (m, q) => `${q}/api/static/style${q}`);
  // 注入当前资源版本号：前端启动时与 /api/version 比对，
  // 发现 CDN 缓存了旧 HTML 就自动刷新一次（绕过 CDN 旧缓存对象）。
  const ver = `${contentVersion("app.js")}-${contentVersion("style.css")}`;
  // ver.js 同样走 /api/static/ver（永不缓存）：
  // 即使 HTML 是旧版本，注入的 ver.js 也一定是最新的，能可靠自检并触发刷新。
  html = html.replace(
    "</head>",
    `<script>window.__MF_VER__=${JSON.stringify(ver)};</script>\n` +
    `<script src="/api/static/ver"></script>\n</head>`,
  );
  return html;
}

// 真正的入口放在 /api/home：Cloudflare 对 /api/* 一律 DYNAMIC（永不缓存），
// 所以首页 HTML 永远是最新的，不会被 CDN 钉死。
app.get("/api/home", (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.type("html").send(renderIndexHtml());
  } catch (e) {
    res.status(500).send("index.html 读取失败: " + e.message);
  }
});

// 根路径与 index.html：直接返回 HTML（不再重定向，少一跳）。
// 关键响应头：Vary: * —— Cloudflare 明确把它当作「不可缓存」信号，
// 实测加上后 cf-cache-status 从 HIT 变为 BYPASS，入口从此不被缓存。
// （只发 Cache-Control/CDN-Cache-Control 无效：Cache Everything 规则会忽略源站头）
app.get(["/", "/index.html"], (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Vary", "*");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.type("html").send(renderIndexHtml());
  } catch (e) {
    res.status(500).send("index.html 读取失败: " + e.message);
  }
});

app.use(express.static(PUBLIC_DIR, {
  setHeaders(res, filePath) {
    if (/\.html$/.test(filePath)) res.setHeader("Cache-Control", "no-cache");
    // 直访路径不能标 immutable：
    // 注释里说的「内容 hash 版本号（?v=）」机制实际上没在用 —— index.html 里引用的是
    // /api/static/app（无版本号参数），URL 不会随文件内容变化。
    // 标 immutable 等于「URL 不变就一年不更新」：改完 app.js 后，
    // 直接访问 /app.js 的浏览器/CDN 会一直吃旧文件。
    // /api/static/* 通道才是无缓存的正确入口，这里只给短缓存兜底。
    else if (/\.(js|css|png|jpg|svg|ico)$/.test(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=300");
    }
  },
}));

/**
 * 全局错误兜底：所有未捕获的异常都返回 JSON 而不是 Express 默认的 HTML 错误页。
 * 前端 api() 会 res.json() 解析，收到 HTML 会抛「Unexpected token <」这类难懂的错误。
 * 常见触发场景：
 *  ① 畸形 JSON 请求体（express.json 解析失败）
 *  ② 请求体超过 256kb 限制
 *  ③ 路由 try 块之外的代码抛错（如参数解析）
 */
app.use((err, req, res, next) => {
  // 响应已开始发送：不能改状态码，只能中断连接（否则会抛 ERR_HTTP_HEADERS_SENT）
  if (res.headersSent) {
    console.error("[error] 响应已开始发送，中断连接:", err?.message);
    return res.destroy();
  }
  const status = err?.status || err?.statusCode || 500;
  const isBodyError = err?.type === "entity.parse.failed" || err?.type === "entity.too.large";
  console.error(`[error] ${req.method} ${req.originalUrl}:`, err?.message || err);
  res.status(isBodyError ? 400 : status).json({
    error: isBodyError
      ? (err.type === "entity.too.large" ? "请求体过大" : "请求格式错误")
      : (err?.message || "服务器内部错误"),
  });
});

// 404：未知 API 路径返回 JSON，避免前端把 HTML 当成数据解析
app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "接口不存在" });
  res.status(404).type("text/plain").send("Not Found");
});

app.listen(PORT, HOST, () => {
  console.log(`MusicFree Web 已启动:`);
  console.log(`  本机: http://localhost:${PORT}`);
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list || []) {
      if (info.family === "IPv4" && !info.internal) addresses.push(info.address);
    }
  }
  for (const address of addresses) {
    console.log(`  局域网: http://${address}:${PORT}`);
  }
});
