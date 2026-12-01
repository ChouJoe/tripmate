// Open-Meteo 免费天气源（无需 key，支持 16 天）
// 用途：高德免费预报只覆盖「今天 + 3 天」，第 5 天起用它补位
'use strict'

const HOST = 'https://api.open-meteo.com/v1/forecast'
const TIMEOUT = 3000

// WMO 天气代码 -> 中文描述（与 weather-icon 的图标族匹配）
const WMO_TEXT = {
  0: '晴',
  1: '晴间多云',
  2: '多云',
  3: '阴',
  45: '雾',
  48: '雾',
  51: '毛毛雨',
  53: '毛毛雨',
  55: '毛毛雨',
  56: '冻雨',
  57: '冻雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  66: '冻雨',
  67: '冻雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  77: '雪',
  80: '阵雨',
  81: '强阵雨',
  82: '强阵雨',
  85: '阵雪',
  86: '强阵雪',
  95: '雷阵雨',
  96: '雷阵雨',
  99: '雷阵雨'
}

/** WMO 代码 -> 中文天气现象 */
function wmoText(code) {
  const n = Number(code)
  return WMO_TEXT[n] || '未知'
}

function toNum(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * 按经纬度取逐日预报
 * @param {string} location "lng,lat"（高德 geocode/tips 的 location 字段）
 * @param {string} from 'YYYY-MM-DD'
 * @param {string} to   'YYYY-MM-DD'
 * @returns {Promise<Array>} 与高德 casts 同构：[{ date, dayweather, nightweather, daytemp, nighttemp }]
 */
async function daily(location, from, to) {
  const [lng, lat] = String(location || '').split(',').map((v) => Number(v))
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to))) return []

  const params = [
    `latitude=${lat}`,
    `longitude=${lng}`,
    'daily=weather_code,temperature_2m_max,temperature_2m_min',
    'timezone=Asia%2FShanghai',
    `start_date=${from}`,
    `end_date=${to}`
  ].join('&')

  const res = await uniCloud.httpclient.request(`${HOST}?${params}`, {
    method: 'GET',
    dataType: 'json',
    timeout: TIMEOUT
  })
  const body = res && res.data
  const d = body && body.daily
  if (!d || !Array.isArray(d.time)) return []

  const casts = []
  for (let i = 0; i < d.time.length; i++) {
    const code = (d.weather_code || [])[i]
    const high = toNum((d.temperature_2m_max || [])[i])
    const low = toNum((d.temperature_2m_min || [])[i])
    if (high === null || low === null) continue
    const text = wmoText(code)
    casts.push({
      date: String(d.time[i]).slice(0, 10),
      dayweather: text,
      nightweather: text,
      daytemp: String(Math.round(high)),
      nighttemp: String(Math.round(low)),
      source: 'open-meteo'
    })
  }
  return casts
}

module.exports = { daily, wmoText }