// 旅途天气云函数：计划页摘要（summary）/ 目的地搜索（search）/ 手动目的地增删
// Key 只存在于服务端；预报接口 4 天窗口、按 adcode 做 2h 缓存，个人账号 5000 次/月足够
'use strict'

const amap = require('./amap.js')
const openMeteo = require('./open-meteo.js')
const { readCache, writeCache, mapLimit } = require('./cache.js')
const { buildWeatherPlan, buildRows, normalizeCityName, shortLabel, cityOfDistrict, isMultiDestination, pickTip, resolveTipChoice, addDays } = require('./dest-summary.js')

const db = uniCloud.database()
const trips = db.collection('trips')
const members = db.collection('trip_members')
const items = db.collection('itinerary_items')
const destinations = db.collection('trip_destinations')

const GEO_TTL = 7 * 24 * 3600 * 1000
const FORECAST_TTL = 2 * 3600 * 1000
const OPEN_METEO_TTL = 2 * 3600 * 1000
const CONCURRENCY = 3 // 同时在飞上限；3 次/秒 由 amap.js 的 pacer 串行保证
// 云函数总超时约 5s，留出组装与缓存写入时间；两段各自设预算，避免解析吃掉全部时间
const RESOLVE_BUDGET_MS = 2000 // 地点 -> adcode 阶段
const TOTAL_BUDGET_MS = 4200 // 包含解析 + 天气请求

function ok(data = null) {
  return { code: 0, msg: 'ok', data }
}
function fail(msg, code = 1) {
  return { code, msg }
}

// 兼容 doc().get() 返回数组/对象两种情况
async function getDocRaw(col, id) {
  try {
    const res = await col.doc(id).get()
    const d = res && res.data
    return { data: Array.isArray(d) ? (d[0] || null) : (d || null) }
  } catch (e) {
    return { data: null }
  }
}

// uni-id-common token 鉴权：uid -> wx_openid（不信任 event.openid）
async function resolveAuth(event, context) {
  try {
    const uniID = require('uni-id-common')
    const uniIDIns = uniID.createInstance({ context })
    const tokenRes = await uniIDIns.checkToken(event.token)
    if (!tokenRes || !tokenRes.uid) return null
    const uRes = await getDocRaw(db.collection('uni-id-users'), tokenRes.uid)
    const u = uRes.data
    if (!u || !u.wx_openid) return null
    return { uid: tokenRes.uid, openid: u.wx_openid }
  } catch (e) {
    return null
  }
}

async function memberOf(tripId, openid) {
  const res = await members.where({ trip_id: tripId, openid }).get()
  return !!(res.data && res.data.length)
}

function clamp(n, min, max) {
  const v = Number(n)
  if (!Number.isFinite(v)) return min
  return Math.min(max, Math.max(min, Math.floor(v)))
}

// 行政区级别（用于行程锚点），排除兴趣点/住宅区等不可靠结果
const ADMIN_LEVELS = new Set(['国家', '省', '市', '区县', '开发区', '乡镇'])

// 城市名 -> 城市级 adcode（7 天缓存），用于「跨多个区县但同属一城」的场景
async function resolveCityAdcode(cityName) {
  const name = String(cityName || '').trim()
  if (!name) return null
  const cacheKey = `city|${name}`
  const cached = await readCache('geo', cacheKey)
  if (cached) return cached.unresolved ? null : { adcode: cached.adcode || '', location: cached.location || '' }
  try {
    const g = await amap.geocode(name)
    if (g && ADMIN_LEVELS.has(g.level)) {
      await writeCache('geo', cacheKey, { adcode: g.adcode, label: g.city || g.district || name, location: g.location || '' }, GEO_TTL)
      return { adcode: g.adcode, location: g.location || '' }
    }
  } catch (e) {
    // 网络/限流失败不写负缓存，下次重试
    return null
  }
  await writeCache('geo', cacheKey, { unresolved: true }, GEO_TTL)
  return null
}

// 行程锚点：把旅行目的地解析成「一座城市」；解析不出返回 null
async function resolveAnchor(destination) {
  const dest = String(destination || '').trim()
  if (!dest) return null
  const cacheKey = `anchor|${dest}`
  const cached = await readCache('geo', cacheKey)
  if (cached) return cached.unresolved ? null : cached

  let anchor = null
  let requestFailed = false
  try {
    const g = await amap.geocode(dest)
    const taiwan = g && g.adcode.indexOf('71') === 0 && dest.indexOf('台') === -1
    if (g && !taiwan && ADMIN_LEVELS.has(g.level)) {
      const name = g.city || g.district || dest
      anchor = { adcode: g.adcode, cityName: name, name, location: g.location || '' }
    }
  } catch (e) {
    anchor = null
    requestFailed = true
  }

  // 地理编码不可靠（如「东山岛」会命中住宅区）时，用输入提示消歧
  if (!anchor) {
    try {
      const tips = await amap.inputtips(dest)
      const best = pickTip(tips, dest, dest)
      if (best) {
        anchor = {
          adcode: best.adcode,
          cityName: cityOfDistrict(best.district) || shortLabel(best.district) || '',
          name: shortLabel(best.district) || String(best.name || '').slice(0, 8),
          location: best.location || ''
        }
      }
    } catch (e) {
      anchor = null
      requestFailed = true
    }
  }

  if (anchor) {
    await writeCache('geo', cacheKey, anchor, GEO_TTL)
  } else if (!requestFailed) {
    // 确实是「解析不出」才缓存一天；网络/限流失败不写负缓存
    await writeCache('geo', cacheKey, { unresolved: true }, 24 * 3600 * 1000)
  }
  return anchor
}

/**
 * 计划地点 -> { adcode, label }（7 天缓存）
 * 规则：
 *  - 行程城市可用时，只认同城的行政区；同城跨区县无法确定 -> 回落到整个城市
 *  - 没有行程城市时，只有「地名本身就是行政区」才采信
 *  - 仍无法确定 -> 返回 null（该行不展示天气）
 */
async function resolveEntry(name, anchor = null) {
  const anchorCode = anchor && anchor.adcode ? anchor.adcode : ''
  const cacheKey = anchorCode ? `${name}@${anchorCode}` : name
  const cached = await readCache('geo', cacheKey)
  if (cached) {
    if (cached.unresolved) return null
    if (!cached.adcode) return null
    if (!cached.location) {
      try {
        const g = await amap.geocode(name)
        if (g && g.location) {
          cached.location = g.location
          await writeCache('geo', cacheKey, cached, GEO_TTL)
        }
      } catch (e) {}
    }
    return cached
  }

  // 计划里写的就是行程城市本身
  const cityName = (anchor && anchor.cityName) || ''
  if (cityName && name && (name === cityName || cityName.indexOf(name) === 0 || name.indexOf(cityName) === 0)) {
    const hit = { adcode: anchor.adcode, label: anchor.name || cityName, location: anchor.location || '' }
    await writeCache('geo', cacheKey, hit, GEO_TTL)
    return hit
  }

  let tips = []
  let tipsFailed = false
  try {
    tips = await amap.inputtips(name)
  } catch (e) {
    tips = []
    tipsFailed = true
  }

  const choice = resolveTipChoice(tips, name, cityName)
  let entry = null
  if (choice && choice.adcode) {
    entry = { adcode: choice.adcode, label: choice.label, location: choice.location || '' }
  } else if (choice && choice.cityLevel) {
    // 跨多个区县但同属一座城市（如「杭州西湖」）：按城市取天气
    const city = await resolveCityAdcode(choice.cityName)
    if (city && city.adcode) entry = { adcode: city.adcode, label: choice.label, location: city.location || '' }
  }
  // 只有「品牌词/完全无法确定」才回落行程城市；
  // 计划里明确写了别的城市（如诸暨行程中出现「杭州西湖」）时，不要强行替换成行程城市
  if (!entry && anchor && anchor.adcode) {
    entry = { adcode: anchor.adcode, label: anchor.name || cityName, location: anchor.location || '' }
  }
  if (!entry) {
    // 负缓存：品牌词/无法确定的地点，7 天内不再重复解析；
    // 但请求本身失败（网络/限流）时不写，避免一次抖动污染一周
    if (!tipsFailed) await writeCache('geo', cacheKey, { unresolved: true }, GEO_TTL)
    return null
  }

  await writeCache('geo', cacheKey, entry, GEO_TTL)
  return entry
}

// 经纬度 + 日期区间 -> casts（Open-Meteo，2 小时缓存）
async function resolveOpenMeteo(location, from, to) {
  const key = `om|${location}|${from}|${to}`
  const cached = await readCache('weather', key)
  if (Array.isArray(cached) && cached.length) return cached
  try {
    const casts = await openMeteo.daily(location, from, to)
    if (casts.length) await writeCache('weather', key, casts, OPEN_METEO_TTL)
    return casts
  } catch (e) {
    return []
  }
}

// 高德只给 4 天：用 Open-Meteo 补齐超出部分；高德整体失败时整段兜底
async function fillBeyondHorizon(bundles, locByAdcode, planStart, planEnd) {
  if (!planStart || !planEnd) return
  await mapLimit(Object.keys(locByAdcode), CONCURRENCY, async (adcode) => {
    const location = locByAdcode[adcode]
    if (!location) return
    const bundle = bundles[adcode]

    // 高德没有数据（限流/失败）：整段用 Open-Meteo
    if (!bundle || !Array.isArray(bundle.casts) || !bundle.casts.length) {
      const casts = await resolveOpenMeteo(location, planStart, planEnd)
      if (casts.length) bundles[adcode] = { adcode, city: '', province: '', casts }
      return
    }

    const lastDate = String(bundle.casts[bundle.casts.length - 1].date || '')
    if (!lastDate || lastDate >= planEnd) return
    const extra = await resolveOpenMeteo(location, addDays(lastDate, 1), planEnd)
    if (extra.length) bundle.casts = bundle.casts.concat(extra)
  })
}

// adcode -> { adcode, city, province, casts[] }（2 小时缓存）
async function resolveCasts(adcode) {
  const cached = await readCache('weather', adcode)
  // 兼容旧版缓存（仅存了 casts 数组）
  if (Array.isArray(cached) && cached.length) return { adcode, city: '', province: '', casts: cached }
  if (cached && Array.isArray(cached.casts) && cached.casts.length) return cached
  try {
    const bundle = await amap.forecast(adcode)
    if (bundle && bundle.casts.length) await writeCache('weather', adcode, bundle, FORECAST_TTL)
    return bundle
  } catch (e) {
    return null
  }
}

function validDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) return { code: 401, msg: '登录已过期，请重新打开小程序' }
  const openid = authInfo.openid

  try {
    // ============ 计划页摘要 ============
    if (action === 'summary') {
      const trip_id = event.trip_id
      if (!trip_id) return fail('缺少旅行 ID')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员', 403)

      const trip = (await getDocRaw(trips, trip_id)).data
      if (!trip) return fail('旅行不存在')

      // 覆盖表可能尚未创建（首次部署），失败时按「无覆盖」继续，不影响主流程
      const itemRes = await items.where({ trip_id }).orderBy('plan_time', 'asc').limit(1000).get()
      let ovList = []
      try {
        const ovRes = await destinations.where({ trip_id }).limit(100).get()
        ovList = ovRes.data || []
      } catch (e) {
        ovList = []
      }

      const windowDays = clamp(event.window_days || 16, 1, 16)
      const plan = buildWeatherPlan({
        trip,
        items: itemRes.data || [],
        overrides: ovList,
        now: Date.now(),
        windowDays,
        // 客户端时区偏移（分钟，东为正）；不传则按 +8 处理
        tzOffsetMinutes: event.tz_offset
      })

      const base = {
        status: plan.status,
        rangeText: plan.rangeText,
        windowDays,
        rows: [],
        pending: plan.pending,
        updatedAt: Date.now()
      }
      if (plan.status !== 'ok') return ok(base)

      // 1) 行程锚点：单目的地行程才有城市兜底；多目的地不擅自选城
      const destination = String(trip.destination || '')
      const anchor = destination && !isMultiDestination(destination) ? await resolveAnchor(destination) : null

      // 2) 地点名 -> adcode（去重后并发解析；解析不出的保持 null）
      const names = []
      for (const day of plan.days) {
        for (const city of day.cities) {
          if (!names.includes(city.name)) names.push(city.name)
        }
      }
      const startedAt = Date.now()
      const overResolveBudget = () => Date.now() - startedAt > RESOLVE_BUDGET_MS
      const overTotalBudget = () => Date.now() - startedAt > TOTAL_BUDGET_MS

      const entries = {}
      await mapLimit(names, CONCURRENCY, async (name) => {
        if (overResolveBudget()) {
          entries[name] = null
          return
        }
        entries[name] = await resolveEntry(name, anchor)
      })

      // 3) adcode -> 预报（一次拿 4 天，覆盖整个 3 天窗口）
      const adcodes = []
      for (const name of names) {
        const entry = entries[name]
        if (entry && entry.adcode && !adcodes.includes(entry.adcode)) adcodes.push(entry.adcode)
      }
      const bundles = {}
      await mapLimit(adcodes, CONCURRENCY, async (adcode) => {
        if (overTotalBudget()) {
          bundles[adcode] = null
          return
        }
        bundles[adcode] = await resolveCasts(adcode)
      })

      // 4) 高德 4 天之外的日期用 Open-Meteo 补位
      const planStart = plan.days.length ? plan.days[0].date : ''
      const planEnd = plan.days.length ? plan.days[plan.days.length - 1].date : ''
      const locByAdcode = {}
      for (const name of names) {
        const entry = entries[name]
        if (entry && entry.adcode && entry.location && !locByAdcode[entry.adcode]) {
          locByAdcode[entry.adcode] = entry.location
        }
      }
      await fillBeyondHorizon(bundles, locByAdcode, planStart, planEnd)

      const rows = buildRows(plan, { entries, bundles })
      const allMissing = rows.length > 0 && rows.every((r) => r.missing)
      return ok({ ...base, rows, failed: allMissing, updatedAt: Date.now() })
    }

    // ============ 目的地搜索（手动补充） ============
    if (action === 'search') {
      const trip_id = event.trip_id
      const keywords = String(event.keywords || '').trim().slice(0, 20)
      if (!trip_id) return fail('缺少旅行 ID')
      if (!keywords) return fail('请输入目的地')
      // 防止把云函数当公共地理搜索代理，消耗高德配额
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员', 403)
      try {
        const list = await amap.inputtips(keywords)
        return ok(list)
      } catch (e) {
        return fail('搜索失败，请稍后重试')
      }
    }

    // ============ 手动指定当天目的地 ============
    if (action === 'addDest') {
      const trip_id = event.trip_id
      const date = String(event.date || '').slice(0, 10)
      const name = normalizeCityName(event.name) || String(event.name || '').trim().slice(0, 20)
      if (!trip_id || !validDate(date)) return fail('参数不正确')
      if (!name) return fail('请输入目的地')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')

      const trip = (await getDocRaw(trips, trip_id)).data
      const destination = trip ? String(trip.destination || '') : ''
      const anchor = destination && !isMultiDestination(destination) ? await resolveAnchor(destination) : null
      const entry = await resolveEntry(name, anchor)
      if (!entry) return fail('无法确定该地点所在城市，请换个更具体的名称')
      const adcode = entry.adcode

      // 同日同名覆盖先去重
      const dup = await destinations.where({ trip_id, date, name }).get()
      for (const doc of dup.data || []) {
        await destinations.doc(doc._id).remove()
      }

      const res = await destinations.add({
        trip_id,
        date,
        name,
        adcode,
        source: 'manual',
        created_by: openid,
        created_at: Date.now()
      })
      return ok({ _id: res.id, name, adcode })
    }

    // ============ 忽略某个自动识别到的城市 ============
    // 说明：当前版本前端未提供入口，保留该 action 供「忽略自动识别城市」功能使用
    if (action === 'dismissDest') {
      const trip_id = event.trip_id
      const date = String(event.date || '').slice(0, 10)
      const name = normalizeCityName(event.name) || String(event.name || '').trim().slice(0, 20)
      if (!trip_id || !validDate(date) || !name) return fail('参数不正确')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')

      // 手动指定的同名项直接删除，避免叠加
      const manual = await destinations.where({ trip_id, date, name, source: 'manual' }).get()
      for (const doc of manual.data || []) {
        await destinations.doc(doc._id).remove()
      }

      const exist = await destinations.where({ trip_id, date, name, source: 'dismissed' }).get()
      if (!exist.data || !exist.data.length) {
        await destinations.add({
          trip_id,
          date,
          name,
          adcode: '',
          source: 'dismissed',
          created_by: openid,
          created_at: Date.now()
        })
      }
      return ok(true)
    }

    // ============ 取消手动指定（回落到计划自动识别） ============
    if (action === 'removeDest') {
      const trip_id = event.trip_id
      const date = String(event.date || '').slice(0, 10)
      const name = normalizeCityName(event.name) || String(event.name || '').trim().slice(0, 20)
      if (!trip_id || !validDate(date) || !name) return fail('参数不正确')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')

      const res = await destinations.where({ trip_id, date, name }).get()
      for (const doc of res.data || []) {
        await destinations.doc(doc._id).remove()
      }
      return ok(true)
    }

    return fail('未知操作')
  } catch (e) {
    // 详细错误只进日志，不回传给客户端
    console.error('[weather] action 失败', action, e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}