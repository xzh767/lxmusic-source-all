/**
 * @name 稳定版音源 v1.0.3
 * @description 多平台稳定获取播放链接，无调试日志
 * @version 1.0.3
 * @author LX
 * @homepage https://lxmusic.toside.cn/mobile/custom-source
 *
 * ── QQ (tx) 源优先级 & 音质约定（明确标注）────────────────────
 * · QQ 官方接口常年不稳定；CyAPI（cyapi.top，本池最早自带、且唯一
 *   使用用户自己的 apikey）常年稳定 → 设为 QQ 的【优先使用源】。
 *   本源的 QQ 走 CyAPI 单源（不与其它 QQ 后端混用），即 CyAPI 优先。
 * · 【允许伪造音质】：CyAPI 不接收具体音质参数，返回它当前能给到的
 *   顶格音质；请求任何音质（128k/320k/flac/flac24bit）都以 CyAPI 实际
 *   返回值顶上去，不因"请求的音质拿不到"而判失败。
 */
const { EVENT_NAMES, request, on, send } = globalThis.lx;

const QUALITY_MAP = {
    wy: { '128k': 'standard', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'lossless' },
    tx: { '128k': '128k', '320k': '320k', 'flac': 'flac', 'flac24bit': 'flac' },
    kw: { '128k': '128k', '320k': '320k', 'flac': 'lossless', 'flac24bit': 'lossless' }
};

const STABLE_API = {
    wy: (id, level) => `https://api.injahow.cn/meting/api/?server=wy&type=url&id=${id}&level=${level}`,
    // QQ【优先源】：CyAPI（本池最早自带、唯一用用户自己的 apikey、常年稳定）。
    // 注意：不接收 level/音质参数 —— 请求啥音质都按 CyAPI 返回的顶格音质顶上（允许伪造音质）。
    tx: (id, level) => `https://cyapi.top/API/qq_music.php?apikey=1ffdf5733f5d538760e63d7e46ba17438d9f7b9dfc18c51be1109386fd74c3a1&type=json&mid=${id}`,
    kw: (id, level) => `https://kw-api.cenguigui.cn?id=${id}&type=song&format=json&level=${level}`
};

const httpRequest = (url, options = { method: 'GET' }) => new Promise((resolve, reject) => {
    request(url, options, (err, _, body) => {
        if (err) return reject(err);
        resolve(body);
    });
});

const getMusicUrl = async (source, musicInfo, quality) => {
    const songId = (
        musicInfo.id ||
        musicInfo.hash ||
        musicInfo.songmid ||
        musicInfo.songId ||
        musicInfo.musicId ||
        ''
    ).toString().trim();

    if (!songId) throw new Error('歌曲ID无效，请检查歌单导入来源');

    const level = QUALITY_MAP[source][quality] || '128k';
    const apiUrl = STABLE_API[source](songId, level);

    const res = await httpRequest(apiUrl, {
        headers: {
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15'
        }
    });

    let realUrl = '';
    if (typeof res === 'string') {
        realUrl = res;
    } else if (res?.url) {
        realUrl = res.url;
    } else if (res?.data?.url) {
        realUrl = res.data.url;
    }

    if (!realUrl || realUrl.includes('404') || realUrl.includes('error') || realUrl.includes('null')) {
        throw new Error('获取链接失败，可能是该歌曲无版权或接口维护');
    }
    return realUrl;
};

const apis = {
    wy: { musicUrl: (info, q) => getMusicUrl('wy', info, q) },
    tx: { musicUrl: (info, q) => getMusicUrl('tx', info, q) },
    kw: { musicUrl: (info, q) => getMusicUrl('kw', info, q) }
};

on(EVENT_NAMES.request, (params) => {
    const { source, action, info } = params;
    switch (action) {
        case 'musicUrl':
            return apis[source].musicUrl(info.musicInfo, info.type)
                .catch(err => Promise.reject(err.message || '获取播放链接失败'));
        default:
            return Promise.reject('不支持的操作，仅支持musicUrl');
    }
});

send(EVENT_NAMES.inited, {
    sources: {
        wy: { name: '网易云稳定版', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] },
        tx: { name: 'QQ音乐稳定版', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] },
        kw: { name: '酷狗稳定版', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] }
    }
});
