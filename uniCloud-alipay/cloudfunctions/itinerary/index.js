// 行程计划云函数：添加 / 列表 / 删除（MVP 仅简单文本行，R5）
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

const items = db.collection('itinerary_items')
const members = db.collection('trip_members')
const trips = db.collection('trips')
const VALID_TYPES = new Set(['sight', 'hotel', 'transport', 'food', 'other'])

function ok(data = null) {
  return { code: 0, msg: 'ok', data }
}
function fail(msg, code = 1) {
  return { code, msg }
}

function stringField(value, maxLength, fallback = '') {
  if (value === undefined) return fallback
  if (typeof value !== 'string') return null
  return value.trim().slice(0, maxLength)
}

function timeField(value) {
  if (value === undefined) return undefined
  const time = Number(value)
  return Number.isFinite(time) && time > 0 ? time : null
}

function typeField(value) {
  if (value === undefined) return undefined
  return typeof value === 'string' && VALID_TYPES.has(value) ? value : null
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

async function memberOf(tripId, openid) {
  const res = await members.where({ trip_id: tripId, openid }).get()
  return !!(res.data && res.data.length)
}

async function assertTripNotSettled(tripId) {
  const res = await getDocRaw(trips, tripId)
  if (res.data && res.data.cleared_at) return fail('旅行已结清，请先取消结清', 409)
  return null
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) return { code: 401, msg: '登录已过期，请重新打开小程序' }
  const openid = authInfo.openid

  try {
    // ============ 添加 ============
    if (action === 'add') {
      const { trip_id, type = 'other', title, plan_time = Date.now(), location = '', note = '' } = event
      if (!trip_id || !title) return fail('请填写行程标题')
      if (typeField(type) === null) return fail('行程类型不正确')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')
      const settled = await assertTripNotSettled(trip_id)
      if (settled) return settled

      const res = await items.add({
        trip_id,
        type, // sight/hotel/transport/food/other
        title: String(title).slice(0, 50),
        plan_time: Number(plan_time),
        location: String(location).slice(0, 40),
        note: String(note).slice(0, 100),
        created_by: openid,
        created_at: Date.now()
      })
      return ok({ _id: res.id })
    }

    // ============ 列表（按时间排序，按天分组由前端处理） ============
    if (action === 'list') {
      const trip_id = event.trip_id
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')
      const res = await items.where({ trip_id }).orderBy('plan_time', 'asc').limit(200).get()
      return ok(res.data || [])
    }

    // ============ 更新（发起人或创建者） ============
    if (action === 'update') {
      const itemId = event.item_id
      const item = (await getDocRaw(items, itemId)).data
      if (!item) return fail('计划不存在')
      const settled = await assertTripNotSettled(item.trip_id)
      if (settled) return settled
      const mRes = await members.where({ trip_id: item.trip_id, openid, role: 'initiator' }).get()
      if (!(mRes.data && mRes.data.length) && item.created_by !== openid) {
        return fail('仅发起人或创建者可编辑')
      }
      const patch = {}
      const title = stringField(event.title, 50)
      const location = stringField(event.location, 40)
      const note = stringField(event.note, 100)
      const type = typeField(event.type)
      const planTime = timeField(event.plan_time)
      if (event.title !== undefined && (!title || !title.length)) return fail('请填写行程标题')
      if (event.location !== undefined && location === null) return fail('地点格式不正确')
      if (event.note !== undefined && note === null) return fail('备注格式不正确')
      if (event.type !== undefined && type === null) return fail('行程类型不正确')
      if (event.plan_time !== undefined && planTime === null) return fail('计划时间格式不正确')
      if (title !== undefined) patch.title = title
      if (location !== undefined) patch.location = location
      if (note !== undefined) patch.note = note
      if (type !== undefined) patch.type = type
      if (planTime !== undefined) patch.plan_time = planTime
      if (!Object.keys(patch).length) return fail('没有可更新的内容')
      patch.updated_at = Date.now()
      await items.doc(itemId).update(patch)
      return ok(true)
    }

    // ============ 删除（发起人或创建者） ============
    if (action === 'remove') {
      const item_id = event.item_id
      const iRes = await getDocRaw(items, item_id).catch(() => ({ data: null }))
      const item = iRes.data
      if (!item) return fail('计划不存在')
      const settled = await assertTripNotSettled(item.trip_id)
      if (settled) return settled
      const mRes = await members.where({ trip_id: item.trip_id, openid, role: 'initiator' }).get()
      if (!(mRes.data && mRes.data.length) && item.created_by !== openid) {
        return fail('仅发起人或创建者可删除')
      }
      await items.doc(item_id).remove()
      return ok(true)
    }

    return fail('未知操作')
  } catch (e) {
    console.error('[itinerary] action 失败', e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}
