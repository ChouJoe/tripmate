// 计划页「旅途天气」数据组装（纯函数，可单测）
// 对应设计稿《天气模块 · 状态与规则》展示规则 01/02/03：
//   01 先取日期交集：今天起连续 N 个自然日（含今天，默认 7 天）∩ 旅行日期
//   02 城市来自当天计划：location 优先、title 兜底；未细分时仅单目的地可后备并标注
//   03 同日去重、跨城分列
'use strict'

const { iconOf } = require('./weather-icon.js')

const MAX_CITIES_PER_DAY = 3
const MAX_NAME_LEN = 20
const MULTI_DEST_RE = /(→|->|—|－|~|～|、|，|,|\/|至)/

// 明显不是「目的地城市」的泛化词，避免被当成城市去地理编码
const GENERIC_WORDS = new Set([
  '午餐', '晚餐', '早餐', '早午餐', '夜宵', '加餐', '吃饭', '喝咖啡',
  '入住', '退房', '办理入住', '办理退房', '酒店', '民宿', '餐厅', '机场', '车站',
  '抵达', '到达', '出发', '返程', '回程', '集合', '自由活动', '休息', '散步',
  '拍照', '购物', '看日出', '看日落', '打卡'
])

function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

// 日期一律按「客户端时区」计算，避免云函数容器时区（可能为 UTC）导致窗口/分组偏一天
// 默认 +8（北京时间），调用方可传 tz_offset（分钟，东为正）
const DEFAULT_OFFSET_MS = 8 * 3600 * 1000
const MAX_OFFSET_MIN = 14 * 60

function offsetMsOf(minutes) {
  const n = Number(minutes)
  if (!Number.isFinite(n)) return DEFAULT_OFFSET_MS
  const clamped = Math.max(-12 * 60, Math.min(MAX_OFFSET_MIN, n))
  return clamped * 60 * 1000
}

function formatUtcDate(d) {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

// Date（绝对时刻）-> 该时区下的日期 key；tzOffsetMinutes 东为正（北京=480）
function keyOfDate(d, tzOffsetMinutes) {
  return formatUtcDate(new Date(d.getTime() + offsetMsOf(tzOffsetMinutes)))
}

function keyOfTs(ts, tzOffsetMinutes) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return ''
  return formatUtcDate(new Date(n + offsetMsOf(tzOffsetMinutes)))
}

function todayKey(now, tzOffsetMinutes) {
  if (now instanceof Date) return keyOfDate(now, tzOffsetMinutes)
  if (typeof now === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(now)) return now
  const n = Number(now)
  return formatUtcDate(new Date((Number.isFinite(n) && n > 0 ? n : Date.now()) + offsetMsOf(tzOffsetMinutes)))
}

// 纯日历日期解析（返回 UTC 午夜的毫秒数，不受容器时区影响）
function parseKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''))
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(ms) ? null : new Date(ms)
}

function addDays(key, n) {
  const d = parseKey(key)
  if (!d) return ''
  return formatUtcDate(new Date(d.getTime() + n * 24 * 3600 * 1000))
}

function mdOf(key) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(key || ''))
  return m ? `${Number(m[1])}/${Number(m[2])}` : ''
}

function dotOf(key) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(key || ''))
  return m ? `${Number(m[1])}.${Number(m[2])}` : ''
}

function rangeTextOf(start, end) {
  const a = dotOf(start)
  const b = dotOf(end)
  if (!a && !b) return ''
  if (!a) return b
  if (!b || start === end) return a
  return `${a}—${b}`
}

// 「抵达厦门」「去鼓浪屿」这类位移动词可以剥掉，剩下的往往是地名
const LOCATION_PREFIX_RE = /^(?:抵达|到达|前往|回到|出发|返程|入住|退房|游览|参观|办理入住|办理退房|办理|飞往|开往|赶到|回|去)\s*(?:到|至)?\s*/
// 「看日出」「吃海鲜」这类活动描述，剥完也不是地名，直接丢弃
const ACTIVITY_PREFIX_RE = /^(?:看|吃|喝|逛|玩|拍|买|乘|坐|打|赶|体验|集合|休息|自由|洗|睡|值机|登机|取|还)/

// 计划文本 -> 城市候选；空串表示不是地名
function normalizeCityName(raw) {
  let s = String(raw === undefined || raw === null ? '' : raw).trim()
  if (!s) return ''
  // 去掉「第2站」「Day 2」「09:00」等前缀，以及尾部括号补充
  s = s.replace(/^第[一二三四五六七八九十百\d]+站[\s·:：-]*/g, '')
  s = s.replace(/^(day|Day|DAY)\s*\d+[\s·:：-]*/g, '')
  s = s.replace(/^\d{1,2}[:：]\d{2}\s*/g, '')
  // 位移动词可能叠加（出发去厦门），最多剥两层
  for (let i = 0; i < 2; i++) {
    const next = s.replace(LOCATION_PREFIX_RE, '')
    if (next === s) break
    s = next.trim()
  }
  s = s.replace(/[（(][^（()）]{0,12}[)）]\s*$/g, '')
  s = s.replace(/\s{2,}/g, ' ')
  s = s.trim()
  if (!s) return ''
  if (s.length > MAX_NAME_LEN) return ''
  if (GENERIC_WORDS.has(s)) return ''
  if (ACTIVITY_PREFIX_RE.test(s)) return ''
  return s
}

function isMultiDestination(destination) {
  const s = String(destination || '').trim()
  return !!s && MULTI_DEST_RE.test(s)
}

// title 兜底：location 为空时用标题，已被 normalizeCityName 过滤掉动作描述
function placeNameOf(item) {
  return normalizeCityName(item && item.location) || normalizeCityName(item && item.title)
}

function candidatesOf(list) {
  const out = []
  const seen = new Set()
  for (const it of list) {
    const name = placeNameOf(it)
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push({ name, source: 'plan' })
    if (out.length >= MAX_CITIES_PER_DAY) break
  }
  return out
}

/**
 * @param {object} opts
 * @param {object} opts.trip      { start_date, end_date, destination }
 * @param {Array}  opts.items     行程明细 [{ plan_time, title, location }]
 * @param {Array}  opts.overrides 目的地覆盖 [{ date, name, source:'manual'|'dismissed' }]
 * @param {number|Date|string} opts.now
 * @param {number} opts.windowDays 预报窗口天数（默认 3；生产摘要由云函数显式传入 16）
 */
function buildWeatherPlan({ trip, items = [], overrides = [], now, windowDays = 3, tzOffsetMinutes } = {}) {
  const start = String((trip && trip.start_date) || '').trim()
  const end = String((trip && trip.end_date) || '').trim()
  const rangeText = rangeTextOf(start, end)
  const days = Number(windowDays) > 0 ? Math.floor(Number(windowDays)) : 3

  if (!parseKey(start) || !parseKey(end) || start > end) {
    return { status: 'no_dates', start, end, rangeText, windowEnd: '', days: [], pending: [] }
  }

  const today = todayKey(now, tzOffsetMinutes)
  const windowEnd = addDays(today, days - 1)

  if (today > end) {
    return { status: 'ended', start, end, rangeText, windowEnd, days: [], pending: [] }
  }
  // 旅行开始日还在预报窗口之外：整卡空态（状态 D）
  if (start > windowEnd) {
    return { status: 'not_started', start, end, rangeText, windowEnd, days: [], pending: [] }
  }

  const from = today > start ? today : start
  const to = end < windowEnd ? end : windowEnd

  // 按日期聚合行程明细（同日按时间升序）
  const byDate = new Map()
  for (const it of items) {
    const key = keyOfTs(it && it.plan_time, tzOffsetMinutes)
    if (!key) continue
    if (!byDate.has(key)) byDate.set(key, [])
    byDate.get(key).push(it)
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => Number(a.plan_time) - Number(b.plan_time))
  }

  const manualByDate = new Map()
  const dismissedByDate = new Map()
  for (const ov of overrides) {
    const date = String((ov && ov.date) || '')
    const name = normalizeCityName(ov && ov.name) || String((ov && ov.name) || '').trim()
    if (!date || !name) continue
    if (ov.source === 'manual') {
      if (!manualByDate.has(date)) manualByDate.set(date, [])
      const list = manualByDate.get(date)
      if (!list.some((c) => c.name === name)) list.push({ name, source: 'manual' })
    } else if (ov.source === 'dismissed') {
      if (!dismissedByDate.has(date)) dismissedByDate.set(date, new Set())
      dismissedByDate.get(date).add(name)
    }
  }

  const destination = String((trip && trip.destination) || '').trim()
  const canFallback = !!destination && !isMultiDestination(destination)

  const planDays = []
  const pending = []

  for (let key = from; key <= to; key = addDays(key, 1)) {
    const md = mdOf(key)
    const manual = manualByDate.get(key) || []
    if (manual.length) {
      planDays.push({
        date: key,
        md,
        isToday: key === today,
        cities: manual.slice(0, MAX_CITIES_PER_DAY),
        unknown: false
      })
      continue
    }

    const dismissed = dismissedByDate.get(key) || new Set()
    let cities = candidatesOf(byDate.get(key) || []).filter((c) => !dismissed.has(c.name))

    if (!cities.length && canFallback && !dismissed.has(destination)) {
      const name = normalizeCityName(destination) || destination
      cities = [{ name, source: 'trip_dest' }]
    }

    const unknown = !cities.length
    planDays.push({ date: key, md, isToday: key === today, cities, unknown })
    if (unknown) pending.push({ key: `u-${key}`, type: 'unknown', date: key, md, text: '当天目的地未确定' })
  }

  // 旅行日期中超出预报窗口的部分，只提示不推测
  if (to < end) {
    const fromKey = addDays(to, 1)
    const mdText = fromKey === end ? mdOf(fromKey) : `${mdOf(fromKey)}—${mdOf(end)}`
    pending.push({ key: 'overflow', type: 'overflow', date: fromKey, md: mdText, text: '临近出发再查看' })
  }

  return { status: 'ok', start, end, rangeText, windowEnd, days: planDays, pending }
}

function toNum(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// 「福建省漳州市东山县」-> 「东山县」；识别失败返回空串
function shortLabel(district) {
  const s = String(district || '').trim()
  if (!s) return ''
  const m = /([^省市自治区特别行政]{1,6}[市县区旗])$/.exec(s)
  return m ? m[1] : ''
}

/**
 * 从高德输入提示里挑选最贴合的地名（同名地名很多，如「东山」在苏州/台南/漳州都有）
 * 规则：行政区名与查询词贴合优先，命中行程目的地文本优先，排除台湾默认结果
 */
function pickTip(tips, name, context = '') {
  const list = Array.isArray(tips) ? tips : []
  const ctx = String(context || '').trim()
  let best = null
  let bestScore = -1
  for (const t of list) {
    if (!t || !/^\d{6}$/.test(t.adcode || '')) continue
    let score = 0
    // 台湾地区 adcode 以 71 开头，非「台湾」相关行程时降权
    if (t.adcode.indexOf('71') === 0 && ctx.indexOf('台') === -1) score -= 5
    if (t.name === name) score += 3
    else if (t.name && (t.name.indexOf(name) === 0 || name.indexOf(t.name) === 0)) score += 1
    const district = String(t.district || '')
    if (ctx && district && district.indexOf(ctx) > -1) score += 4
    if (ctx && t.name && String(t.name).indexOf(ctx) > -1) score += 3
    if (/[市县区旗]$/.test(district)) score += 1
    if (score > bestScore) {
      bestScore = score
      best = t
    }
  }
  return best
}

// 「福建省漳州市东山县」-> 「漳州市」；识别失败返回空串
function cityOfDistrict(district) {
  const s = String(district || '').trim()
  if (!s) return ''
  const m = /([^省市自治区特别行政]{2,8}市)/.exec(s)
  return m ? m[1] : ''
}

// 品类/品牌词（酒店、餐厅…）只能说明「在哪座城市」，不能确定区县
const CATEGORY_RE = /(酒店|民宿|宾馆|公寓|客栈|饭店|餐厅|咖啡馆|咖啡|食堂|商场|广场|超市|便利店|停车场)/

/**
 * 从输入提示里给出「可信的行政区」；无法确定时返回 null（调用方不展示这一行）
 * @param {Array}  tips     高德输入提示（已过滤空 adcode）
 * @param {string} name     计划里写的地点
 * @param {string} cityName 行程城市名（可选，如「杭州市」）
 */
function resolveTipChoice(tips, name, cityName = '') {
  const list = (Array.isArray(tips) ? tips : []).filter((t) => t && /^\d{6}$/.test(t.adcode || ''))
  if (!list.length) return null
  // 「亚朵酒店」这类品类词只能确定城市，不定区县（交给上层回落到行程城市）
  if (CATEGORY_RE.test(name)) return null

  const inCity = cityName ? list.filter((t) => String(t.district || '').indexOf(cityName) > -1) : []
  // 有同城结果就用同城结果；否则用全量结果（允许跨城市的当日安排，如「杭州西湖」）
  const pool = inCity.length ? inCity : list
  const scoped = inCity.length > 0

  const contains = (t) => String(t.district || '').indexOf(name) > -1
  const variants = (arr) => [...new Set(arr)]
  const districtEntry = (t) => {
    const entry = { adcode: t.adcode, label: shortLabel(t.district) || String(t.name || '').slice(0, 8) }
    if (t.location) entry.location = t.location
    return entry
  }

  const distinct = variants(pool.map((t) => t.adcode))
  const exacts = pool.filter(contains)
  const exactCodes = variants(exacts.map((t) => t.adcode))
  // 地点名在结果里出现（容许截断：西湖岳庙 -> 西湖）
  const short = name.length > 2 ? name.slice(0, 2) : name
  const nameMatched = pool.some((t) => {
    const n = String(t.name || '')
    const d = String(t.district || '')
    return n.indexOf(name) > -1 || d.indexOf(name) > -1 || n.indexOf(short) > -1
  })

  // 1) 全部落在同一个区县
  if (distinct.length === 1) {
    // 没有同城约束时，要求地点名确实出现在结果里，避免把无关词硬套到某个区县
    if (!scoped && !nameMatched) return null
    return districtEntry(pool[0])
  }

  // 2) 区县名直接命中（西湖 -> 西湖区），且唯一
  if (exactCodes.length === 1) return districtEntry(exacts[0])

  // 3) 跨多个区县但同属一座城市（杭州西湖 -> 杭州市），按城市返回
  const cities = variants(pool.map((t) => cityOfDistrict(t.district)).filter(Boolean))
  if (cities.length === 1) {
    if (!scoped && !nameMatched && !exacts.length) return null
    return { cityLevel: true, cityName: cities[0], label: cities[0] }
  }

  // 4) 跨城市且无法判断（如「西湖」同时命中南昌/杭州）-> 不猜
  return null
}

/**
 * 把预报数据合并成卡片行
 * @param {object} plan buildWeatherPlan 的结果
 * @param {object} data { entries: { [name]: { adcode, label } }, bundles: { [adcode]: { city, casts[] } } }
 */
function buildRows(plan, data = {}) {
  const entries = data.entries || {}
  const bundles = data.bundles || {}
  const rows = []
  if (!plan || plan.status !== 'ok') return rows
  // 同一天不同地点若解析到同一行政区，只保留一行
  const seen = new Set()

  for (const day of plan.days) {
    for (const city of day.cities) {
      const entry = entries[city.name] || null
      const adcode = (entry && entry.adcode) || ''
      // 解析不出城市（例如计划只写了「亚朵酒店」）：整行不展示
      if (!adcode) continue
      const dedupeKey = `${day.date}|${adcode}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      const bundle = bundles[adcode] || null
      const list = (bundle && bundle.casts) || []
      const cast = list.find((c) => c && c.date === day.date) || null
      // 高德免费预报只有 4 天（今天+3），更远的日期：能拿到就展示，拿不到标记为超范围
      const lastDate = list.length ? String(list[list.length - 1].date || '') : ''
      const beyond = !cast && !!lastDate && day.date > lastDate
      const condition = cast ? String(cast.dayweather || '') : ''
      rows.push({
        key: `${day.date}|${city.name}`,
        date: day.date,
        md: day.md,
        isToday: day.isToday,
        // 展示天气所属行政区（接口返回），而不是用户输入的计划地点
        name: (bundle && bundle.city) || (entry && entry.label) || city.name,
        // 计划原文：手动目的地的增删都要用它匹配数据库记录（展示名会变成行政区名）
        planName: city.name,
        adcode,
        source: city.source,
        condition,
        // 数据来源：高德 / Open-Meteo（补位）
        dataSource: cast ? (cast.source === 'open-meteo' ? 'open-meteo' : 'amap') : '',
        icon: cast ? iconOf(condition) : 'unknown',
        high: cast ? toNum(cast.daytemp) : null,
        low: cast ? toNum(cast.nighttemp) : null,
        missing: !cast,
        beyond
      })
    }
  }
  return rows
}

module.exports = {
  MAX_CITIES_PER_DAY,
  normalizeCityName,
  isMultiDestination,
  offsetMsOf,
  keyOfDate,
  keyOfTs,
  todayKey,
  addDays,
  mdOf,
  rangeTextOf,
  buildWeatherPlan,
  buildRows,
  shortLabel,
  cityOfDistrict,
  pickTip,
  resolveTipChoice
}