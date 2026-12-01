// 账单云函数：记账（快/慢路径）/ 列表 / 详情 / 软删除 / 更新（R5 R6 R7 R10 R11）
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

const { allocateShares, participantCount } = require('./split')
const { isValidFen } = require('./money')

const db = uniCloud.database()

const expenses = db.collection('expenses')
const shares = db.collection('expense_shares')
const users = db.collection('uni-id-users')
const members = db.collection('trip_members')
const trips = db.collection('trips')
const settlements = db.collection('settlements')

const CATEGORY_KEYS = ['food', 'transport', 'hotel', 'ticket', 'shopping', 'other']
const SPLIT_MODES = ['average', 'custom', 'shares']

function ok(data = null) {
  return { code: 0, msg: 'ok', data }
}
function fail(msg, code = 1) {
  return { code, msg }
}

// 解析账单分页游标：支持对象或 JSON 字符串
function parseCursor(raw) {
  if (!raw) return null
  let c = raw
  if (typeof raw === 'string') {
    try {
      c = JSON.parse(raw)
    } catch (e) {
      return null
    }
  }
  if (!c || typeof c !== 'object') return null
  const billTime = Number(c.bill_time)
  const id = String(c.id || '')
  if (!Number.isFinite(billTime) || !id) return null
  return { bill_time: billTime, id }
}

// uni-id-common token 鉴权：uid -> wx_openid（不再信任 event.openid）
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

async function getUserMap(openids) {
  const unique = [...new Set(openids || [])]
  if (!unique.length) return {}
  const res = await users.where({ wx_openid: db.command.in(unique) }).get()
  const map = {}
  for (const u of res.data || []) map[u.wx_openid] = u
  return map
}

async function memberOf(tripId, openid) {
  const res = await members.where({ trip_id: tripId, openid }).get()
  return !!(res.data && res.data.length)
}

async function isInitiator(tripId, openid) {
  const res = await members.where({ trip_id: tripId, openid, role: 'initiator' }).get()
  return !!(res.data && res.data.length)
}

async function isTripSettled(tripId) {
  const res = await getDocRaw(trips, tripId)
  return !!(res.data && res.data.cleared_at)
}

async function assertTripNotSettled(tripId) {
  if (await isTripSettled(tripId)) return fail('旅行已结清，请先取消结清', 409)
  return null
}

function normalizeOpenids(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return null
  if (value.some((o) => typeof o !== 'string' || !o)) return null
  return [...new Set(value)]
}

function isValidExpenseId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value)
}

function normalizeText(value, max) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

// 记账后重置旅行结算状态（R9：新增账单 → 回退待结算）
async function resetSettlement(tripId) {
  await settlements.where({ trip_id: tripId, void: false }).update({ void: true, updated_at: Date.now() })
  await trips.doc(tripId).update({
    cleared_at: 0,
    active_settlement_id: '',
    updated_at: Date.now()
  })
}

// 幂等重试兜底：首次写入可能「账单成功、份额中途失败」，重试时校验并补齐 expense_shares
async function ensureExpenseShares(expenseId, tripId, expectedShares) {
  const res = await shares.where({ expense_id: expenseId }).limit(1000).get()
  const rows = res.data || []
  const same = rows.length === expectedShares.length && expectedShares.every((s) =>
    rows.some((r) => r.openid === s.openid && Number(r.amount_fen) === Number(s.amount_fen))
  )
  if (same) return
  await shares.where({ expense_id: expenseId }).remove()
  for (const s of expectedShares) {
    await shares.add({
      expense_id: expenseId,
      trip_id: tripId,
      openid: s.openid,
      amount_fen: s.amount_fen
    })
  }
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) return { code: 401, msg: '登录已过期，请重新打开小程序' }
  const openid = authInfo.openid

  try {
    // ============ 记账（幂等 R6） ============
    if (action === 'add') {
      const {
        expense_id, // 客户端 uuid
        trip_id,
        category = 'other',
        name,
        amount_fen,
        payer,
        split_mode = 'average', // average | custom | shares
        share_openids = [], // 参与分摊的成员
        shares_map = {}, // custom: { openid: fen }
        share_counts_map = {}, // shares: { openid: 份数 }
        bill_time = Date.now(),
        note = ''
      } = event

      if (typeof trip_id !== 'string' || !trip_id) return fail('缺少旅行信息')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')
      if (!isValidExpenseId(expense_id)) return fail('账单 ID 格式不正确')

      const settled = await assertTripNotSettled(trip_id)
      if (settled) return settled

      const billName = normalizeText(name, 40)
      if (!billName) return fail('请输入消费名称')
      if (!CATEGORY_KEYS.includes(category)) return fail('消费分类不正确')
      if (!SPLIT_MODES.includes(split_mode)) return fail('分摊方式不正确')

      const fen = Number(amount_fen)
      if (!isValidFen(fen)) return fail('金额必须是 0.01 到 1,000,000 元之间的两位小数')

      if (typeof payer !== 'string' || !payer) return fail('请选择付款人')
      const participants = normalizeOpenids(share_openids)
      if (!participants) return fail('分摊成员格式不正确')
      if (shares_map !== undefined && (shares_map === null || typeof shares_map !== 'object' || Array.isArray(shares_map))) {
        return fail('分摊金额格式不正确')
      }
      if (share_counts_map !== undefined && (share_counts_map === null || typeof share_counts_map !== 'object' || Array.isArray(share_counts_map))) {
        return fail('分摊份额格式不正确')
      }

      const mRes = await members.where({ trip_id }).limit(1000).get()
      const memberSet = new Set((mRes.data || []).map((m) => m.openid))
      if (!memberSet.has(payer)) return fail('付款人不是该旅行成员')
      for (const oid of participants) {
        if (!memberSet.has(oid)) return fail('分摊成员不是该旅行成员')
      }

      const billTime = Number(bill_time)
      if (!Number.isFinite(billTime) || billTime <= 0) return fail('消费时间不正确')

      const allocation = allocateShares({
        amountFen: fen,
        payer,
        splitMode: split_mode,
        shareOpenids: participants,
        sharesMap: shares_map || {},
        countsMap: share_counts_map || {}
      })
      if (!allocation.ok) return fail(allocation.error || '分摊金额不正确', 2)

      // 幂等：同一 expense_id 已存在则校验并返回成功
      const dup = await getDocRaw(expenses, expense_id).catch(() => ({ data: null }))
      if (dup.data && !dup.data.deleted) {
        if (dup.data.trip_id !== trip_id) return fail('账单 ID 已被占用')
        // 只允许同一笔账单的幂等重试，避免用相同 ID 覆盖成不同内容
        const sameBill =
          Number(dup.data.amount_fen) === fen &&
          dup.data.payer === payer &&
          (dup.data.split_mode || 'average') === split_mode
        if (!sameBill) return fail('账单 ID 已被占用')
        // 修复「账单写入成功、份额写入失败」后重试导致的份额缺失
        await ensureExpenseShares(expense_id, trip_id, allocation.shares)
        return ok({ _id: expense_id, duplicate: true })
      }
      if (dup.data && dup.data.deleted) {
        if (dup.data.trip_id !== trip_id || dup.data.record_by !== openid) {
          return fail('账单 ID 已被占用')
        }
        await expenses.doc(expense_id).remove()
        await shares.where({ expense_id }).remove()
      }

      const now = Date.now()
      const doc = {
        _id: expense_id,
        trip_id,
        category,
        name: billName,
        amount_fen: fen,
        payer,
        split_mode,
        split_openids: allocation.participantOpenids,
        share_counts: split_mode === 'shares' ? allocation.counts : null,
        participant_count: participantCount(allocation.shares),
        bill_time: billTime,
        note: normalizeText(note, 200),
        record_by: openid,
        deleted: false,
        created_at: now,
        updated_at: now
      }
      try {
        await expenses.add(doc)
      } catch (e) {
        const current = await getDocRaw(expenses, expense_id)
        if (current.data && !current.data.deleted && current.data.trip_id === trip_id) {
          return ok({ _id: expense_id, duplicate: true })
        }
        throw e
      }
      for (const s of allocation.shares) {
        await shares.add({
          expense_id,
          trip_id,
          openid: s.openid,
          amount_fen: s.amount_fen
        })
      }
      await resetSettlement(trip_id)
      return ok({ _id: expense_id })
    }

    // ============ 列表 ============
    if (action === 'list') {
      const trip_id = event.trip_id
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')

      const _ = db.command
      const pageSize = Math.min(100, Math.max(1, Number(event.page_size) || 30))
      const filter = ['all', 'mine', 'joined'].includes(event.filter) ? event.filter : 'all'
      const cursor = parseCursor(event.cursor)

      // 基础条件（筛选也放到服务端，避免只过滤「已加载」的部分）
      const conds = [{ trip_id, deleted: false }]
      if (filter === 'mine') conds.push({ payer: openid })
      if (filter === 'joined') conds.push(_.or([{ payer: openid }, { split_openids: openid }]))
      const baseWhere = conds.length === 1 ? conds[0] : _.and(conds)

      // 游标：按 (bill_time desc, _id desc) 翻页，避免新增账单导致重复/漏项
      const pageConds = conds.slice()
      if (cursor) {
        pageConds.push(_.or([
          { bill_time: _.lt(cursor.bill_time) },
          { bill_time: cursor.bill_time, _id: _.lt(cursor.id) }
        ]))
      }
      const pageWhere = pageConds.length === 1 ? pageConds[0] : _.and(pageConds)

      // 多取一条用于判断是否还有下一页
      const res = await expenses
        .where(pageWhere)
        .orderBy('bill_time', 'desc')
        .orderBy('_id', 'desc')
        .limit(pageSize + 1)
        .get()
      const rows = res.data || []
      const hasMore = rows.length > pageSize
      const list = hasMore ? rows.slice(0, pageSize) : rows

      const totalRes = await expenses.where(baseWhere).count().catch(() => ({ total: list.length }))
      const total = Number(totalRes && totalRes.total) || 0

      const openids = []
      for (const e of list) {
        openids.push(e.payer, ...(e.split_openids || []))
      }
      const userMap = await getUserMap(openids)

      // 关联照片缩略（每账单取第一张）
      const expIds = list.map(e => e._id)
      let photoMap = {}
      if (expIds.length) {
        const pRes = await db.collection('photos')
          .where({ trip_id, bill_id: db.command.in(expIds) })
          .limit(500)
          .get()
        for (const p of pRes.data || []) {
          if (!photoMap[p.bill_id]) photoMap[p.bill_id] = p.file_id
        }
      }

      // 我的分摊额
      let myShareMap = {}
      if (expIds.length) {
        const shRes = await shares.where({ expense_id: db.command.in(expIds), openid }).limit(1000).get()
        for (const s of shRes.data || []) {
          myShareMap[s.expense_id] = s.amount_fen
        }
      }

      const isInitiatorFlag = await isInitiator(trip_id, openid)
      const items = list.map(e => ({
        ...e,
        payer_nickname: (userMap[e.payer] || {}).nickname || '旅伴',
        payer_avatar: (userMap[e.payer] || {}).avatar || '',
        split_count: Number.isFinite(e.participant_count)
          ? e.participant_count
          : ((e.split_openids || []).length || 1),
        photo: photoMap[e._id] || '',
        my_share_fen: myShareMap[e._id] || 0,
        can_delete: e.record_by === openid || isInitiatorFlag
      }))

      const last = items[items.length - 1]
      return ok({
        list: items,
        total,
        has_more: hasMore,
        next_cursor: hasMore && last ? { bill_time: last.bill_time, id: last._id } : null
      })
    }

    // ============ 详情 ============
    if (action === 'detail') {
      const expense_id = event.expense_id
      const res = await getDocRaw(expenses, expense_id).catch(() => ({ data: null }))
      const e = res.data
      if (!e || e.deleted) return fail('账单不存在')
      if (!(await memberOf(e.trip_id, openid))) return fail('您不是该旅行成员')

      const shRes = await shares.where({ expense_id }).limit(1000).get()
      const userMap = await getUserMap(shRes.data.map(s => s.openid).concat(e.payer))
      const photos = await db.collection('photos').where({ trip_id: e.trip_id, bill_id: expense_id }).limit(50).get()

      const isInitiatorFlag = await isInitiator(e.trip_id, openid)
      const tripIsSettled = await isTripSettled(e.trip_id)
      return ok({
        ...e,
        shares: shRes.data.map(s => ({
          ...s,
          nickname: (userMap[s.openid] || {}).nickname || '旅伴',
          avatar: (userMap[s.openid] || {}).avatar || '',
          is_me: s.openid === openid
        })),
        photos: photos.data || [],
        payer_nickname: (userMap[e.payer] || {}).nickname || '旅伴',
        payer_is_me: e.payer === openid,
        participant_count: Number.isFinite(e.participant_count)
          ? e.participant_count
          : ((e.split_openids || []).length || 1),
        trip_is_settled: tripIsSettled,
        can_edit: !tripIsSettled && (e.record_by === openid || isInitiatorFlag),
        can_delete: !tripIsSettled && (e.record_by === openid || isInitiatorFlag)
      })
    }

    // ============ 软删除（R10） ============
    if (action === 'remove') {
      const expense_id = event.expense_id
      if (!isValidExpenseId(expense_id)) return fail('账单 ID 格式不正确')
      const res = await getDocRaw(expenses, expense_id).catch(() => ({ data: null }))
      const e = res.data
      if (!e || e.deleted) return fail('账单不存在')

      const settled = await assertTripNotSettled(e.trip_id)
      if (settled) return settled

      const isInitiatorFlag = await isInitiator(e.trip_id, openid)
      if (e.record_by !== openid && !isInitiatorFlag) return fail('仅发起人或记录者可删除')

      // 级联：软删账单
      await expenses.doc(expense_id).update({ deleted: true, updated_at: Date.now() })

      // 级联：解除照片关联（R11，照片保留、角标移除）
      await db.collection('photos').where({ trip_id: e.trip_id, bill_id: expense_id }).update({
        bill_id: ''
      })

      // 级联：结算回退待结算（R9）
      await resetSettlement(e.trip_id)
      return ok(true)
    }

    // ============ 编辑（完整更新，仅记录者或发起人，R10 编辑优化） ============
    if (action === 'update') {
      const expense_id = event.expense_id
      const res = await getDocRaw(expenses, expense_id).catch(() => ({ data: null }))
      const e = res.data
      if (!e || e.deleted) return fail('账单不存在')

      const settled = await assertTripNotSettled(e.trip_id)
      if (settled) return settled

      const isInitiatorFlag = await isInitiator(e.trip_id, openid)
      if (e.record_by !== openid && !isInitiatorFlag) return fail('仅发起人或记录者可编辑')

      const upd = { updated_at: Date.now() }

      if (event.name !== undefined) {
        const name = normalizeText(event.name, 40)
        if (!name) return fail('请填写完整的账单信息')
        upd.name = name
      }
      if (event.category !== undefined) {
        if (!CATEGORY_KEYS.includes(event.category)) return fail('消费分类不正确')
        upd.category = event.category
      }
      if (event.bill_time !== undefined) {
        const billTime = Number(event.bill_time)
        if (!Number.isFinite(billTime) || billTime <= 0) return fail('消费时间不正确')
        upd.bill_time = billTime
      }
      if (event.note !== undefined) upd.note = normalizeText(event.note, 200)

      const amount_fen = event.amount_fen !== undefined ? Number(event.amount_fen) : Number(e.amount_fen)
      if (!isValidFen(amount_fen)) return fail('金额必须是 0.01 到 1,000,000 元之间的两位小数')
      upd.amount_fen = amount_fen

      const payer = event.payer !== undefined ? event.payer : e.payer
      const split_mode = event.split_mode !== undefined ? event.split_mode : (e.split_mode || 'average')
      if (typeof payer !== 'string' || !payer) return fail('请选择付款人')
      if (!SPLIT_MODES.includes(split_mode)) return fail('分摊方式不正确')
      if (event.shares_map !== undefined && (event.shares_map === null || typeof event.shares_map !== 'object' || Array.isArray(event.shares_map))) {
        return fail('分摊金额格式不正确')
      }
      if (event.share_counts_map !== undefined && (event.share_counts_map === null || typeof event.share_counts_map !== 'object' || Array.isArray(event.share_counts_map))) {
        return fail('分摊份额格式不正确')
      }

      const mRes = await members.where({ trip_id: e.trip_id }).limit(1000).get()
      const memberSet = new Set((mRes.data || []).map((m) => m.openid))
      if (!memberSet.has(payer)) return fail('付款人不是该旅行成员')
      upd.payer = payer
      upd.split_mode = split_mode

      // 只在涉及分摊的字段变化时重算 shares（R7 口径与记账完全一致）
      const splitChanged =
        event.payer !== undefined ||
        event.split_mode !== undefined ||
        event.share_openids !== undefined ||
        event.shares_map !== undefined ||
        event.share_counts_map !== undefined ||
        event.amount_fen !== undefined

      if (splitChanged) {
        const share_openids = event.share_openids !== undefined
          ? normalizeOpenids(event.share_openids)
          : normalizeOpenids(e.split_openids || [])
        if (!share_openids) return fail('分摊成员格式不正确')
        for (const oid of share_openids) {
          if (!memberSet.has(oid)) return fail('分摊成员不是该旅行成员')
        }

        const countsMap = event.share_counts_map !== undefined
          ? event.share_counts_map
          : (split_mode === 'shares' ? (e.share_counts || {}) : {})

        const allocation = allocateShares({
          amountFen: amount_fen,
          payer,
          splitMode: split_mode,
          shareOpenids: share_openids,
          sharesMap: event.shares_map || {},
          countsMap: countsMap || {}
        })
        if (!allocation.ok) return fail(allocation.error || '分摊金额不正确', 2)

        upd.split_openids = allocation.participantOpenids
        upd.share_counts = split_mode === 'shares' ? allocation.counts : null
        upd.participant_count = participantCount(allocation.shares)
        await shares.where({ expense_id }).remove()
        for (const s of allocation.shares) {
          await shares.add({
            expense_id,
            trip_id: e.trip_id,
            openid: s.openid,
            amount_fen: s.amount_fen
          })
        }
      }

      await expenses.doc(expense_id).update(upd)
      await resetSettlement(e.trip_id)
      return ok(true)
    }

    // ============ 结算清单用：全部账单明细 ============
    if (action === 'all') {
      const trip_id = event.trip_id
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')
      const exp = await expenses.where({ trip_id, deleted: false }).limit(1000).get()
      const expList = exp.data || []
      const shr = await shares.where({ expense_id: db.command.in(expList.map(e => e._id)) }).limit(1000).get()
      return ok({ expenses: expList, shares: shr.data || [] })
    }

    return fail('未知操作')
  } catch (e) {
    console.error('[expense] action 失败', e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}
