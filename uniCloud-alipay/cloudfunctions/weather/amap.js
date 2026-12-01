// 高德 Web 服务 API 轻封装（地理编码 / 天气查询 / 输入提示）
// 注意：天气接口路径是 /v3/weather/weatherInfo，
// 写成 /v3/weather/weather 会返回 infocode=10002（SERVICE_NOT_AVAILABLE，与无权限同码）
'use strict'

const { KEY, HOST, TIMEOUT } = require('./amap-config.js')
const { createPacer } = require('./rate-limit.js')

function buildUrl(path, params) {
  const qs = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
    .join('&')
  return HOST + path + '?' + qs + '&key=' + encodeURIComponent(KEY)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function once(path, params) {
  const res = await uniCloud.httpclient.request(buildUrl(path, params), {
    method: 'GET',
    dataType: 'json',
    timeout: TIMEOUT
  })
  const body = res && res.data
  if (!body || String(body.status) !== '1') {
    const err = new Error((body && body.info) || 'AMAP_ERROR')
    err.infocode = body && body.infocode ? String(body.infocode) : ''
    throw err
  }
  return body
}

// 高德个人账号：每个服务 3 次/秒（搜索类与天气类分开计）
// 340ms 间隔：任意 1 秒窗口内最多 3 次（0/340/680/1020），且串行执行不会突发
const searchPacer = createPacer({ minIntervalMs: 340 })
const weatherPacer = createPacer({ minIntervalMs: 340 })

async function request(path, params, kind = 'search') {
  const pacer = kind === 'weather' ? weatherPacer : searchPacer
  for (let attempt = 0; attempt < 3; attempt++) {
    await pacer.take()
    try {
      return await once(path, params)
    } catch (e) {
      // 10004 / 10021 = 访问过于频繁（实测高德返回 10021）：退避后重试
      const limited = e && (e.infocode === '10004' || e.infocode === '10021')
      if (limited && attempt < 2) {
        // 记录节流命中次数，便于在云函数日志里监控配额压力
        console.warn('[weather] amap 限流', e.infocode, kind, 'attempt', attempt + 1)
        await sleep(800 + attempt * 400)
        continue
      }
      throw e
    }
  }
  throw new Error('AMAP_RATE_LIMIT')
}

// 地名/标签 -> { adcode, city, district, label }；无结果返回 null
async function geocode(address) {
  const q = String(address || '').trim()
  if (!q) return null
  const body = await request('/v3/geocode/geo', { address: q }, 'search')
  const first = (body.geocodes || [])[0]
  if (!first || !/^\d{6}$/.test(first.adcode || '')) return null
  return {
    adcode: first.adcode,
    city: first.city || '',
    district: first.district || '',
    province: first.province || '',
    level: first.level || '',
    // "lng,lat"：供 Open-Meteo 补位预报使用
    location: first.location || '',
    label: first.city || first.district || ''
  }
}

// adcode -> { adcode, city, province, casts[] }（casts 含今天共 4 天）
// 返回体里的 city 是「天气所属行政区」，展示层要用它，而不是用户输入的地点
async function forecast(adcode) {
  const city = String(adcode || '').trim()
  if (!/^\d{6}$/.test(city)) return null
  const body = await request('/v3/weather/weatherInfo', { city, extensions: 'all' }, 'weather')
  const first = (body.forecasts || [])[0]
  if (!first) return null
  return {
    adcode: first.adcode || city,
    city: first.city || '',
    province: first.province || '',
    casts: first.casts || []
  }
}

// 关键词 -> 候选目的地（仅保留有 adcode 的行政区/地点）
// city 传入可把搜索限制在某个城市内（citylimit=true）
async function inputtips(keywords, opts = {}) {
  const kw = String(keywords || '').trim()
  if (!kw) return []
  const params = { keywords: kw, datatype: 'all' }
  if (opts.city) {
    params.city = opts.city
    if (opts.citylimit) params.citylimit = 'true'
  }
  const body = await request('/v3/assistant/inputtips', params, 'search')
  return (body.tips || [])
    .filter((t) => t && /^\d{6}$/.test(t.adcode || '') && t.name)
    .slice(0, 8)
    .map((t) => ({
      name: String(t.name).slice(0, 20),
      adcode: t.adcode,
      district: t.district || '',
      location: t.location || ''
    }))
}

module.exports = { geocode, forecast, inputtips }