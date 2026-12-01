// 结算云函数：预览、单笔/全部结清、撤销结清、结算历史与复制清单
'use strict'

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
const expenses = db.collection('expenses')
const shares = db.collection('expense_shares')
const users = db.collection('uni-id-users')
const members = db.collection('trip_members')
const trips = db.collection('trips')
const settlements = db.collection('settlements')

function ok(data = null) {
  return { code: 0, msg: 'ok', data }
}

function fail(msg, code = 1) {
  return { code, msg }
}

// 分摊数据异常（余额不平）需要明确报错，避免给出错误结算
class DataError extends Error {
  constructor(message) {
    super(message)
    this.name = 'DataError'
  }
}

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

function transferId(from, to, amountFen) {
  return `${from}|${to}|${amountFen}`
}

function stableHash(value) {
  let hash = 2166136261
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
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

function computeBalances(expList, shareList) {
  const balance = {}
  let totalFen = 0
  let perCapitaFen = 0
  const shareByExp = {}

  for (const s of shareList || []) {
    ;(shareByExp[s.expense_id] = shareByExp[s.expense_id] || []).push(s)
  }

  for (const e of expList || []) {
    const amount = Number(e.amount_fen) || 0
    totalFen += amount
    balance[e.payer] = (balance[e.payer] || 0) + amount
    const arr = shareByExp[e._id] || []
    perCapitaFen += amount / perHeadWeight(e, arr)
  }

  for (const s of shareList || []) {
    balance[s.openid] = (balance[s.openid] || 0) - (Number(s.amount_fen) || 0)
  }

  // 账面对平校验：账单金额与 expense_shares 必须完全抵消，否则说明份额数据缺失/损坏
  let balanceSum = 0
  for (const openid in balance) balanceSum += balance[openid]
  if (balanceSum !== 0) throw new DataError('分摊数据不一致，请联系发起人检查账单')

  return { balance, totalFen, perFen: Math.round(perCapitaFen) }
}

function minTransfers(balance) {
  const debtors = []
  const creditors = []
  for (const openid in balance) {
    const amount = Number(balance[openid]) || 0
    if (amount > 0) creditors.push({ openid, amount })
    else if (amount < 0) debtors.push({ openid, amount: -amount })
  }

  const orderOf = (a, b) => b.amount - a.amount || String(a.openid).localeCompare(String(b.openid))
  debtors.sort(orderOf)
  creditors.sort(orderOf)

  const transfers = []
  let i = 0
  let j = 0
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i]
    const creditor = creditors[j]
    const amount = Math.min(debtor.amount, creditor.amount)
    if (amount > 0) {
      transfers.push({
        id: transferId(debtor.openid, creditor.openid, amount),
        from: debtor.openid,
        to: creditor.openid,
        amount_fen: amount
      })
    }
    debtor.amount -= amount
    creditor.amount -= amount
    if (debtor.amount === 0) i++
    if (creditor.amount === 0) j++
  }
  return transfers
}

async function loadCurrent(tripId) {
  const expRes = await expenses.where({ trip_id: tripId, deleted: false }).limit(1000).get()
  const expList = expRes.data || []
  const expIds = expList.map((e) => e._id).filter(Boolean)
  const shareRes = expIds.length
    ? await shares.where({ expense_id: db.command.in(expIds) }).limit(1000).get()
    : { data: [] }
  const stats = computeBalances(expList, shareRes.data || [])
  return {
    expList,
    shareList: shareRes.data || [],
    ...stats,
    transfers: minTransfers(stats.balance)
  }
}

async function getTrip(tripId) {
  return (await getDocRaw(trips, tripId)).data || {}
}

async function getActiveSettlement(tripId, trip) {
  if (trip.active_settlement_id) {
    const direct = (await getDocRaw(settlements, trip.active_settlement_id)).data
    if (direct && !direct.void) return direct
  }
  const res = await settlements
    .where({ trip_id: tripId, void: false })
    .orderBy('created_at', 'desc')
    .limit(1)
    .get()
  return (res.data || [])[0] || null
}

function normalizeSettlementItems(items) {
  return (items || []).map((item) => ({
    id: item.id || transferId(item.from, item.to, Number(item.amount_fen) || 0),
    from: item.from,
    from_nickname: item.from_nickname || '旅伴',
    to: item.to,
    to_nickname: item.to_nickname || '旅伴',
    amount_fen: Number(item.amount_fen) || 0,
    cleared: !!item.cleared,
    cleared_at: Number(item.cleared_at) || 0,
    cleared_by: item.cleared_by || ''
  }))
}

function sameTransferSet(items, transfers) {
  const a = normalizeSettlementItems(items).map((x) => x.id).sort()
  const b = (transfers || []).map((x) => x.id).sort()
  return a.length === b.length && a.every((id, index) => id === b[index])
}

async function voidActive(tripId, now = Date.now()) {
  await settlements.where({ trip_id: tripId, void: false }).update({ void: true, updated_at: now })
  await trips.doc(tripId).update({
    active_settlement_id: '',
    cleared_at: 0,
    updated_at: now
  })
}

async function createSettlement(tripId, transfers, userMap, createdBy, allCleared = false, revision = 0) {
  const now = Date.now()
  let settlementId = `settle_${stableHash(`${tripId}|${revision}|${transfers.map((t) => t.id).sort().join(',')}`)}`
  const existing = (await getDocRaw(settlements, settlementId)).data
  if (existing && existing.void) settlementId += `_${now}`
  const items = transfers.map((t) => ({
    id: t.id,
    from: t.from,
    from_nickname: (userMap[t.from] || {}).nickname || '旅伴',
    to: t.to,
    to_nickname: (userMap[t.to] || {}).nickname || '旅伴',
    amount_fen: t.amount_fen,
    cleared: allCleared,
    cleared_at: allCleared ? now : 0,
    cleared_by: allCleared ? createdBy : ''
  }))
  const doc = {
    _id: settlementId,
    trip_id: tripId,
    version: 1,
    items,
    all_cleared: allCleared,
    void: false,
    created_by: createdBy,
    created_at: now,
    updated_at: now
  }
  let saved = (await getDocRaw(settlements, settlementId)).data
  if (!saved || saved.void) {
    try {
      await settlements.add(doc)
    } catch (e) {
      // 同一结算快照的并发请求复用已写入的结算单。
    }
    saved = (await getDocRaw(settlements, settlementId)).data
  }
  if (!saved) throw new Error('结算单创建失败')
  await trips.doc(tripId).update({
    active_settlement_id: saved._id,
    cleared_at: allCleared ? now : 0,
    updated_at: now
  })
  return saved
}

async function buildResult(tripId, openid) {
  const trip = await getTrip(tripId)
  const current = await loadCurrent(tripId)
  let settlement = await getActiveSettlement(tripId, trip)

  if (settlement && !sameTransferSet(settlement.items, current.transfers)) {
    await voidActive(tripId)
    settlement = null
    trip.cleared_at = 0
    trip.active_settlement_id = ''
  }

  const normalizedItems = settlement ? normalizeSettlementItems(settlement.items) : []
  const itemMap = new Map(normalizedItems.map((item) => [item.id, item]))
  const mRes = await members.where({ trip_id: tripId }).limit(1000).get()
  const memberList = mRes.data || []
  // 已咕咕退出的成员不在成员列表中，但历史账单仍可能让他们出现在转账里，需一并解析昵称/头像
  const transferOpenids = current.transfers.flatMap((t) => [t.from, t.to])
  const userMap = await getUserMap([...memberList.map((m) => m.openid), ...transferOpenids])
  const orderOpenids = [...new Set([...memberList.map((m) => m.openid), ...transferOpenids])]
  const mIndex = (oid) => {
    const index = orderOpenids.indexOf(oid)
    return index < 0 ? 0 : index
  }

  const transfers = current.transfers.map((t) => {
    const item = itemMap.get(t.id)
    return {
      ...t,
      from_index: mIndex(t.from),
      from_nickname: (userMap[t.from] || {}).nickname || '旅伴',
      from_avatar: (userMap[t.from] || {}).avatar || '',
      to_index: mIndex(t.to),
      to_nickname: (userMap[t.to] || {}).nickname || '旅伴',
      to_avatar: (userMap[t.to] || {}).avatar || '',
      cleared: !!(item && item.cleared),
      cleared_at: item ? item.cleared_at : 0
    }
  })

  const allCleared = transfers.length === 0 || transfers.every((t) => t.cleared)
  let mySpendFen = 0
  let myPaidFen = 0
  for (const s of current.shareList || []) {
    if (s.openid === openid) mySpendFen += Number(s.amount_fen) || 0
  }
  for (const e of current.expList || []) {
    if (e.payer === openid) myPaidFen += Number(e.amount_fen) || 0
  }
  return {
    total_fen: current.totalFen,
    per_fen: current.perFen,
    member_count: memberList.length,
    is_settled: !!trip.cleared_at && allCleared,
    my_balance_fen: current.balance[openid] || 0,
    my_spend_fen: mySpendFen,
    my_paid_fen: myPaidFen,
    my_openid: openid,
    count: current.expList.length,
    trip_name: trip.name || '',
    trip_destination: trip.destination || '',
    settlement_id: settlement ? settlement._id : '',
    settlement: settlement ? {
      _id: settlement._id,
      version: settlement.version || 1,
      all_cleared: allCleared,
      cleared_count: transfers.filter((t) => t.cleared).length,
      total_count: transfers.length,
      items: normalizedItems
    } : null,
    transfers
  }
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) return { code: 401, msg: '登录已过期，请重新打开小程序' }
  const openid = authInfo.openid

  try {
    if (action === 'compute') {
      const tripId = event.trip_id
      if (!(await memberOf(tripId, openid))) return fail('您不是该旅行成员')
      return ok(await buildResult(tripId, openid))
    }

    if (action === 'markTransferCleared') {
      const tripId = event.trip_id
      if (!(await memberOf(tripId, openid))) return fail('您不是该旅行成员')

      const result = await buildResult(tripId, openid)
      const target = result.transfers.find((t) => {
        if (event.item_id) return t.id === event.item_id
        return t.from === event.from && t.to === event.to && Number(t.amount_fen) === Number(event.amount_fen)
      })
      if (!target) return fail('结算关系已变化，请刷新后重试', 409)
      if (target.cleared) return ok(result)

      let settlement = result.settlement
      if (!settlement) {
        const userMap = await getUserMap(result.transfers.flatMap((t) => [t.from, t.to]))
        settlement = await createSettlement(tripId, result.transfers, userMap, openid, false, (await getTrip(tripId)).updated_at || 0)
      }

      const items = normalizeSettlementItems(settlement.items)
      const item = items.find((x) => x.id === target.id)
      if (!item) return fail('结算关系已变化，请刷新后重试', 409)
      if (!item.cleared) {
        item.cleared = true
        item.cleared_at = Date.now()
        item.cleared_by = openid
      }
      const allCleared = items.every((x) => x.cleared)
      await settlements.doc(settlement._id).update({
        items,
        all_cleared: allCleared,
        version: (settlement.version || 1) + 1,
        updated_at: Date.now()
      })
      await trips.doc(tripId).update({
        active_settlement_id: settlement._id,
        cleared_at: allCleared ? Date.now() : 0,
        updated_at: Date.now()
      })
      return ok(await buildResult(tripId, openid))
    }

    if (action === 'markAllCleared') {
      const tripId = event.trip_id
      if (!(await memberOf(tripId, openid))) return fail('您不是该旅行成员')

      const result = await buildResult(tripId, openid)
      let settlement = result.settlement
      if (!settlement) {
        const userMap = await getUserMap(result.transfers.flatMap((t) => [t.from, t.to]))
        settlement = await createSettlement(tripId, result.transfers, userMap, openid, true, (await getTrip(tripId)).updated_at || 0)
      } else {
        const now = Date.now()
        const items = normalizeSettlementItems(settlement.items).map((item) => ({
          ...item,
          cleared: true,
          cleared_at: item.cleared_at || now,
          cleared_by: item.cleared_by || openid
        }))
        await settlements.doc(settlement._id).update({
          items,
          all_cleared: true,
          version: (settlement.version || 1) + 1,
          updated_at: now
        })
        await trips.doc(tripId).update({
          active_settlement_id: settlement._id,
          cleared_at: now,
          updated_at: now
        })
      }
      return ok(await buildResult(tripId, openid))
    }

    if (action === 'reopen') {
      const tripId = event.trip_id
      if (!(await memberOf(tripId, openid))) return fail('您不是该旅行成员')
      await voidActive(tripId)
      return ok({ is_settled: false })
    }

    if (action === 'history') {
      const tripId = event.trip_id
      if (!(await memberOf(tripId, openid))) return fail('您不是该旅行成员')
      const res = await settlements.where({ trip_id: tripId }).orderBy('created_at', 'desc').limit(20).get()
      const trip = await getTrip(tripId)
      return ok({ trip, settlements: res.data || [] })
    }

    if (action === 'copyText') {
      const tripId = event.trip_id
      if (!(await memberOf(tripId, openid))) return fail('您不是该旅行成员')
      const result = await buildResult(tripId, openid)
      const pending = result.transfers.filter((t) => !t.cleared)
      const trip = await getTrip(tripId)
      const userMap = await getUserMap(result.transfers.flatMap((t) => [t.from, t.to]))
      let text = `【${trip.name || '旅行'}】AA 结算清单\n`
      text += `总支出 ¥${(result.total_fen / 100).toFixed(2)}\n`
      if (!pending.length) {
        text += '大家已经打平，无需转账 🎉\n'
      } else {
        for (const t of pending) {
          text += `${(userMap[t.from] || {}).nickname || '某人'} → ${(userMap[t.to] || {}).nickname || '某人'} ¥${(t.amount_fen / 100).toFixed(2)}\n`
        }
      }
      return ok({ text })
    }

    return fail('未知操作')
  } catch (e) {
    if (e && e.name === 'DataError') return fail(e.message, 500)
    console.error('[settle] action 失败', e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}
