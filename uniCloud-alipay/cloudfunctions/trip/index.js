// 旅行云函数：创建 / 列表 / 详情 / 加入 / 成员 / 结束 / 移除成员（R3 / R5 / R4）
'use strict'
// 兼容 uniCloud 服务端 doc().get() 返回数组/对象两种情况，统一返回 { data: doc|null }
async function getDocRaw(col, id) {
  try {
    const res = await col.doc(id).get()
    const d = res && res.data
    return { data: Array.isArray(d) ? (d[0] || null) : (d || null) }
  } catch (e) {
    return { data: null }
  }
}

const db = uniCloud.database()
const pigeon = require('./pigeon')

const trips = db.collection('trips')
const members = db.collection('trip_members')
const users = db.collection('uni-id-users') // 合并集合：用户统一存 uni-id-users（wx_openid）
const expenses = db.collection('expenses')
const shares = db.collection('expense_shares')
const items = db.collection('itinerary_items')
const photos = db.collection('photos')
const settlements = db.collection('settlements')
const pigeonEvents = db.collection('pigeon_events')
const pigeonStatsCol = db.collection('pigeon_stats')

const ATTENDANCE_WINDOW_MS = 48 * 3600 * 1000

function ok(data = null) {
  return { code: 0, msg: 'ok', data }
}
function fail(msg, code = 1) {
  return { code, msg }
}

async function isMember(tripId, openid) {
  const res = await members.where({ trip_id: tripId, openid }).get()
  return !!(res.data && res.data.length)
}

// 人均口径的分母：按份额分摊用总份数（每人份），其余模式每人 1 份 = 正整数份额行数
function perHeadWeight(e, arr) {
  if (e && e.split_mode === 'shares' && e.share_counts && typeof e.share_counts === 'object') {
    let sum = 0
    for (const openid in e.share_counts) {
      const value = Number(e.share_counts[openid])
      if (Number.isSafeInteger(value) && value > 0) sum += value
    }
    if (sum > 0) return sum
  }
  return Math.max(1, arr.filter((s) => Number(s.amount_fen) > 0).length)
}

function calculateStats(list, sharesByExp, memberList, myOpenid) {
  let totalFen = 0
  let perCapitaFen = 0
  let myPaidFen = 0
  let myShareFen = 0
  for (const e of list) {
    const amount = e.amount_fen || 0
    const arr = sharesByExp[e._id] || []
    totalFen += amount
    if (e.payer === myOpenid) myPaidFen += amount
    for (const share of arr) if (share.openid === myOpenid) myShareFen += share.amount_fen || 0
    perCapitaFen += amount / perHeadWeight(e, arr)
  }
  return {
    totalFen,
    perFen: Math.round(perCapitaFen),
    memberCount: memberList.length,
    myBalanceFen: myPaidFen - myShareFen,
    myPaidFen,
    mySpendFen: myShareFen
  }
}

// uni-id-common token 鉴权：返回 uid；失败返回 401
async function auth(event, context) {
  try {
    const uniID = require('uni-id-common')
    const uniIDIns = uniID.createInstance({ context })
    const tokenRes = await uniIDIns.checkToken(event.token)
    if (tokenRes && tokenRes.uid) return tokenRes.uid
    return ''
  } catch (e) {
    return ''
  }
}

// 短码：8 位随机码用于分享 scene（R3）
function genCode() {
  return Math.random().toString(36).substr(2, 8)
}

// 旅行是否已开始：按北京时间比较 YYYY-MM-DD，开始当天仍可咕咕
function todayDateStr() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}
function tripStarted(startDate) {
  const s = String(startDate || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  return todayDateStr() > s
}

// 成员在未删除账单中的净额（付款 - 分摊）。用于咕咕同意前的账目校验。
async function memberNetFen(tripId, targetOpenid) {
  const expRes = await expenses.where({ trip_id: tripId, deleted: false }).limit(1000).get()
  const expList = expRes.data || []
  let net = 0
  for (const e of expList) {
    if (e.payer === targetOpenid) net += Number(e.amount_fen) || 0
  }
  const expIds = expList.map((e) => e._id).filter(Boolean)
  if (expIds.length) {
    const shRes = await shares.where({
      expense_id: db.command.in(expIds),
      openid: targetOpenid
    }).limit(1000).get()
    for (const s of shRes.data || []) net -= Number(s.amount_fen) || 0
  }
  return net
}

// ============ 咕咕 / 守约事件与统计 ============

function dayStartTs(dateStr) {
  const s = String(dateStr || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return 0
  const ts = Date.parse(`${s}T00:00:00+08:00`)
  return Number.isFinite(ts) ? ts : 0
}

function tripStartAt(trip) {
  const ts = Number(trip && trip.start_at)
  return ts > 0 ? ts : dayStartTs(trip && trip.start_date)
}

function normalizeOpenidList(value) {
  if (!Array.isArray(value)) return null
  if (value.some((v) => typeof v !== 'string' || !v)) return null
  return [...new Set(value)]
}

async function addPigeonEvent(doc) {
  try {
    await pigeonEvents.add(doc)
    return true
  } catch (e) {
    // 幂等：同 ID 已存在视为成功
    const cur = await getDocRaw(pigeonEvents, doc._id).catch(() => ({ data: null }))
    if (cur.data) return false
    throw e
  }
}

// 加入事件：best-effort，不能影响主流程
async function recordJoined(tripId, tripName, openid) {
  if (!tripId || !openid) return
  try {
    await addPigeonEvent({
      _id: `joined_${tripId}_${openid}`,
      trip_id: tripId,
      openid,
      trip_name: String(tripName || '').slice(0, 60),
      type: 'joined',
      outcome: '',
      source: 'join',
      operator: openid,
      at: Date.now()
    })
  } catch (e) {
    console.error('[pigeon] joined 写入失败', e && e.message)
  }
}

async function recordOutcome(trip, openid, outcome, source, operator) {
  if (!trip || !trip._id || !openid) return
  const startAt = tripStartAt(trip) || Date.now()
  await addPigeonEvent({
    _id: `outcome_${trip._id}_${openid}`,
    trip_id: trip._id,
    openid,
    trip_name: String(trip.name || '').slice(0, 60),
    type: 'outcome',
    outcome,
    source,
    operator: operator || '',
    trip_start_at: startAt,
    at: Date.now()
  })
}

// 评估后发生移除/退出：追加一条覆盖事件，统计以 at 最新的一条为准
async function recordOutcomeOverride(trip, openid, outcome, source, operator) {
  if (!trip || !trip._id || !openid) return
  const startAt = tripStartAt(trip) || Date.now()
  const now = Date.now()
  await addPigeonEvent({
    _id: `outcome_${trip._id}_${openid}_r${now}_${Math.random().toString(36).slice(2, 6)}`,
    trip_id: trip._id,
    openid,
    trip_name: String(trip.name || '').slice(0, 60),
    type: 'outcome',
    outcome,
    source,
    operator: operator || '',
    trip_start_at: startAt,
    at: now
  })
}

async function saveStats(openid, stats) {
  const doc = { ...stats, updated_at: Date.now() }
  try {
    await pigeonStatsCol.doc(openid).set(doc)
  } catch (e) {
    try {
      await pigeonStatsCol.add({ _id: openid, ...doc })
    } catch (err) {
      // 缓存写入失败不影响读取
    }
  }
}

async function loadStatsFor(openid) {
  const [outRes, joinedRes, prevRes] = await Promise.all([
    pigeonEvents.where({ openid, type: 'outcome' }).limit(1000).get(),
    pigeonEvents.where({ openid, type: 'joined' }).count(),
    getDocRaw(pigeonStatsCol, openid)
  ])
  const stats = pigeon.recomputeStats(outRes.data || [], joinedRes.total || 0, prevRes.data)
  await saveStats(openid, stats)
  return stats
}

async function loadStatsBatch(openids) {
  const ids = [...new Set((openids || []).filter(Boolean))]
  const map = {}
  if (!ids.length) return map
  const outcomeRows = []
  const prevRows = []
  const joinedRows = []
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    const [outRes, prevRes, joinedRes] = await Promise.all([
      pigeonEvents.where({ openid: db.command.in(chunk), type: 'outcome' }).limit(1000).get(),
      pigeonStatsCol.where({ _id: db.command.in(chunk) }).limit(50).get(),
      pigeonEvents.where({ openid: db.command.in(chunk), type: 'joined' }).limit(1000).get()
    ])
    outcomeRows.push(...(outRes.data || []))
    prevRows.push(...(prevRes.data || []))
    joinedRows.push(...(joinedRes.data || []))
  }
  const byUser = {}
  for (const row of outcomeRows) (byUser[row.openid] = byUser[row.openid] || []).push(row)
  const joinedMap = {}
  for (const row of joinedRows) joinedMap[row.openid] = (joinedMap[row.openid] || 0) + 1
  const prevMap = {}
  for (const row of prevRows) prevMap[row._id] = row
  const statsWrites = []
  for (const id of ids) {
    const prev = prevMap[id]
    const stats = pigeon.recomputeStats(byUser[id] || [], joinedMap[id] || 0, prev)
    map[id] = stats
    // 只在称号模式发生变化时持久化，保证列表与个人主页的 hysteresis 一致
    const modeChanged = (prev && prev.titleMode !== stats.titleMode) || (!prev && stats.titleMode === 'negative')
    if (modeChanged) statsWrites.push(saveStats(id, stats))
  }
  if (statsWrites.length) await Promise.all(statsWrites)
  return map
}

// 无定时任务：读取时补评估已开始超过 48h 的行程，默认全员守约
// 抢占评估权：只有把 pigeon_evaluated_at 从 0 改为当前时间的请求才能写 outcome
async function claimTripEvaluation(trip, now) {
  const claim = await trips.where({ _id: trip._id, pigeon_evaluated_at: 0 }).update({
    pigeon_evaluated_at: now,
    updated_at: now
  })
  const updated = claim && typeof claim.updated === 'number' ? claim.updated : null
  if (updated === 0) return false
  if (updated === null) {
    // 个别返回体没有 updated 字段：回读确认
    const cur = (await getDocRaw(trips, trip._id)).data
    if (!cur || Number(cur.pigeon_evaluated_at) !== now) return false
  }
  trip.pigeon_evaluated_at = now
  return true
}

async function evaluateTripIfDue(trip) {
  // pigeon_evaluated_at 缺失 = 上线前的历史行程，不回溯
  if (!trip || !trip._id || trip.pigeon_evaluated_at === undefined || trip.pigeon_evaluated_at) return
  const startAt = tripStartAt(trip)
  if (!startAt) return
  if (Date.now() < startAt + ATTENDANCE_WINDOW_MS) return

  const joinedCount = await pigeonEvents.where({ trip_id: trip._id, type: 'joined' }).count()
  const mRes = await members.where({ trip_id: trip._id }).limit(1000).get()
  const memberList = mRes.data || []
  const now = Date.now()
  if (!(await claimTripEvaluation(trip, now))) return

  // 单人行程不计；成员数或历史加入数任一 ≥2 才评估
  if (memberList.length < 2 && (joinedCount.total || 0) < 2) {
    await trips.doc(trip._id).update({
      attendance_confirmed_at: now,
      attendance_confirmed_by: 'system',
      updated_at: now
    })
    trip.attendance_confirmed_at = now
    trip.attendance_confirmed_by = 'system'
    return
  }

  try {
    for (const m of memberList) {
      const joinedAt = Number(m.joined_at) || 0
      if (joinedAt && joinedAt > startAt) continue
      await recordOutcome(trip, m.openid, 'on_time', 'attendance_default', 'system')
    }
  } catch (e) {
    // 释放评估权，允许下次重试
    await trips.where({ _id: trip._id, pigeon_evaluated_at: now }).update({ pigeon_evaluated_at: 0 })
    trip.pigeon_evaluated_at = 0
    throw e
  }

  await trips.doc(trip._id).update({
    attendance_confirmed_at: now,
    attendance_confirmed_by: 'system',
    updated_at: now
  })
  trip.attendance_confirmed_at = now
  trip.attendance_confirmed_by = 'system'
}

async function evaluateDueTripsForMember(openid) {
  const mRes = await members.where({ openid }).limit(200).get()
  const tripIds = (mRes.data || []).map((m) => m.trip_id).filter(Boolean)
  if (!tripIds.length) return
  const tRes = await trips.where({ _id: db.command.in(tripIds) }).limit(200).get()
  for (const trip of (tRes.data || []).slice(0, 20)) {
    try {
      await evaluateTripIfDue(trip)
    } catch (e) {
      console.error('[pigeon] 评估失败', trip._id, e && e.message)
    }
  }
}

// 按 openid(=wx_openid) 批量取用户资料
async function getUserByOpenids(openids) {
  const unique = [...new Set(openids)]
  if (!unique.length) return {}
  const res = await users.where({ wx_openid: db.command.in(unique) }).get()
  const map = {}
  for (const u of res.data || []) map[u.wx_openid] = u
  return map
}

// 计算旅行统计：总支出 / 人均 / 我的净额 / 结算状态
// 口径与 settle/computeBalances 完全一致：人均按 R8（Σ每笔金额÷该笔分摊份数），份额取 expense_shares 精确值
async function tripStats(tripId, myOpenid) {
  const expRes = await expenses.where({ trip_id: tripId, deleted: false }).limit(1000).get()
  const list = expRes.data || []
  const expIds = list.map(e => e._id).filter(Boolean)
  if (!expIds.length) {
    const mRes0 = await members.where({ trip_id: tripId }).limit(1000).get()
    return { totalFen: 0, perFen: 0, memberCount: (mRes0.data || []).length, myBalanceFen: 0 }
  }

  const shrRes = await shares.where({ expense_id: db.command.in(expIds) }).limit(1000).get()
  const shareByExp = {}
  for (const s of shrRes.data || []) {
    ;(shareByExp[s.expense_id] = shareByExp[s.expense_id] || []).push(s)
  }

  let totalFen = 0
  let perCapitaFen = 0
  let myPaidFen = 0
  let myShareFen = 0
  let memberCount = 0

  const mRes = await members.where({ trip_id: tripId }).limit(1000).get()
  memberCount = (mRes.data || []).length

  for (const e of list) {
    const amt = e.amount_fen || 0
    totalFen += amt
    if (e.payer === myOpenid) myPaidFen += amt

    const arr = shareByExp[e._id] || []
    // 我的精确份额（尾差归付款人，直接取自 expense_shares）
    if (myOpenid) {
      for (const s of arr) {
        if (s.openid === myOpenid) myShareFen += s.amount_fen || 0
      }
    }
    // R8 人均：Σ(每笔金额 ÷ 该笔分摊份数)，按份额模式份数取 share_counts，0 分兜底不计入人数
    perCapitaFen += amt / perHeadWeight(e, arr)
  }

  return { totalFen, perFen: Math.round(perCapitaFen), memberCount, myBalanceFen: myPaidFen - myShareFen, mySpendFen: myShareFen, myPaidFen }
}

// 用 token 换取当前用户身份：{ uid, openid },失败返回 null
async function resolveAuth(event, context) {
  const uid = await auth(event, context)
  if (!uid) return null
  const uRes = await getDocRaw(users, uid).catch(() => ({ data: null }))
  const u = uRes.data
  if (!u || !u.wx_openid) return null
  return { uid, openid: u.wx_openid }
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) {
    return { code: 401, msg: '登录已过期，请重新打开小程序' }
  }
  const openid = authInfo.openid

  try {
    // ============ 创建 ============
    if (action === 'create') {
      const { name, destination = '', start_date = '', end_date = '', note = '', cover = '' } = event
      if (!name || !name.trim()) return fail('请填写旅行名称')
      const now = Date.now()
      let code = ''
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = genCode()
        const count = await trips.where({ code: candidate }).count()
        if (!count.total) {
          code = candidate
          break
        }
      }
      if (!code) return fail('邀请码生成失败，请重试')

      const startAt = dayStartTs(start_date)
      const tripRes = await trips.add({
        name: name.trim().slice(0, 30),
        destination: destination.trim().slice(0, 30),
        start_date,
        end_date,
        note: (note || '').slice(0, 100),
        cover,
        code,
        status: 'active', // active | ended
        cleared_at: 0, // 结算时间戳，0=未结清
        active_settlement_id: '',
        owner: openid,
        start_at: startAt,
        attendance_deadline: startAt ? startAt + ATTENDANCE_WINDOW_MS : 0,
        pigeon_evaluated_at: 0,
        created_at: now,
        updated_at: now
      })
      await members.add({
        trip_id: tripRes.id,
        openid,
        role: 'initiator',
        joined_at: now
      })
      await recordJoined(tripRes.id, name.trim(), openid)
      const data = await (await getDocRaw(trips, tripRes.id)).data
      return ok({ _id: tripRes.id, code, ...data })
    }

    // ============ 我的旅行列表 ============
    if (action === 'list') {
      const mRes = await members.where({ openid }).get()
      const tripIds = (mRes.data || []).map(m => m.trip_id)
      if (!tripIds.length) return ok([])

      const res = await trips
        .where({ _id: db.command.in(tripIds) })
        .orderBy('created_at', 'desc')
        .get()
      const list = res.data || []

      const allMembersRes = await members.where({ trip_id: db.command.in(tripIds) }).limit(1000).get()
      const membersByTrip = {}
      for (const m of allMembersRes.data || []) (membersByTrip[m.trip_id] = membersByTrip[m.trip_id] || []).push(m)
      const usrMap = await getUserByOpenids((allMembersRes.data || []).map(m => m.openid))
      const allExpensesRes = await expenses.where({ trip_id: db.command.in(tripIds), deleted: false }).limit(1000).get()
      const allExpenses = allExpensesRes.data || []
      const expenseIds = allExpenses.map(e => e._id).filter(Boolean)
      const allSharesRes = expenseIds.length ? await shares.where({ expense_id: db.command.in(expenseIds) }).limit(1000).get() : { data: [] }
      const sharesByExpense = {}
      for (const s of allSharesRes.data || []) (sharesByExpense[s.expense_id] = sharesByExpense[s.expense_id] || []).push(s)
      const result = []
      for (const t of list) {
        const mList = membersByTrip[t._id] || []
        const stats = calculateStats(allExpenses.filter(e => e.trip_id === t._id), sharesByExpense, mList, openid)
        const isSettled = !!t.cleared_at
        const myMembership = mList.find(m => m.openid === openid)
        result.push({
          ...t,
          ...stats,
          isSettled,
          my_role: myMembership ? myMembership.role : '',
          member_list: mList.map(m => ({
            openid: m.openid,
            role: m.role,
            nickname: (usrMap[m.openid] || {}).nickname || '旅伴',
            avatar: (usrMap[m.openid] || {}).avatar || ''
          }))
        })
      }
      return ok(result)
    }

    // ============ 详情 ============
    if (action === 'detail') {
      const tripId = event.trip_id
      const tRes = await getDocRaw(trips, tripId)
      const t = tRes.data
      if (!t) return fail('旅行不存在')

      const mRes = await members.where({ trip_id: tripId }).limit(1000).get()
      const mList = mRes.data || []
      const myMembership = mList.find(m => m.openid === openid)
      if (!myMembership) {
        const owner = mList.find(m => m.role === 'initiator')
        const ownerMap = await getUserByOpenids(owner ? [owner.openid] : [])
        return ok({
          _id: t._id, name: t.name, destination: t.destination, start_date: t.start_date,
          end_date: t.end_date, cover: t.cover, code: t.code, is_member: false,
          member_list: owner ? [{ openid: owner.openid, role: owner.role, nickname: (ownerMap[owner.openid] || {}).nickname || '旅伴', avatar: (ownerMap[owner.openid] || {}).avatar || '' }] : []
        })
      }

      // 只有成员可触发评估，避免非成员写入守约数据
      try {
        await evaluateTripIfDue(t)
      } catch (e) {
        console.error('[pigeon] 详情评估失败', e && e.message)
      }
      const usrMap = await getUserByOpenids(mList.map(m => m.openid))
      const stats = await tripStats(tripId, openid)

      const itemRes = await items.where({ trip_id: tripId }).orderBy('plan_time', 'asc').limit(1000).get()
      const photoAppend = await db.collection('photos').where({ trip_id: tripId }).count()

      return ok({
        ...t,
        ...stats,
        isSettled: !!t.cleared_at,
        is_member: !!myMembership,
        my_role: myMembership ? myMembership.role : '',
        member_list: mList.map(m => ({
          openid: m.openid,
          role: m.role,
          joined_at: m.joined_at,
          nickname: (usrMap[m.openid] || {}).nickname || '旅伴',
          avatar: (usrMap[m.openid] || {}).avatar || ''
        })),
        itinerary: itemRes.data || [],
        photo_count: photoAppend.total
      })
    }

    // ============ 加入（仅受邀制 R3） ============
    if (action === 'join') {
      const tripId = event.trip_id
      const tRes = await getDocRaw(trips, tripId)
      const t = tRes.data
      if (!t) return fail('旅行不存在或已删除')

      const mRes = await members.where({ trip_id: tripId, openid }).get()
      if (mRes.data && mRes.data.length) {
        // 已加入，幂等返回
        await recordJoined(tripId, t.name, openid)
        return ok({ _id: tripId, joined: true })
      }
      await members.add({
        trip_id: tripId,
        openid,
        role: 'member',
        joined_at: Date.now()
      })
      await recordJoined(tripId, t.name, openid)
      return ok({ _id: tripId, code: t.code, joined: true })
    }

    // ============ 按邀请码加入（R3） ============
    if (action === 'joinByCode') {
      const code = String(event.code || '').trim().toLowerCase()
      if (!code) return fail('请输入邀请码')
      if (!/^[a-z0-9]{1,8}$/.test(code)) return fail('邀请码格式不正确')

      const tripRes = await trips.where({ code }).limit(1).get()
      const trip = tripRes.data && tripRes.data[0]
      if (!trip) return fail('邀请码无效，请确认后重试')

      const memberRes = await members.where({ trip_id: trip._id, openid }).get()
      if (!memberRes.data || !memberRes.data.length) {
        await members.add({
          trip_id: trip._id,
          openid,
          role: 'member',
          joined_at: Date.now()
        })
      }
      await recordJoined(trip._id, trip.name, openid)
      return ok({ _id: trip._id, code: trip.code, joined: true })
    }

    // ============ 成员列表（含人均应收应付，R4/R5） ============
    // ============ 删除旅行（仅发起人，级联清理） ============
    if (action === 'delete') {
      const tripId = event.trip_id
      if (!tripId) return fail('缺少旅行 ID')

      const ownerRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).count()
      if (!ownerRes.total) return fail('仅发起人可删除旅行')

      const tRes = await getDocRaw(trips, tripId)
      const trip = tRes.data
      if (!trip) return fail('旅行不存在或已删除')

      // 先收集云存储文件，删库后再清理，避免产生孤儿文件
      const photoRes = await photos.where({ trip_id: tripId }).limit(1000).get()
      const fileList = (photoRes.data || []).map(p => p.file_id).filter(Boolean)
      if (trip.cover && /^cloud:\/\//i.test(trip.cover)) fileList.push(trip.cover)

      const expRes = await expenses.where({ trip_id: tripId }).limit(1000).get()
      const expIds = (expRes.data || []).map(e => e._id).filter(Boolean)
      if (expIds.length) {
        await shares.where({ expense_id: db.command.in(expIds) }).remove()
      }
      await expenses.where({ trip_id: tripId }).remove()
      await items.where({ trip_id: tripId }).remove()
      await photos.where({ trip_id: tripId }).remove()
      await settlements.where({ trip_id: tripId }).remove()
      await members.where({ trip_id: tripId }).remove()
      await trips.doc(tripId).remove()

      if (fileList.length) {
        try {
          await uniCloud.deleteFile({ fileList: fileList.slice(0, 50) })
        } catch (e) {
          // 文件清理失败不阻塞业务数据删除
        }
      }

      return ok(true)
    }

    if (action === 'members') {
      const tripId = event.trip_id
      if (!(await isMember(tripId, openid))) return fail('您不是该旅行成员')
      const mRes = await members.where({ trip_id: tripId }).limit(1000).get()
      const mList = mRes.data || []
      const usrMap = await getUserByOpenids(mList.map(m => m.openid))
      const tRes = await getDocRaw(trips, tripId)
      const t = tRes.data || {}
      try {
        await evaluateTripIfDue(t)
      } catch (e) {
        console.error('[pigeon] 成员页评估失败', e && e.message)
      }

      // 兼容历史数据：老旅行可能没有邀请码，访问成员页时补生成，保证邀请码可用
      let code = String(t.code || '').trim()
      if (!code) {
        for (let i = 0; i < 10; i++) {
          const candidate = genCode()
          const dup = await trips.where({ code: candidate }).count()
          if (!dup.total) {
            code = candidate
            break
          }
        }
        if (code) {
          await trips.doc(tripId).update({ code, updated_at: Date.now() })
        }
      }

      const viewerIsInitiator = mList.some(x => x.openid === openid && x.role === 'initiator')
      const statsMap = await loadStatsBatch(mList.map(m => m.openid))
      const emptyStats = pigeon.recomputeStats([], 0, null)

      return ok({
        list: mList.map(m => {
          const visible = openid === m.openid || viewerIsInitiator
          // 审批记录不返回给客户端，仅保留当前待处理申请时间
          const { quit_reviewed_at, quit_review_result, ...safe } = m
          const stats = statsMap[m.openid] || emptyStats
          const row = {
            ...safe,
            quit_requested_at: visible ? (Number(m.quit_requested_at) || 0) : 0,
            nickname: (usrMap[m.openid] || {}).nickname || '旅伴',
            avatar: (usrMap[m.openid] || {}).avatar || '',
            is_me: m.openid === openid,
            pigeon: pigeon.publicView(stats)
          }
          if (m.openid === openid) row.pigeonSelf = pigeon.selfView(stats)
          return row
        }),
        trip_name: t.name || '',
        trip_destination: t.destination || '',
        trip_start_date: t.start_date || '',
        trip_start_at: Number(t.start_at) || 0,
        attendance_deadline: Number(t.attendance_deadline) || 0,
        attendance_confirmed_at: Number(t.attendance_confirmed_at) || 0,
        pigeon_evaluated_at: Number(t.pigeon_evaluated_at) || 0,
        // 老行程没有该字段，前端据此隐藏到场确认入口
        pigeon_supported: t.pigeon_evaluated_at !== undefined,
        code,
        trip_is_settled: !!t.cleared_at
      })
    }

    // ============ 标记结束（仅发起人 R4） ============
    if (action === 'markEnd') {
      const tripId = event.trip_id
      const mRes = await members.where({ trip_id: tripId, openid: openid, role: 'initiator' }).get()
      if (!mRes.data || !mRes.data.length) return fail('仅发起人可标记结束')
      await trips.doc(tripId).update({ status: 'ended', updated_at: Date.now() })
      return ok(true)
    }

    // ============ 发起人确认到场名单 ============
    if (action === 'confirmAttendance') {
      const tripId = event.trip_id
      const initRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
      if (!initRes.data || !initRes.data.length) return fail('仅发起人可确认到场')
      const tRes = await getDocRaw(trips, tripId)
      const trip = tRes.data
      if (!trip) return fail('旅行不存在')
      if (trip.pigeon_evaluated_at === undefined) return fail('该行程不支持到场确认')
      if (trip.pigeon_evaluated_at) return ok({ evaluated: true, already: true })

      const startAt = tripStartAt(trip)
      if (!startAt) return fail('行程未设置开始日期')
      if (Date.now() < startAt) return fail('行程还未开始')

      const present = normalizeOpenidList(event.present_openids)
      if (!present) return fail('到场名单格式不正确')

      const mRes = await members.where({ trip_id: tripId }).limit(1000).get()
      const list = mRes.data || []
      const joinedCount = await pigeonEvents.where({ trip_id: tripId, type: 'joined' }).count()
      const now = Date.now()
      if (!(await claimTripEvaluation(trip, now))) {
        return ok({ evaluated: true, already: true })
      }
      if (list.length < 2 && (joinedCount.total || 0) < 2) {
        await trips.doc(tripId).update({
          attendance_confirmed_at: now,
          attendance_confirmed_by: openid,
          updated_at: now
        })
        return ok({ evaluated: true, present: 0 })
      }

      const presentSet = new Set(present)
      try {
        for (const m of list) {
          const joinedAt = Number(m.joined_at) || 0
          if (joinedAt && joinedAt > startAt) continue
          if (m.openid === openid) {
            await recordOutcome(trip, m.openid, 'on_time', 'attendance_initiator', openid)
          } else if (presentSet.has(m.openid)) {
            await recordOutcome(trip, m.openid, 'on_time', 'attendance', openid)
          } else {
            await recordOutcome(trip, m.openid, 'flake', 'no_show', openid)
          }
        }
      } catch (e) {
        await trips.where({ _id: tripId, pigeon_evaluated_at: now }).update({ pigeon_evaluated_at: 0 })
        throw e
      }
      await trips.doc(tripId).update({
        attendance_confirmed_at: now,
        attendance_confirmed_by: openid,
        updated_at: now
      })
      return ok({ evaluated: true, present: present.length })
    }

    // ============ 转让发起人（仅发起人，不计咕咕） ============
    if (action === 'transferInitiator') {
      const tripId = event.trip_id
      const target = event.target_openid
      if (!target) return fail('缺少目标成员')
      if (target === openid) return fail('不能转让给自己')
      const initRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
      const me = (initRes.data || [])[0]
      if (!me) return fail('仅发起人可转让')

      const tRes = await members.where({ trip_id: tripId, openid: target }).get()
      const targetMember = (tRes.data || [])[0]
      if (!targetMember) return fail('成员不存在')
      if (Number(targetMember.quit_requested_at) > 0) return fail('该成员正在申请咕咕，暂不能接任')

      const now = Date.now()
      await members.doc(targetMember._id).update({ role: 'initiator', updated_at: now })
      await members.doc(me._id).update({ role: 'member', updated_at: now })
      await trips.doc(tripId).update({ owner: target, updated_at: now })
      try {
        await addPigeonEvent({
          _id: `transfer_${tripId}_${now}_${target}`,
          trip_id: tripId,
          openid: target,
          type: 'transfer',
          outcome: '',
          source: 'transfer',
          operator: openid,
          at: now
        })
      } catch (e) {
        console.error('[pigeon] transfer 事件写入失败', e && e.message)
      }
      return ok({ owner: target })
    }

    // ============ 发起人退出（记咕咕 + 随机继任） ============
    if (action === 'leaveTrip') {
      const tripId = event.trip_id
      const initRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
      const me = (initRes.data || [])[0]
      if (!me) return fail('仅发起人可退出')

      const tRes = await getDocRaw(trips, tripId)
      const trip = tRes.data
      if (!trip) return fail('旅行不存在')

      if (!trip.cleared_at) {
        const net = await memberNetFen(tripId, openid)
        if (net !== 0) return fail('你还有未结清账目，请先完成结算后再退出')
      }

      const mRes = await members.where({ trip_id: tripId }).limit(1000).get()
      const eligible = (mRes.data || []).filter(
        (m) => m.openid !== openid && !(Number(m.quit_requested_at) > 0)
      )
      if (!eligible.length) return fail('至少保留一名成员后才能退出')

      const successor = eligible[Math.floor(Math.random() * eligible.length)]
      const now = Date.now()
      if (Number(trip.pigeon_evaluated_at)) {
        await recordOutcomeOverride(trip, openid, 'flake', 'initiator_left', openid)
      } else {
        await recordOutcome(trip, openid, 'flake', 'initiator_left', openid)
      }
      await members.doc(successor._id).update({ role: 'initiator', updated_at: now })
      await members.where({ trip_id: tripId, openid }).remove()
      await trips.doc(tripId).update({ owner: successor.openid, updated_at: now })
      try {
        await addPigeonEvent({
          _id: `transfer_${tripId}_${now}_${successor.openid}`,
          trip_id: tripId,
          openid: successor.openid,
          type: 'transfer',
          outcome: '',
          source: 'successor_random',
          operator: openid,
          at: now
        })
      } catch (e) {
        console.error('[pigeon] successor 事件写入失败', e && e.message)
      }
      return ok({ successor: successor.openid })
    }

    // ============ 申请咕咕（退出旅行，需发起人同意） ============
    if (action === 'requestQuit') {
      const tripId = event.trip_id
      const mRes = await members.where({ trip_id: tripId, openid }).get()
      const me = (mRes.data || [])[0]
      if (!me) return fail('您不是该旅行成员')
      if (me.role === 'initiator') return fail('发起人不能咕咕')
      if (Number(me.quit_requested_at) > 0) return fail('已提交咕咕申请，请等待发起人处理')

      const tRes = await getDocRaw(trips, tripId)
      const t = tRes.data
      if (!t) return fail('旅行不存在')
      if (tripStarted(t.start_date)) return fail('旅行已开始，不能咕咕')

      const now = Date.now()
      await members.doc(me._id).update({
        quit_requested_at: now,
        quit_reviewed_at: 0,
        quit_review_result: '',
        updated_at: now
      })
      return ok({ quit_requested_at: now })
    }

    // ============ 处理咕咕申请（仅发起人：同意/拒绝） ============
    if (action === 'quitReview') {
      const tripId = event.trip_id
      const target = event.target_openid
      const decision = event.decision
      if (!target) return fail('缺少目标成员')
      if (decision !== 'approve' && decision !== 'reject') return fail('操作不正确')

      const initRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
      if (!initRes.data || !initRes.data.length) return fail('仅发起人可处理咕咕申请')
      if (target === openid) return fail('发起人不能咕咕')

      const tRes = await members.where({ trip_id: tripId, openid: target }).get()
      const targetMember = (tRes.data || [])[0]
      if (!targetMember) return fail('成员不存在')
      if (!(Number(targetMember.quit_requested_at) > 0)) return fail('该成员没有待处理的咕咕申请', 409)

      const now = Date.now()
      if (decision === 'reject') {
        await members.doc(targetMember._id).update({
          quit_requested_at: 0,
          quit_reviewed_at: now,
          quit_review_result: 'rejected',
          updated_at: now
        })
        return ok({ approved: false })
      }

      // 同意：未结清账目前先阻止退出，避免离开后无法查看/处理欠款
      const tripDoc = (await getDocRaw(trips, tripId)).data || {}
      if (!tripDoc.cleared_at) {
        const net = await memberNetFen(tripId, target)
        if (net !== 0) return fail('该成员还有未结清账目，请先完成结算再同意咕咕')
      }

      // 历史账单的分摊/付款记录仍保留，结算口径不变。
      if (Number(tripDoc.pigeon_evaluated_at)) {
        await recordOutcomeOverride(tripDoc, target, 'flake', 'quit_approved', openid)
      } else {
        await recordOutcome(tripDoc, target, 'flake', 'quit_approved', openid)
      }
      const delRes = await members.where({ trip_id: tripId, openid: target }).remove()
      return ok({ approved: true, removed: delRes.deleted > 0 })
    }

    // ============ 移除成员（仅发起人 R4） ============
    if (action === 'removeMember') {
      const tripId = event.trip_id
      const removeOpenid = event.target_openid
      if (!removeOpenid) return fail('缺少目标成员')
      const mRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
      if (!mRes.data || !mRes.data.length) return fail('仅发起人可移除成员')
      if (removeOpenid === openid) return fail('发起人不能移除自己')

      // R4：账目未清不允许移除（存在未删除账单）
      const expRes = await expenses.where({ trip_id: tripId, deleted: false }).count()
      if (expRes.total > 0) return fail('账目未清，请先完成结算再移除成员')

      const tripDoc = (await getDocRaw(trips, tripId)).data
      if (tripDoc) {
        if (Number(tripDoc.pigeon_evaluated_at)) {
          await recordOutcomeOverride(tripDoc, removeOpenid, 'flake', 'removed', openid)
        } else {
          await recordOutcome(tripDoc, removeOpenid, 'flake', 'removed', openid)
        }
      }
      const delRes = await members.where({ trip_id: tripId, openid: removeOpenid }).remove()
      return ok(delRes.deleted > 0)
    }

    // ============ 修改旅行信息（仅发起人） ============
    if (action === 'update') {
      const tripId = event.trip_id
      const mRes = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
      if (!mRes.data || !mRes.data.length) return fail('仅发起人可编辑')
      const upd = {}
      if (event.name !== undefined) upd.name = String(event.name).slice(0, 30)
      if (event.destination !== undefined) upd.destination = String(event.destination).slice(0, 30)
      if (event.start_date !== undefined) {
        upd.start_date = event.start_date
        const startAt = dayStartTs(event.start_date)
        upd.start_at = startAt
        upd.attendance_deadline = startAt ? startAt + ATTENDANCE_WINDOW_MS : 0
      }
      if (event.end_date !== undefined) upd.end_date = event.end_date
      if (event.note !== undefined) upd.note = String(event.note).slice(0, 100)
      // 只有传了非空 cover 才更新，避免客户端取不到地址时把已有封面清空
      if (event.cover !== undefined && String(event.cover || '').trim()) upd.cover = event.cover
      upd.updated_at = Date.now()
      await trips.doc(tripId).update(upd)
      return ok(true)
    }

    // ============ 我的鸽子档案 ============
    if (action === 'pigeonProfile') {
      await evaluateDueTripsForMember(openid)
      const stats = await loadStatsFor(openid)
      const [joinedRes, outcomeRes] = await Promise.all([
        pigeonEvents.where({ openid, type: 'joined' }).orderBy('at', 'desc').limit(50).get(),
        pigeonEvents.where({ openid, type: 'outcome' }).limit(1000).get()
      ])
      const outcomeMap = {}
      const outcomeAt = {}
      for (const row of outcomeRes.data || []) {
        const prevAt = Number(outcomeAt[row.trip_id]) || 0
        if (Number(row.at) >= prevAt) {
          outcomeMap[row.trip_id] = row.outcome
          outcomeAt[row.trip_id] = Number(row.at) || 0
        }
      }
      return ok({
        pigeon: pigeon.publicView(stats),
        self: pigeon.selfView(stats),
        history: (joinedRes.data || []).map((row) => ({
          trip_id: row.trip_id,
          trip_name: row.trip_name || '',
          at: row.at,
          outcome: outcomeMap[row.trip_id] || ''
        }))
      })
    }

    return fail('未知操作')
  } catch (e) {
    console.error('[trip] action 失败', e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}
