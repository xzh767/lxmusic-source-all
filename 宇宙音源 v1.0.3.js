/*!
 * @name 宇宙音源
 * @author Toskysun
 * @description 超级无敌究极至尊拼好源！交流群：1064805856。
 * @version 1.0.3
 */
;(function () {
  'use strict'
  const { EVENT_NAMES, on, send, request, utils } = globalThis.lx
  const enc = encodeURIComponent
  const names = { tx: 'QQ音乐', wy: '网易云音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐', qs: '汽水音乐' }
  const qqLevels = { '128k': 6, '320k': 8, flac: 10, flac24bit: 10, hires: 14, atmos: 13, atmos_plus: 16, master: 14 }
  const rates = { '128k': 128, '320k': 320, flac: 740 }
  const cache = new Map()
  const pending = new Map()
  const cooldown = new Map()

  function get(url, headers = {}) {
    const timeout = url.startsWith(xhBase) ? 8500 : /vkeys\.cn|haitangw\./.test(url) ? 6000 : 4000
    return new Promise((resolve, reject) => {
      let cancel
      const timer = setTimeout(() => {
        reject(Error('请求超时'))
        if (typeof cancel === 'function') cancel()
      }, timeout)
      try {
        cancel = request(url, { method: 'GET', headers, timeout }, (err, response, body) => {
          clearTimeout(timer)
          if (err || response?.statusCode >= 400) {
            if (url.startsWith(xhBase) && [401, 403].includes(response?.statusCode)) cache.delete('xh-session')
            return reject(Error('接口不可用'))
          }
          let data = response?.body ?? body
          if (typeof data === 'string') {
            try { data = JSON.parse(data) } catch {}
          }
          resolve(data)
        })
      } catch (err) {
        clearTimeout(timer)
        reject(err)
      }
    })
  }

  function audioResult(root, url) {
    const data = root?.data
    const parts = [data?.data, data, root, data?.extra, root?.extra].filter(Boolean)
    url = url || parts.find(x => typeof x.url === 'string')?.url
    const param = name => {
      const match = typeof url === 'string' && url.match(new RegExp('[?&]' + name + '=([^&#]+)', 'i'))
      if (!match) return ''
      try { return decodeURIComponent(match[1]) } catch { return '' }
    }
    const ekey = parts.map(x => x.ekey || x.eKey).find(x => typeof x === 'string' && x.trim()) || param('ekey')
    const format = parts.find(x => typeof x.format === 'string' && x.format)?.format || param('format')
    const protectedStream = parts.some(x => [1, '1', true, 'true'].includes(x.encrypted))
    return { url, ekey, format, protectedStream }
  }

  function validate(value, q) {
    const { url, ekey, format, protectedStream } = typeof value === 'string' ? audioResult(null, value) : value
    if (typeof url !== 'string' || url.length > 2048 || !/^https?:\/\/[^\s/?#]+\/[^\s]+$/i.test(url)) throw Error('无播放地址')
    const ext = url.split(/[?#]/)[0].match(/\.([\w]+)$/)?.[1]?.toLowerCase() || ''
    const declared = String(format || '').toLowerCase().replace(/^\./, '')
    const encrypted = [ext, declared].find(f => /^(mflac0?|mgg[01]?|mmp[34]|qmc(flac|ogg|[023]))$/.test(f))
    if (/^(jpg|jpeg|png|webp|gif|html?|json|lrc)$/.test(ext)) throw Error('非音频')
    if (!q.endsWith('k') && [ext, declared].some(f => /^(mp3|aac|m4a|ogg|mgg[01]?|mmp[34]|qmcogg|wma|opus|mp4)$/.test(f))) throw Error('音质不符')
    const key = typeof ekey === 'string' ? ekey.trim() : ''
    if ((encrypted || protectedStream) && key.length < 32) throw Error('加密音频缺少有效 ekey')
    if (key.length >= 32) return { url, ekey: key, format: encrypted || declared || ext, quality: q }
    return url
  }

  function cached(key, load) {
    const hit = cache.get(key)
    if (hit && hit.until > Date.now()) return hit.url
    if (!pending.has(key)) {
      const result = load().then(url => {
        if (cache.size >= 160) cache.delete(cache.keys().next().value)
        cache.set(key, { url, until: Date.now() + 120000 })
        return url
      }).finally(() => pending.delete(key))
      pending.set(key, result)
    }
    return pending.get(key)
  }

  function qq(id, q, level = qqLevels[q]) {
    return cached(JSON.stringify(['vkeys', id, level]), async () => {
      const item = await qqUrl(id, q, level)
      validate(item, q)
      return item
    })
  }

  async function qqUrl(id, q, level) {
    const result = await get('https://api.vkeys.cn/music/tencent/song/link?mid=' + id + '&quality=' + level)
    const data = result.data
    if (data?.songMID && enc(data.songMID) !== id) throw Error('歌曲不符')
    const kbps = parseInt(data?.kbps, 10)
    if (kbps && kbps < (q === '128k' ? 110 : q === '320k' ? 270 : 330)) throw Error('码率偏低')
    return audioResult(result, data?.url || data?.link)
  }

  function normalize(value) {
    return String(value || '').replace(/&amp;/g, '&').replace(/\s+/g, '').toLowerCase()
  }

  function matches(m, name, singer, seconds) {
    const duration = /^\d+:\d+$/.test(m.interval) ? m.interval.split(':').reduce((a,b) => a * 60 + Number(b), 0) : 0
    return normalize(name) === normalize(m.name) && normalize(singer) === normalize(m.singer) &&
      (!duration || !seconds || Math.abs(duration - seconds) <= 5)
  }

  async function matchNetease(m) {
    const query = '?type=1&limit=20&s=' + enc(m.name + ' ' + m.singer)
    for (const path of ['get', 'get/web']) {
      try {
        const data = await get('https://music.163.com/api/search/' + path + query)
        const hit = data.result.songs.find(x => matches(m, x.name, x.artists.map(a => a.name).join('、'), x.duration / 1000))
        if (hit?.id) return enc(hit.id)
      } catch {}
    }
    throw Error('网易云无匹配版本')
  }

  async function miguInfo(m) {
    const id = m.copyrightId
    if (!id || (m.name && m.singer)) return m
    const data = await get('https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceType=2&copyrightId=' + enc(id))
    const song = data.resource?.find(x => String(x.copyrightId) === String(id))
    if (!song?.songName || !song.singer) throw Error('咪咕歌曲信息不完整')
    if ((m.name && normalize(m.name) !== normalize(song.songName)) ||
        (m.singer && normalize(m.singer) !== normalize(song.singer))) throw Error('咪咕歌曲信息不符')
    return { ...m, name: song.songName, singer: song.singer }
  }

  async function matchKugou(m, q) {
    const data = await get('https://songsearch.kugou.com/song_search_v2?page=1&pagesize=20&keyword=' + enc(m.name + ' ' + m.singer))
    const hit = data.data.lists.find(x => matches(m, x.SongName, x.SingerName, x.Duration))
    const field = { '128k': 'FileHash', '320k': 'HQFileHash', flac: 'SQFileHash' }[q]
    if (!hit?.[field] || (m.hash && normalize(m.hash) !== normalize(hit.FileHash))) throw Error('酷狗无匹配版本')
    return kugou({ _types: { [q]: { hash: hit[field] } } }, q)
  }

  async function matchQQ(m) {
    if (!m.name || !m.singer) throw Error('缺少匹配信息')
    const data = await get('https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&p=1&n=10&w=' + enc(m.name + ' ' + m.singer))
    const hit = data.data.song.list.find(x => matches(m, x.songname, x.singer.map(a => a.name).join('、'), x.interval))
    if (!hit?.songmid) throw Error('未找到同一版本')
    return enc(hit.songmid)
  }

  async function luna(id, q, endpoint) {
    const data = await get('https://beta-luna.douyin.com/luna/h5/' + endpoint + '?track_id=' + id + '&device_platform=web')
    const player = (data.seo_track || data).track_player
    const raw = player.video_model || player.videoModel
    const model = typeof raw === 'string' ? JSON.parse(raw) : raw
    const quality = q === '320k' ? 'highest' : 'higher'
    const item = model.video_list.find(x => x.video_meta?.quality === quality)
    return item?.main_url || item?.backup_url
  }

  async function kugou(m, q) {
    const hash = m._types?.[q]?.hash || (q === '128k' ? m.hash : null)
    if (!hash) throw Error('缺少对应音质哈希')
    const key = utils.crypto.md5(hash + 'kgcloudv2')
    const data = await get('https://trackercdn.kugou.com/i/v2/?cdnBackup=1&behavior=download&pid=1&cmd=21&appid=1001&hash=' + enc(hash) + '&key=' + enc(key))
    const urls = data.mp3Url || data.url || data.data?.url
    return audioResult(data, Array.isArray(urls) ? urls[0] : urls)
  }

  const xhBase = 'https://yy.kxwa.top/lx/api/'
  const xhHeaders = { 'User-Agent': 'lx-music', 'X-Client': 'LX-Music-Mobile' }
  const device = 'lx-online-' + Math.random().toString(36).slice(2, 12)

  async function xinghai(source, m, q) {
    const songmid = m.songmid || m.id || m.hash
    const params = source === 'kg'
      ? { source, quality: q, songmid, albumId: m.albumId || '', mainHash: m.hash || '' }
      : { source, name: m.name || '', singer: m.singer || '', songmid, interval: m.interval || '', albumName: m.albumName || '', quality: q }
    const hash = m._types?.[q]?.hash
    if (source === 'kg' && hash) params.hash = hash
    const query = Object.keys(params).map(k => k + '=' + enc(params[k])).join('&')
    const token = await cached('xh-session', async () => {
      const ticket = await get(xhBase + 'token.php?device_id=' + device, xhHeaders)
      if (!ticket?.data?.token) throw Error('会话不可用')
      return ticket.data.token
    })
    return cached('xh:' + query, async () => {
      const result = await get(xhBase + '?' + query, { ...xhHeaders, 'X-Token': token })
      if (result.code === 401 || result.code === 403) cache.delete('xh-session')
      if (result.code !== 200 || (result.quality && result.quality !== q) || (source === 'kw' && q === 'hires' && result.quality !== q)) throw Error('未取得指定音质')
      const item = audioResult(result)
      if (source === 'kw' && !item.ekey && item.url?.startsWith(xhBase + 'kwplay.php?') &&
          (result.encrypted || item.format === 'mflac')) {
        const header = await get(item.url, { Range: 'bytes=0-3' })
        const magic = typeof header === 'string' ? header.slice(0, 4)
          : String.fromCharCode(...new Uint8Array(header).slice(0, 4))
        if (magic !== 'fLaC') throw Error('无法确认代理音频格式')
        item.format = 'flac'
        item.protectedStream = false
      }
      validate(item, q)
      return item
    })
  }

  async function originalTrack(id) {
    const page = await get('https://beta-luna.douyin.com/luna/h5/seo_track?track_id=' + id + '&device_platform=web')
    const vid = page.seo_track?.track?.vid
    if (!vid) throw Error('没有汽水资源编号')
    const ticket = await get('https://api-vehicle.volcengine.com/v1/video/url?video_id=' + enc(vid) + '&codec_type=6&format_type=0',
      { 'User-Agent': 'okhttp/3.12.13', Accept: 'application/json' })
    const data = ticket.data
    const model = typeof data.video_model === 'string' ? JSON.parse(data.video_model) : data.video_model
    const tracks = Object.values(model.video_list || {})
    const urls = Object.values(data.video_list || {})
    const index = tracks.findIndex(x => x.quality === 'original' && x.vtype === 'wav' && (!x.encryption_method || x.encryption_method === 'none'))
    if (index < 0 || tracks.length !== urls.length) throw Error('没有原始 WAV')
    return urls[index]?.main_url || urls[index]?.backup_url
  }

  async function miguNative(m, q) {
    const song = m.songmid || m.songId
    const tone = { '128k': 'PQ', '320k': 'HQ', flac: 'SQ' }[q]
    const result = await get('https://app.c.nf.migu.cn/MIGUM2.0/strategy/listen-url/v2.4?netType=01&resourceType=2&songId=' + enc(song) + '&toneFlag=' + tone,
      { 'User-Agent': 'okhttp/3.12.12', channel: '014000D' })
    if (result.data?.audioFormatType !== tone) throw Error('咪咕未返回指定档位')
    return audioResult(result)
  }

  const netease = {
    official: async (id, q) => {
      const result = await get('https://music.163.com/api/song/enhance/player/url?ids=%5B' + id + '%5D&br=' + rates[q] * 1000)
      const row = result.data[0]
      if (row.freeTrialInfo || row.br < rates[q] * 1000) throw Error('试听或降档')
      return audioResult(result, row.url)
    },
    bai: async (id, q) => audioResult(await get('http://106.55.0.102/baimusic/musicurl.php?source=wy&musicId=' + id + '&quality=' + q)),
    gd: async (id, q) => audioResult(await get('https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=' + id + '&br=' + rates[q])),
    haitang: async id => audioResult(await get('https://musicapi.haitangw.net/music/wy_song_kw.php?id=' + id + '&level=lossless')),
    bugpk: async id => audioResult(await get('https://api.bugpk.com/api/163_music?ids=' + id + '&level=standard&type=json')),
    meting: (id, q) => 'https://api.qijieya.cn/meting/?server=netease&type=url&id=' + id + '&br=' + rates[q],
    outer: id => 'https://music.163.com/song/media/outer/url?id=' + id + '.mp3'
  }

  const byQuality = {
    '128k': ['official', 'gd', 'bai', 'bugpk', 'outer', 'meting'],
    '320k': ['bai', 'official', 'gd', 'meting'],
    flac: ['gd', 'bai', 'haitang']
  }

  function routes(source, m, q) {
    const list = []
    const add = (name, run) => list.push({ name, run })
    const raw = m.songmid || m.trackId || m.songId || m.id
    const id = enc(source === 'kw' ? String(raw || '').replace(/^MUSIC_/, '') : raw || '')
    if (source === 'mg' && (m.songmid || m.songId)) add('miguNative', () => miguNative(m, q))
    if (id && source === 'wy' && !rates[q]) {
      const level = q === 'master' ? 'master' : 'atmos'
      add('baiHD', () => netease.bai(id, level))
      add('xinghai', () => xinghai(source, m, level))
      return list
    }
    if (source === 'kg' && !rates[q]) {
      const level = q === 'hires' || q === 'flac24bit' ? 'master' : q
      if (m.hash) add('xinghai', () => xinghai(source, m, level))
      return list
    }
    if (id && source === 'qs' && q === 'master') {
      add('original', () => originalTrack(id))
      return list
    }
    if (id && source === 'wy') {
      for (const name of byQuality[q] || []) add(name, () => netease[name](id, q))
    }
    if (id && source === 'kw' && !rates[q]) {
      add('xinghaiKw', () => xinghai('kw', { ...m, songmid: decodeURIComponent(id) }, q === 'flac24bit' ? 'hires' : q))
      return list
    }
    if (id && source === 'kw') {
      const br = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac' }[q]
      const mobile = async url => {
        const result = await get(url)
        const data = result.data
        if (data.rid && enc(String(data.rid).replace(/^MUSIC_/, '')) !== id) throw Error('歌曲不符')
        if (!(Number(data.bitrate) >= (q === '128k' ? 120 : q === '320k' ? 280 : 400))) throw Error('码率偏低')
        return audioResult(result)
      }
      add('jiakong', () => mobile('https://mobi.kuwo.cn/mobi.s?f=web&rid=' + id + '&br=' + br + '&source=jiakong&type=convert_url_with_sign&surl=1'))
      add('kuwoMobile', () => mobile('https://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + id + '&br=' + br))
      add('kuwo', () => mobile('http://mobi.kuwo.cn/mobi.s?f=web&user=0&source=__8_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + id + '&br=' + br))
      if (q === 'flac') {
        const lossless = async host => {
          const result = await get('https://' + host + '/music/kw.php?type=json&id=' + id + '&level=lossless')
          const data = result.data || result
          if (data.rid && enc(String(data.rid).replace(/^MUSIC_/, '')) !== id) throw Error('歌曲不符')
          const item = audioResult(result)
          if (!item.ekey && !/\.flac(?:[?#]|$)/i.test(item.url) && item.format !== 'flac') throw Error('未确认无损格式')
          return item
        }
        add('haitangFlac', () => lossless('musicapi.haitangw.net'))
        add('haitangMirrorFlac', () => lossless('music.haitangw.cc'))
        add('xinghaiKw', () => xinghai('kw', { ...m, songmid: decodeURIComponent(id) }, q))
      }
      if (q === '128k') {
        add('haitangMirror', async () => (await get('https://music.haitangw.cc/music/kw.php?type=json&id=' + id)).data.url)
        add('nmobiBackup', () => mobile('http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + id + '&br=' + br))
        add('kuwoAnti', async () => (await get('http://antiserver.kuwo.cn/anti.s?type=convert_url3&rid=MUSIC_' + id + '&format=mp3')).url)
        if (m.name && m.singer) add('oiKuwo', async () => {
          const query = enc(m.name + ' ' + m.singer)
          const { data } = await get('https://oiapi.net/api/Kuwo?msg=' + query + '&n=1&br=7')
          if (enc(String(data.rid).replace(/^MUSIC_/, '')) !== id || !matches(m, data.song, data.singer, Number(data.time))) throw Error('版本不符')
          if (Number(data.bitrate) < 120) throw Error('码率偏低')
          return data.url
        })
        add('haitangKw', async () => (await get('https://musicapi.haitangw.net/music/kw.php?type=json&id=' + id + '&level=standard')).data.url)
      }
    }
    if (source === 'kg' && (m._types?.[q]?.hash || (q === '128k' && m.hash))) add('kugou', () => kugou(m, q))
    if (source === 'qs' && id) {
      for (const endpoint of ['track_v2', 'seo_track']) add(endpoint, () => luna(id, q, endpoint))
      if (q === '128k') add('share', async () => {
        const html = await get('https://music.douyin.com/qishui/share/track?track_id=' + id)
        const raw = html.match(/_ROUTER_DATA\s*=\s*(\{[\s\S]*?\});/)
        return JSON.parse(raw[1]).loaderData.track_page.audioWithLyricsOption.url
      })
    }
    if (source === 'tx' && id) {
      add('qq', () => qq(id, q))
      if (q === '320k') add('qqOgg', () => qq(id, q, 9))
    }
    if (source !== 'tx' && source !== 'qs' && m.name && m.singer) {
      let matched
      const match = () => matched || (matched = matchQQ(m))
      add('sameSong', async () => qq(await match(), q))
      if (q === '320k') add('sameSongOgg', async () => qq(await match(), q, 9))
    }
    if (m.name && m.singer && rates[q] && source !== 'qs') {
      if (source !== 'wy') {
        let match
        const wyId = () => match || (match = matchNetease(m))
        for (const name of byQuality[q].slice(0, 2)) add('wy-' + name, async () => netease[name](await wyId(), q))
      }
      if (!m._types?.[q]?.hash && (source !== 'kg' || q !== '128k')) add('kgMatch', () => matchKugou(m, q))
    }
    return list
  }

  async function resolve(source, m, q) {
    const key = source + ':' + q + ':'
    const song = source === 'mg' ? await miguInfo(m) : m
    const chain = routes(source, song, q)
    const active = item => (cooldown.get(key + item.name) || 0) > Date.now()
    chain.sort((a,b) => Number(active(a)) - Number(active(b)))
    const deadline = Date.now() + 14000
    for (const item of chain) {
      if (Date.now() > deadline) break
      try {
        const url = validate(await item.run(), q)
        cooldown.delete(key + item.name)
        return url
      } catch {
        cooldown.set(key + item.name, Date.now() + 30000)
      }
    }
    throw Error(names[source] + ' ' + q + ' 无可用链接')
  }

  const sources = {}
  for (const source of Object.keys(names)) {
    const qualitys = source === 'qs' ? ['128k', '320k', 'master']
      : source === 'tx' ? Object.keys(qqLevels)
      : source === 'kw' ? [...Object.keys(rates), 'flac24bit', 'hires']
      : ['wy', 'kg'].includes(source) ? [...Object.keys(rates), 'flac24bit', 'hires', 'atmos', 'master']
      : Object.keys(rates)
    sources[source] = { name: names[source], type: 'music', actions: ['musicUrl'], qualitys }
  }
  on(EVENT_NAMES.request, async ({ source, action, info }) => {
    const q = info?.type || '320k'
    if (action !== 'musicUrl' || !sources[source]?.qualitys?.includes(q)) throw Error('不支持的请求')
    const m = info.musicInfo || {}
    const key = JSON.stringify([source,q,m.songmid,m.songId,m.id,m.hash,m.trackId,m.copyrightId,m.albumId,m.name,m.singer,m.interval,m._types?.[q]?.hash])
    return cached(key, () => resolve(source, m, q))
  })
  send(EVENT_NAMES.inited, { status: true, sources })
})()
