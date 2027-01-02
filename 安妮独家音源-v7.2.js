/**
 * @name 安妮独家音源
 * @description 作者QQ192353252和2609805956
 * @version 7.2
 * @author 南希
 */

// 原脚本为 obfuscator.io 字符串数组混淆，且包含“安妮播放器”宿主指纹/心跳校验。
// 此处已完全解密，并移除宿主限制，改写为标准 LX Music 自定义源格式。

const { EVENT_NAMES, request, on, send } = globalThis.lx;

const MUSIC_QUALITY = {
  kg: ['128k', '320k', 'flac', 'flac24bit', 'atmos', 'master'],
  tx: ['128k', '320k', 'flac', 'flac24bit', 'hires'],
  kw: ['128k', '320k', 'flac', 'flac24bit'],
  wy: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'jyeffect', 'sky', 'jymaster']
};

// ---------------------------------------------------------------------------
// 通用请求封装
// ---------------------------------------------------------------------------

const httpFetch = (url, options) => new Promise((resolve, reject) => {
  request(url, options, (err, resp, body) => {
    if (err) return reject(err);
    resp.body = body;
    resolve(resp);
  });
});

// ---------------------------------------------------------------------------
// SHA-256 / HMAC-SHA256（青音乐网关签名用）
// ---------------------------------------------------------------------------

const SHA256_K = [
  1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221,
  3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580,
  3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986,
  2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895,
  666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037,
  2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344,
  430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779,
  1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479, 3329325298
];

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n)) | 0;
}

function utf8Bytes(input) {
  const str = String(input == null ? '' : input);
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 128) {
      bytes.push(code);
    } else if (code < 2048) {
      bytes.push((code >> 6) | 192, (code & 63) | 128);
    } else if (code >= 55296 && code <= 56319 && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 56320 && next <= 57343) {
        const cp = 65536 + ((code - 55296) << 10) + (next - 56320);
        bytes.push((cp >> 18) | 240, ((cp >> 12) & 63) | 128, ((cp >> 6) & 63) | 128, (cp & 63) | 128);
        i++;
      } else {
        bytes.push((code >> 12) | 224, ((code >> 6) & 63) | 128, (code & 63) | 128);
      }
    } else {
      bytes.push((code >> 12) | 224, ((code >> 6) & 63) | 128, (code & 63) | 128);
    }
  }
  return bytes;
}

function sha256Bytes(inputBytes) {
  let h0 = 1779033703;
  let h1 = 3144134277;
  let h2 = 1013904242;
  let h3 = 2773480762;
  let h4 = 1359893119;
  let h5 = 2600822924;
  let h6 = 528734635;
  let h7 = 1541459225;
  const len = inputBytes.length;
  const totalLen = (((len + 8) >> 6) + 1) << 6;
  const data = new Array(totalLen);
  for (let i = 0; i < len; i++) data[i] = inputBytes[i] & 255;
  for (let i = len; i < totalLen; i++) data[i] = 0;
  data[len] = 128;
  const lenHigh = Math.floor(len / 536870912);
  const lenLow = (len << 3) >>> 0;
  data[totalLen - 8] = (lenHigh >>> 24) & 255;
  data[totalLen - 7] = (lenHigh >>> 16) & 255;
  data[totalLen - 6] = (lenHigh >>> 8) & 255;
  data[totalLen - 5] = lenHigh & 255;
  data[totalLen - 4] = (lenLow >>> 24) & 255;
  data[totalLen - 3] = (lenLow >>> 16) & 255;
  data[totalLen - 2] = (lenLow >>> 8) & 255;
  data[totalLen - 1] = lenLow & 255;
  const w = new Array(64);
  for (let off = 0; off < totalLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (data[off + i * 4] << 24) | (data[off + i * 4 + 1] << 16) | (data[off + i * 4 + 2] << 8) | data[off + i * 4 + 3] | 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) | 0;
      const s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) | 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) | 0;
      const ch = ((e & f) ^ (~e & g)) | 0;
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) | 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) | 0;
      const t2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }
  const out = [];
  const state = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    const v = state[i];
    out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  }
  return out;
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  }
  return hex;
}

function sha256Hex(input) {
  return bytesToHex(sha256Bytes(utf8Bytes(input)));
}

function hmacSha256Hex(key, message) {
  let keyBytes = utf8Bytes(key);
  if (keyBytes.length > 64) keyBytes = sha256Bytes(keyBytes);
  const paddedKey = new Array(64);
  for (let i = 0; i < 64; i++) paddedKey[i] = i < keyBytes.length ? keyBytes[i] : 0;
  const msgBytes = utf8Bytes(message);
  const inner = new Array(64 + msgBytes.length);
  for (let i = 0; i < 64; i++) inner[i] = paddedKey[i] ^ 54;
  for (let i = 0; i < msgBytes.length; i++) inner[64 + i] = msgBytes[i];
  const innerHash = sha256Bytes(inner);
  const outer = new Array(64 + innerHash.length);
  for (let i = 0; i < 64; i++) outer[i] = paddedKey[i] ^ 92;
  for (let i = 0; i < innerHash.length; i++) outer[64 + i] = innerHash[i];
  return bytesToHex(sha256Bytes(outer));
}

// ---------------------------------------------------------------------------
// 青音乐网关（kg / tx）
// ---------------------------------------------------------------------------

const CQ_APP_ID = 'qingmusic-android';
const CQ_APP_VERSION = '1.4.0';
const CQ_SIGN_SECRET = 'qm-gw-7c1f4e9a2b8d5360e1a7c4f9b2d8036c';
const CQ_GATEWAY_BASE = 'https://musicserver.haitangw.cc/v1';
const CQ_TICKET_PATH = '/gateway/ticket';
const CQ_RESOLVE_PATH = '/music/resolve-url';
const CQ_DID_KEY = '__cqGatewayDeviceIdV1';

const KG_QUALITY_MAP = {
  '128k': 'standard',
  '320k': 'exhigh',
  flac: 'lossless',
  flac24bit: 'hires',
  atmos: 'atmos',
  master: 'clear'
};

const TX_QUALITY_MAP = {
  '128k': 'standard',
  '320k': 'exhigh',
  flac: 'lossless',
  flac24bit: 'lossless',
  hires: 'lossless'
};

let cqTicket = '';
let cqTicketRefreshAt = 0;

function randomHex(size) {
  let hex = '';
  for (let i = 0; i < size; i++) hex += '0123456789abcdef'.charAt(Math.floor(Math.random() * 16));
  return hex;
}

function requestId() {
  let rand = '';
  while (rand.length < 10) rand += Math.random().toString(36).slice(2);
  return 'qm-' + Date.now().toString(36) + '-' + rand.slice(0, 10);
}

function deviceId() {
  const g = globalThis;
  if (!g[CQ_DID_KEY]) g[CQ_DID_KEY] = 'qingmusic-android-' + randomHex(32);
  return g[CQ_DID_KEY];
}

function signaturePath(url) {
  let s = String(url == null ? '' : url);
  const schemeIdx = s.indexOf('://');
  if (schemeIdx !== -1) s = s.slice(schemeIdx + 3);
  const slashIdx = s.indexOf('/');
  if (slashIdx === -1) return '/';
  let path = s.slice(slashIdx);
  const hashIdx = path.indexOf('#');
  if (hashIdx !== -1) path = path.slice(0, hashIdx);
  const queryIdx = path.indexOf('?');
  if (queryIdx !== -1) path = path.slice(0, queryIdx);
  return path || '/';
}

function signedHeaders(method, url, bodyString) {
  const ts = String(Date.now());
  const nonce = randomHex(32);
  const signPayload = [
    CQ_APP_ID,
    ts,
    nonce,
    String(method || 'GET').toUpperCase(),
    signaturePath(url),
    sha256Hex(bodyString == null ? '' : bodyString)
  ].join('\n');
  return {
    'X-Request-Id': requestId(),
    'X-Qing-App-Id': CQ_APP_ID,
    'X-Qing-App-Version': CQ_APP_VERSION,
    'X-Qing-Device-Id': deviceId(),
    'X-Qing-Ts': ts,
    'X-Qing-Nonce': nonce,
    'X-Qing-Sign': hmacSha256Hex(CQ_SIGN_SECRET, signPayload),
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
}

async function ensureTicket() {
  const now = Date.now();
  if (cqTicket && now < cqTicketRefreshAt) return cqTicket;
  const url = CQ_GATEWAY_BASE + CQ_TICKET_PATH;
  const payload = {
    deviceId: deviceId(),
    appVersion: CQ_APP_VERSION,
    platform: 'android'
  };
  const headers = signedHeaders('POST', url, JSON.stringify(payload));
  const resp = await httpFetch(url, {
    method: 'POST',
    headers,
    body: payload,
    timeout: 8000
  });
  const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body;
  if (!data || !data.ticket) {
    throw new Error('领取网关票据失败: ' + ((data && (data.message || data.code)) || 'empty'));
  }
  const expiresAt = Number(data.expiresAt) || now + 43200000;
  cqTicket = data.ticket;
  cqTicketRefreshAt = Math.max(expiresAt - 1800000, now + 1800000);
  return cqTicket;
}

async function resolveViaGateway(source, rid, level) {
  const url = CQ_GATEWAY_BASE + CQ_RESOLVE_PATH;
  const doRequest = async (targetLevel) => {
    const payload = {
      source,
      rid: String(rid),
      level: targetLevel
    };
    const headers = signedHeaders('POST', url, JSON.stringify(payload));
    headers.Authorization = 'Bearer ' + (await ensureTicket());
    const resp = await httpFetch(url, {
      method: 'POST',
      headers,
      body: payload,
      timeout: 8000
    });
    return typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body;
  };
  let result = await doRequest(level);
  const reason = String((result && result.reason) || '');
  if (result && result.code !== 0 && reason.indexOf('ticket') !== -1) {
    cqTicket = '';
    cqTicketRefreshAt = 0;
    result = await doRequest(level);
  }
  if (result && result.code === 0 && result.data && result.data.url && (result.data.need_decrypt || String(result.data.playback_mode || '').toLowerCase() === 'local')) {
    const fallback = await doRequest('lossless');
    if (fallback && fallback.code === 0 && fallback.data && fallback.data.url && !fallback.data.need_decrypt) {
      return fallback;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 各平台取链
// ---------------------------------------------------------------------------

const getKugouUrl = async (musicInfo, quality) => {
  const songId = musicInfo.SQFileHash || musicInfo.HQFileHash || musicInfo.FileHash || musicInfo.hash || musicInfo.songmid;
  if (!songId) throw new Error('无法找到歌曲标识符');
  const level = KG_QUALITY_MAP[quality] || 'lossless';
  const result = await resolveViaGateway('kg', songId, level);
  if (result && result.code === 0 && result.data && result.data.url) return result.data.url;
  throw new Error((result && result.message) || '获取失败 (code: ' + (result && result.code) + ')');
};

const getQQUrl = async (musicInfo, quality) => {
  const songmid = musicInfo.songmid;
  if (!songmid) throw new Error('缺少songmid');
  const level = TX_QUALITY_MAP[quality] || 'lossless';
  const result = await resolveViaGateway('tx', songmid, level);
  if (result && result.code === 0 && result.data && result.data.url) return result.data.url;
  throw new Error((result && result.message) || '获取失败 (code: ' + (result && result.code) + ')');
};

const KW_BASE_URL = 'http://nmobi.kuwo.cn/mobi.s';
const KW_SOURCE = 'kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk';
const KW_QUALITY_MAP = {
  '128k': '128kmp3',
  '320k': '320kmp3',
  flac: '2000kflac',
  flac24bit: '4000kflac'
};

const getKWUrl = async (musicInfo, quality) => {
  const songId = musicInfo.rid || musicInfo.hash || musicInfo.songId || musicInfo.id || musicInfo.songmid;
  if (!songId) throw new Error('缺少歌曲ID');
  const br = KW_QUALITY_MAP[quality];
  if (!br) throw new Error('不支持的音质');
  const params = {
    f: 'web',
    user: '0',
    source: KW_SOURCE,
    type: 'convert_url_with_sign',
    rid: songId,
    br
  };
  const query = Object.keys(params).map(key => key + '=' + encodeURIComponent(params[key])).join('&');
  const resp = await httpFetch(KW_BASE_URL + '?' + query, {
    method: 'GET',
    timeout: 15000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36'
    }
  });
  const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body;
  if (data.code === 200 && data.data && data.data.url) return data.data.url;
  throw new Error(data.msg || '获取失败 (code: ' + data.code + ')');
};

const NETEASE_NIANXIN_API = 'https://mcp.nianxinxz.com/share/ceshi/wy.php';
const NETEASE_NIANXIN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36';
const NETEASE_LEVEL_CHAIN = {
  jymaster: ['jymaster', 'hires', 'lossless'],
  jyeffect: ['jyeffect', 'hires', 'lossless'],
  sky: ['sky', 'hires', 'lossless'],
  hires: ['hires', 'lossless'],
  flac24bit: ['hires', 'lossless'],
  flac: ['lossless', 'hires'],
  '320k': ['exhigh', 'standard'],
  '192k': ['exhigh', 'standard'],
  '128k': ['standard', 'exhigh']
};
const NETEASE_LOSSLESS_TYPES = new Set(['flac', 'ape', 'wav', 'dsf', 'dff']);

const getWyUrl = async (musicInfo, quality) => {
  const songId = musicInfo.songmid || musicInfo.id || musicInfo.hash;
  if (!songId) throw new Error('缺少歌曲ID');
  if (!/^\d+$/.test(String(songId))) {
    throw new Error('网易云需要数字歌曲ID（收到: ' + songId + '）');
  }
  const levelChain = NETEASE_LEVEL_CHAIN[quality] || NETEASE_LEVEL_CHAIN.flac;
  const wantLossless = ['flac', 'flac24bit', 'hires', 'jymaster', 'jyeffect', 'sky'].indexOf(quality) !== -1;
  let lastError = '';
  for (const level of levelChain) {
    const url = NETEASE_NIANXIN_API + '?id=' + encodeURIComponent(String(songId)) + '&level=' + encodeURIComponent(level);
    try {
      const resp = await httpFetch(url, {
        method: 'GET',
        headers: {
          'user-agent': NETEASE_NIANXIN_UA,
          accept: 'application/json'
        },
        timeout: 15000
      });
      let data = resp.body;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch (e) {
          data = null;
        }
      }
      if (!data || String(data.code) !== '200' || !data.url) {
        lastError = 'level=' + level + ' ' + ((data && (data.msg || data.message)) || '无数据');
        continue;
      }
      const text = String(data.url).trim();
      if (!/^https?:\/\//.test(text)) {
        lastError = 'level=' + level + ' 返回非直链';
        continue;
      }
      const ext = (text.split('?')[0].split('#')[0].split('.').pop() || '').toLowerCase();
      const isLossless = NETEASE_LOSSLESS_TYPES.has(ext);
      if (wantLossless !== isLossless) {
        lastError = 'level=' + level + ' 返回 ' + (ext || '未知格式') + '，与请求档位 ' + quality + ' 不符';
        continue;
      }
      return text;
    } catch (e) {
      lastError = 'level=' + level + ' ' + String((e && e.message) || e);
    }
  }
  throw new Error('网易云解析失败（念心）：' + (lastError || '无可用档位'));
};

const handleMusicUrl = async (source, musicInfo, quality) => {
  if (source === 'kg' || source === 'kugou') return await getKugouUrl(musicInfo, quality);
  if (source === 'tx') return await getQQUrl(musicInfo, quality);
  if (source === 'kw') return await getKWUrl(musicInfo, quality);
  if (source === 'wy') return await getWyUrl(musicInfo, quality);
  throw new Error('不支持的音源');
};

// ---------------------------------------------------------------------------
// LX 事件注册
// ---------------------------------------------------------------------------

const sources = {};
Object.keys(MUSIC_QUALITY).forEach(source => {
  sources[source] = {
    name: source,
    type: 'music',
    actions: ['musicUrl'],
    qualitys: MUSIC_QUALITY[source]
  };
});

on(EVENT_NAMES.request, ({ action, source, info }) => {
  if (action === 'musicUrl') {
    return handleMusicUrl(source, info.musicInfo, info.type).then(result => Promise.resolve(result)).catch(err => {
      console.error('[音源错误]', err.message);
      return Promise.reject(err);
    });
  }
  return Promise.reject('不支持的操作');
});

send(EVENT_NAMES.inited, {
  status: true,
  openDevTools: false,
  sources
});
