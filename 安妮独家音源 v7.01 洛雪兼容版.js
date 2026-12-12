/**
 * @name 安妮独家音源 v7 洛雪版（QQ 修复）
 * @description 安妮独家音源 V7 移植到洛雪的音乐源
 * @version 7.0.1
 * @author 电狗（原音源）/ 移植：风宝 / QQ 修复：-
 *
 * 7.0.1 变更：
 *   - 修复 QQ 音乐取链必定失败：tx 的 rid 改为 songmid 优先（原来错传 strMediaMid）
 *   - 业务性失败不再反复重试，报错从 ~13.6s 缩短到 ~1s
 */

// ============================================================
// 说明：本文件由「安妮独家音源 v7.js」转换而来。
//
// V7 原版把业务逻辑封在安妮专属的宿主握手锁后面：
//   必须存在 lx.__annieHs（端口 + key），并向 /heartbeat 心跳成功才肯注册。
// 剥掉那层握手后，V7 的真实业务其实就是一个标准洛雪(lx)自定义源：
//   - kg / tx / wy 走海棠网关 https://musicserver.haitangw.cc/v1
//   - kw 直连酷我 nmobi 接口
// 本移植版保留上述全部上游与签名算法，只补齐洛雪官方自定义源的接口契约。
// ============================================================

const { EVENT_NAMES, request, on, send, env, version } = globalThis.lx;
const cryptoApi = globalThis.lx.utils && globalThis.lx.utils.crypto;

// 洛雪只提供 4 档音质，原版多余档位（atmos/master/hires 等）统一折叠
const QUALS = ['128k', '320k', 'flac', 'flac24bit'];

// 海棠网关：kg/tx/wy 的取链上游
const GW = {
  appId: 'qingmusic-android',
  appVersion: '1.4.0',
  key: 'qm-gw-7c1f4e9a2b8d5360e1a7c4f9b2d8036c',
  base: 'https://musicserver.haitangw.cc/v1',
  ticketPath: '/gateway/ticket',
  resolvePath: '/music/resolve-url',
};

// 海棠网关 level 档位映射（与 V7 原版 q70nx 一致）
const GW_LEVEL = {
  kg: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'hires' },
  tx: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'lossless' },
  wy: { '128k': 'standard', '320k': 'exhigh', flac: 'lossless', flac24bit: 'lossless' },
};

// 酷我直连档位映射（与 V7 原版 q70nV 一致）
const KW_BR = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac', flac24bit: '4000kflac' };

// ---------------- 基础工具 ----------------

// 生成十六进制随机串；宿主 randomBytes 返回 Buffer，需要转 hex
const randomHex = (len) => {
  if (cryptoApi && typeof cryptoApi.randomBytes === 'function') {
    try {
      const raw = cryptoApi.randomBytes(Math.ceil(len / 2));
      if (typeof raw === 'string') {
        // 少数实现直接返回字符串，过滤非 hex 字符
        const s = raw.replace(/[^0-9a-f]/gi, '').toLowerCase();
        if (s.length >= len) return s.slice(0, len);
      } else if (raw && typeof raw.length === 'number') {
        let out = '';
        for (let i = 0; i < raw.length && out.length < len; i++) {
          out += (raw[i] & 0xff).toString(16).padStart(2, '0');
        }
        if (out.length >= len) return out.slice(0, len);
      }
    } catch (e) {}
  }
  let out = '';
  const chars = '0123456789abcdef';
  for (let i = 0; i < len; i++) out += chars.charAt(Math.floor(Math.random() * 16));
  return out;
};

// 32 位右旋（SHA-256 标准使用的 ROTR）
const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

// 字符串转 UTF-8 字节
const utf8Bytes = (str) => {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const d = str.charCodeAt(++i);
      if (d >= 0xdc00 && d <= 0xdfff) {
        const cp = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        i--;
      }
    } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return bytes;
};

// SHA-256（字节输入，纯 JS 实现，避免依赖宿主 crypto）
const sha256Bytes = (inputBytes) => {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  // 入参已是 UTF-8 字节数组
  let bytes = inputBytes.slice();
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  // 64 位长度（高 32 位在本场景为 0）
  bytes.push(0, 0, 0, 0, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Array(64);

  for (let off = 0; off < bytes.length; off += 64) {
    for (let t = 0; t < 16; t++) {
      const i = off + t * 4;
      w[t] = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
};

// sha256Bytes 返回 64 位 hex 字符串
const sha256Hex = (str) => sha256Bytes(utf8Bytes(str));

// HMAC-SHA256，按 RFC 2104 用字节级实现，返回 hex
const hmac = (key, data) => {
  let keyBytes = utf8Bytes(key);
  if (keyBytes.length > 64) {
    const kh = sha256Bytes(keyBytes);
    keyBytes = [];
    for (let i = 0; i < kh.length; i += 2) keyBytes.push(parseInt(kh.substr(i, 2), 16));
  }
  const k = new Array(64).fill(0);
  for (let i = 0; i < keyBytes.length; i++) k[i] = keyBytes[i];

  const inner = [];
  const outer = [];
  for (let i = 0; i < 64; i++) {
    inner.push(k[i] ^ 0x36);
    outer.push(k[i] ^ 0x5c);
  }
  const innerHex = sha256Bytes(inner.concat(utf8Bytes(data)));
  const innerBytes = [];
  for (let i = 0; i < innerHex.length; i += 2) innerBytes.push(parseInt(innerHex.substr(i, 2), 16));
  return sha256Bytes(outer.concat(innerBytes));
};

// 提取 URL 路径（与原版 q70l0 行为一致）
const urlPath = (u) => {
  let n = String(u);
  const i = n.indexOf('://');
  if (i !== -1) n = n.slice(i + 3);
  const s = n.indexOf('/');
  if (s === -1) return '/';
  let p = n.slice(s);
  const h = p.indexOf('#');
  if (h !== -1) p = p.slice(0, h);
  const q = p.indexOf('?');
  if (q !== -1) p = p.slice(0, q);
  return p || '/';
};

// ---------------- HTTP 封装 ----------------
//
// 各宿主对 response 的解析方式不一致：
//   洛雪桌面端会尝试 JSON.parse 后把对象交给回调；安妮播放器（AnhePlayer）
//   的 Rust 端固定返回 resp.text()，即原始字符串。
// 因此这里统一收成「文本」，由调用方自己解析，避免对象被 JSON.parse 抛错。

const toText = (value) => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch (e) {
      return '';
    }
  }
  return String(value);
};

// 统一解析：字符串走 JSON.parse，对象原样返回；失败给出可读原因
const parseJson = (raw, label) => {
  if (raw && typeof raw === 'object') return raw;
  const text = toText(raw);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(label + '响应不是合法 JSON: ' + text.slice(0, 120));
  }
};

const httpRequest = (url, options) =>
  new Promise((resolve, reject) => {
    // HTTP 方法必须大写：AnhePlayer 的 Rust 端会把小写方法当作扩展方法原样发送，
    // 酷我服务器对「get」直接返回 400（实测小写 400 / 大写 200）。
    const opts = Object.assign({}, options);
    if (opts.method) opts.method = String(opts.method).toUpperCase();
    request(url, opts, (err, resp, body) => {
      if (err) {
        reject(err);
        return;
      }
      const payload = body !== undefined && body !== null ? body : resp && resp.body;
      const status = resp && (resp.statusCode || resp.status);
      // 空响应视为失败，避免下游拿到 '' 后 JSON.parse 报错
      if (payload == null || payload === '') {
        reject(new Error('empty response' + (status ? ' (HTTP ' + status + ')' : '')));
        return;
      }
      resolve(toText(payload));
    });
  });

// ---------------- 海棠网关 ----------------

const deviceId = (() => {
  try {
    return 'qingmusic-android-' + randomHex(32);
  } catch (e) {
    return 'qingmusic-android-' + Date.now().toString(16);
  }
})();

let ticketCache = { ticket: '', expiresAt: 0 };

const gwHeaders = (method, url, bodyStr) => {
  const ts = String(Date.now());
  const nonce = randomHex(32);
  const canonical = [
    GW.appId, ts, nonce, String(method || 'GET').toUpperCase(),
    urlPath(url), sha256Hex(bodyStr == null ? '' : bodyStr),
  ].join('\n');
  return {
    'X-Request-Id': 'qm-' + Date.now().toString(36) + '-' + randomHex(10),
    'X-Qing-App-Id': GW.appId,
    'X-Qing-App-Version': GW.appVersion,
    'X-Qing-Device-Id': deviceId,
    'X-Qing-Ts': ts,
    'X-Qing-Nonce': nonce,
    'X-Qing-Sign': hmac(GW.key, canonical),
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'lx-music-' + (env || 'desktop') + '/' + (version || '2.0.0'),
  };
};

// 票据请求合并：并发调用时只领一次，避免重复打网关
let ticketPending = null;

const getTicket = async () => {
  const now = Date.now();
  if (ticketCache.ticket && now < ticketCache.expiresAt) return ticketCache.ticket;
  if (ticketPending) return ticketPending;

  ticketPending = (async () => {
    const body = { deviceId, appVersion: GW.appVersion, platform: 'android' };
    const data = JSON.stringify(body);
    const url = GW.base + GW.ticketPath;
    const headers = gwHeaders('POST', url, data);
    // 5s 足够，且给后续取链留出预算（宿主检测总预算 30s）
    const respBody = await httpRequest(url, { method: 'POST', headers, body: data, timeout: 5000 });
    const dataObj = parseJson(respBody, '网关票据');
    if (!dataObj || !dataObj.ticket) {
      throw new Error('领取网关票据失败: ' + ((dataObj && (dataObj.message || dataObj.code)) || 'empty'));
    }
    const ttl = Number(dataObj.expiresAt);
    ticketCache = {
      ticket: dataObj.ticket,
      expiresAt: Number.isFinite(ttl) && ttl > 0
        ? Math.max(ttl - 1800000, now + 1800000)
        : now + 1800000,
    };
    return ticketCache.ticket;
  })();

  try {
    return await ticketPending;
  } finally {
    ticketPending = null;
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 网关偶发限流/上游抖动时退避重试。
// AnhePlayer「检测音源可用性」单次总预算 30s（含搜索与拉流校验），
// 因此这里控制在 3 次尝试、最坏约 8+4+4+0.3+0.6 ≈ 17s。
//
// 注意重试只对「网络异常 / 上游抖动 / 限流」有意义：
// 像「播放地址解析失败」（歌曲 id 不对或无版权）这类业务错误，重试多少次
// 结果都一样，只会把 13 秒的等待白白耗在用户身上，所以直接抛出。
const gwResolve = async (source, rid, level, options) => {
  const url = GW.base + GW.resolvePath;
  const fast = !!(options && options.fast); // 兜底 id 用：只打一枪，不重试
  const run = async (lv, timeoutMs) => {
    const body = { source, rid: String(rid), level: lv || level };
    const data = JSON.stringify(body);
    const headers = gwHeaders('POST', url, data);
    headers.Authorization = 'Bearer ' + (await getTicket());
    const respBody = await httpRequest(url, { method: 'POST', headers, body: data, timeout: timeoutMs });
    return parseJson(respBody, '网关取链');
  };

  const usable = (r) => r && r.code === 0 && r.data && r.data.url && !r.data.need_decrypt;
  const isTicketError = (r) => /ticket/i.test(String((r && (r.reason || r.message)) || ''));
  // 仅这些情况值得重试：网络层异常、限流、上游 5xx
  const isTransient = (r) => {
    const msg = String((r && (r.message || r.reason)) || '');
    return /(timeout|timed out|busy|限流|频繁|too many|rate.?limit|系统繁忙|server error|bad gateway|unavailable|50[234])/i.test(msg);
  };

  const attempt = async (lv, timeoutMs) => ({ r: await run(lv, timeoutMs).catch((e) => ({ __error: e })), lv });
  const unwrap = (x) => (x.r && x.r.__error ? { r: null, e: x.r.__error } : { r: x.r, e: null });

  let lastResult = null;
  let lastError = null;
  const fire = async (lv, timeoutMs) => {
    const { r, e } = unwrap(await attempt(lv, timeoutMs));
    if (r) lastResult = r; else lastError = e;
    return r;
  };
  const fail = () => {
    const detail = (lastResult && (lastResult.message || lastResult.reason || lastResult.code)) ||
      (lastError && lastError.message) || '获取音乐链接失败';
    return new Error(String(detail));
  };

  // fast 模式：单次尝试（用于换了 id 形态再碰一次运气的场景）
  if (fast) {
    const r = await fire(level, 4000);
    if (usable(r)) return r.data.url;
    throw fail();
  }

  // 第 1 次：正常取链；票据类错误清缓存后立即重试一次
  let result = await fire(level, 8000);
  if (result && result.code !== 0 && isTicketError(result)) {
    ticketCache = { ticket: '', expiresAt: 0 };
    result = await fire(level, 8000);
  }
  if (usable(result)) return result.data.url;

  // need_decrypt：V7 原版处理方式是降级到 lossless 再取一次
  if (result && result.data && result.data.need_decrypt) {
    await sleep(600);
    result = await fire('lossless', 4000);
    if (usable(result)) return result.data.url;
  }

  // 网络异常 / 限流：短退避重试一次
  if (!result || isTransient(result)) {
    await sleep(300);
    result = await fire(level, 4000);
    if (usable(result)) return result.data.url;
  }

  throw fail();
};

// ---------------- 酷我直连 ----------------

const kwUrl = async (rid, type) => {
  const br = KW_BR[type];
  if (!br) throw new Error('不支持的音质: ' + type);
  const source = 'kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk';
  const url =
    'http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=' + encodeURIComponent(source) +
    '&type=convert_url_with_sign&rid=' + encodeURIComponent(rid) + '&br=' + br;

  const fetchOnce = async (timeoutMs) => {
    const data = await httpRequest(url, {
      method: 'GET',
      timeout: timeoutMs,
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36' },
    });
    return parseJson(data, '酷我取链');
  };

  // 酷我偶发超时/连接抖动，做一次短退避重试（总额控制在宿主预算内）
  let dataObj = await fetchOnce(8000).catch((e) => ({ __error: e }));
  if (dataObj && dataObj.__error) {
    await new Promise((r) => setTimeout(r, 300));
    dataObj = await fetchOnce(6000).catch((e) => ({ __error: e }));
    if (dataObj && dataObj.__error) throw dataObj.__error;
  }

  if (!dataObj || dataObj.code !== 200 || !dataObj.data || !dataObj.data.url) {
    throw new Error((dataObj && dataObj.msg) || '获取失败 (code: ' + (dataObj && dataObj.code) + ')');
  }
  return dataObj.data.url;
};

// ---------------- 业务分派 ----------------
//
// 歌曲 ID 的来源在不同宿主下不一样：
//   - 洛雪桌面端：ID 在 musicInfo.meta 下，且带 strMediaMid
//   - AnhePlayer：字段平铺在 musicInfo 顶层（含 raw 展开），并把 id 兜底填入
//     hash / songmid；QQ 源只保证 songmid，没有 strMediaMid
// 因此这里按「顶层字段 → meta → id 兜底」的顺序取，兼容两边。

const metaOf = (info) => (info && info.meta) || {};

// 依次尝试多个字段，返回第一个非空值
const pick = (...values) => {
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return '';
};

const getMusicUrl = async (source, musicInfo, type) => {
  if (!musicInfo) throw new Error('缺少歌曲信息');
  const meta = metaOf(musicInfo);
  const baseId = pick(musicInfo.id);

  if (source === 'kw') {
    const rid = pick(musicInfo.songmid, meta.songId, musicInfo.rid, musicInfo.hash, baseId);
    if (!rid) throw new Error('缺少歌曲ID');
    return kwUrl(rid, type);
  }
  if (source === 'kg') {
    const hash = pick(musicInfo.hash, meta.hash, musicInfo.songmid, baseId);
    if (!hash) throw new Error('无法找到歌曲标识符');
    return gwResolve('kg', hash, GW_LEVEL.kg[type] || 'lossless');
  }
  if (source === 'tx') {
    // 【QQ 音乐修复】原来的写法是「优先 strMediaMid」，这是 QQ 取链失败的根因。
    //
    // strMediaMid 是媒体文件 id（网关内部用它拼 M500/F000 文件名），而海棠网关
    // /music/resolve-url 的 rid 参数只接受 songmid —— 网关会自己拿 songmid 去
    // 反查 media_mid。把 strMediaMid 当 rid 传进去，网关反查不到歌曲，只能返回
    // 「播放地址解析失败」（实测还要空转重试 13 秒）。
    //
    // 实测（周杰伦《发如雪》）：
    //   rid = 0027oMO61wWi55 (songmid)     -> 128k/320k/flac 全部 1s 内返回
    //   rid = 002A6j2q1tdUUP (strMediaMid) -> 13.6s 后「播放地址解析失败」
    //
    // 所以改为 songmid 优先，strMediaMid 仅作为兜底（部分宿主/旧版本可能只给后者），
    // 且兜底用 fast 模式，失败也只花一次请求，不会拖满宿主超时预算。
    const songMid = pick(musicInfo.songmid, meta.songmid);
    const mediaMid = pick(musicInfo.strMediaMid, meta.strMediaMid);
    // songmid / media_mid 都是 14 位 base62；数字 id（如 718475）不是 mid，别拿去撞
    const isMidLike = (v) =>
      typeof v === 'string' && v.length >= 11 && v.length <= 20 && /^[0-9A-Za-z]+$/.test(v);

    const candidates = [];
    if (isMidLike(songMid)) candidates.push(songMid);
    if (isMidLike(mediaMid) && mediaMid !== songMid) candidates.push(mediaMid);
    if (!candidates.length) throw new Error('缺少 QQ音乐 songmid');

    const level = GW_LEVEL.tx[type] || 'lossless';
    let lastError = null;
    for (let i = 0; i < candidates.length; i++) {
      try {
        return await gwResolve('tx', candidates[i], level, i > 0 ? { fast: true } : null);
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError || new Error('获取 QQ音乐链接失败');
  }
  if (source === 'wy') {
    const id = pick(musicInfo.songmid, meta.songId, baseId);
    if (!id) throw new Error('缺少歌曲ID');
    return gwResolve('wy', id, GW_LEVEL.wy[type] || 'lossless');
  }
  throw new Error('不支持的音源: ' + source);
};

// ---------------- 洛雪事件注册 ----------------

on(EVENT_NAMES.request, ({ source, action, info }) => {
  if (action !== 'musicUrl') return Promise.reject(new Error('不支持的操作'));
  return getMusicUrl(source, info.musicInfo, info.type)
    .then((url) => {
      console.log('[安妮独家音源 v7 洛雪版] ' + source + ' ' + info.type + ' 取链成功');
      return url;
    })
    .catch((err) => {
      console.log('[安妮独家音源 v7 洛雪版] ' + source + ' ' + info.type + ' 取链失败: ' + err.message);
      return Promise.reject(err);
    });
});

send(EVENT_NAMES.inited, {
  openDevTools: false,
  sources: {
    kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },
    kg: { name: '酷狗音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },
    tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },
    wy: { name: '网易云音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALS },
  },
});