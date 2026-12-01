// 动态时间线云函数（R12：系统事件流，非用户发布内容）
// 混排：成员加入、记账、删除账单、结算、照片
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

const expenses = db.collection('expenses')
const members = db.collection('trip_members')
const photos = db.collection('photos')
const settlements = db.collection('settlements')
const users = db.collection('uni-id-users')

function ok(data = null) {
  return { code: 0, msg: 'ok', data }
}
function fail(msg, code = 1) {
  return { code, msg }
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

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) return { code: 401, msg: '登录已过期，请重新打开小程序' }
  const openid = authInfo.openid

  try {
    if (action === 'list') {
      const trip_id = event.trip_id
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')

      const now = Date.now()
      const entries = []

      // 1) 记账事件
      const expRes = await expenses
        .where({ trip_id, deleted: true })
        .orderBy('created_at', 'desc')
        .limit(5)
        .get()
      for (const e of expRes.data || []) {
        const uMap = await getUserMap([e.record_by, e.payer])
        entries.push({
          type: 'expense_deleted',
          time: e.created_at,
          title: `删除了账单「${e.name}」`,
          amount_fen: e.amount_fen || 0,
          operator: (uMap[e.record_by] || {}).nickname || '旅伴',
          operator_avatar: (uMap[e.record_by] || {}).avatar || ''
        })
      }

      const expRes2 = await expenses
        .where({ trip_id, deleted: false })
        .orderBy('created_at', 'desc')
        .limit(30)
        .get()
      for (const e of expRes2.data || []) {
        const uMap = await getUserMap([e.record_by, e.payer, ...(e.split_openids || [])])
        const photoRes = await photos.where({ trip_id, bill_id: e._id }).limit(1).get()
        entries.push({
          type: 'expense',
          time: e.created_at,
          bill_time: e.bill_time,
          expense_id: e._id,
          name: e.name,
          category: e.category,
          amount_fen: e.amount_fen,
          payer_nickname: (uMap[e.payer] || {}).nickname || '旅伴',
          split_count: Number.isFinite(e.participant_count)
            ? e.participant_count
            : ((e.split_openids || []).length || 1),
          note: e.note,
          photo: (photoRes.data && photoRes.data[0]) ? photoRes.data[0].file_id : ''
        })
      }

      // 2) 照片事件（未关联账单的）
      const photoRes = await photos
        .where({ trip_id, bill_id: '' })
        .orderBy('created_at', 'desc')
        .limit(20)
        .get()
      for (const p of photoRes.data || []) {
        const uMap = await getUserMap([p.upload_by])
        entries.push({
          type: 'photo',
          time: p.created_at,
          shot_at: p.shot_at,
          photo_id: p._id,
          file_id: p.file_id,
          upload_by_nickname: (uMap[p.upload_by] || {}).nickname || '旅伴',
          upload_by_avatar: (uMap[p.upload_by] || {}).avatar || ''
        })
      }

      // 3) 结算事件
      const settRes = await settlements
        .where({ trip_id, void: false })
        .orderBy('created_at', 'desc')
        .limit(3)
        .get()
      for (const s of settRes.data || []) {
        const uMap = await getUserMap([s.created_by])
        entries.push({
          type: 'settle',
          time: s.created_at,
          title: '发起了 AA 结算',
          detail: s.items && s.items.length ? `${s.items.length} 笔转账` : '大家打平',
          operator: (uMap[s.created_by] || {}).nickname || '旅伴',
          operator_avatar: (uMap[s.created_by] || {}).avatar || ''
        })
      }

      // 4) 成员加入事件（最近 10 条）
      const mRes = await members
        .where({ trip_id })
        .orderBy('joined_at', 'desc')
        .limit(10)
        .get()
      for (const m of mRes.data || []) {
        const uMap = await getUserMap([m.openid])
        if (m.role === 'initiator') continue
        entries.push({
          type: 'member',
          time: m.joined_at,
          title: '加入了这次旅行',
          operator: (uMap[m.openid] || {}).nickname || '旅伴',
          operator_avatar: (uMap[m.openid] || {}).avatar || ''
        })
      }

      // 统一按时间倒序
      entries.sort((a, b) => b.time - a.time)
      return ok({ now, entries: entries.slice(0, 60) })
    }

    return fail('未知操作')
  } catch (e) {
    console.error('[timeline] action 失败', e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}
