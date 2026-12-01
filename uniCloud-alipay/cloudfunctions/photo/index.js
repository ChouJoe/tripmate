// 照片云函数（记账照片凭证）：上传记录 / 列表 / 详情 / 删除 / 关联账单（R5 R11 R15）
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

const photos = db.collection('photos')
const members = db.collection('trip_members')
const users = db.collection('uni-id-users')
const trips = db.collection('trips')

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

async function memberOf(tripId, openid) {
  const res = await members.where({ trip_id: tripId, openid }).get()
  return !!(res.data && res.data.length)
}

async function assertTripNotSettled(tripId) {
  const res = await getDocRaw(trips, tripId)
  if (res.data && res.data.cleared_at) return fail('旅行已结清，请先取消结清', 409)
  return null
}

function validFileId(value) {
  return typeof value === 'string' && value.trim() && !/^(javascript|data|file|ftp):/i.test(value.trim())
}

function validDocumentId(value) {
  return typeof value === 'string' && value.trim() && !/[:/]/.test(value.trim())
}

async function getUserMap(openids) {
  const unique = [...new Set(openids || [])]
  if (!unique.length) return {}
  const res = await users.where({ wx_openid: db.command.in(unique) }).get()
  const map = {}
  for (const u of res.data || []) map[u.wx_openid] = u
  return map
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const authInfo = await resolveAuth(event, context)
  if (!authInfo) return { code: 401, msg: '登录已过期，请重新打开小程序' }
  const openid = authInfo.openid

  try {
    // ============ 新建照片记录（先由客户端上传到云存储得到 fileID） ============
    if (action === 'add') {
      const { trip_id, file_id, bill_id = '', shot_at = Date.now(), width = 0, height = 0 } = event
      if (!trip_id || !validFileId(file_id)) return fail('文件地址无效')
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')
      const settled = await assertTripNotSettled(trip_id)
      if (settled) return settled

      // 幂等：同一文件重复上报（网络重试/记账重试）不产生重复记录，只补关联
      const exist = await photos.where({ trip_id, file_id }).limit(1).get()
      const dup = (exist.data || [])[0]
      if (dup) {
        if (bill_id && dup.bill_id !== bill_id) {
          await photos.doc(dup._id).update({ bill_id })
        }
        return ok({ _id: dup._id, duplicate: true })
      }

      // R11：一张照片最多关联一笔账单（保留已有的，若传了 bill_id 覆盖）
      const res = await photos.add({
        trip_id,
        file_id,
        bill_id: bill_id || '',
        upload_by: openid,
        shot_at: Number(shot_at),
        width: Number(width) || 0,
        height: Number(height) || 0,
        created_at: Date.now()
      })
      return ok({ _id: res.id })
    }

    // ============ 列表（分页） ============
    if (action === 'list') {
      const trip_id = event.trip_id
      if (!(await memberOf(trip_id, openid))) return fail('您不是该旅行成员')
      const page = Math.max(1, Number(event.page) || 1)
      const pageSize = Math.min(20, Math.max(1, Number(event.page_size) || 20))
      const skip = (page - 1) * pageSize

      const res = await photos
        .where({ trip_id })
        .orderBy('shot_at', 'desc')
        .skip(skip)
        .limit(pageSize)
        .get()
      const countRes = await photos.where({ trip_id }).count()
      const list = res.data || []

      const userMap = await getUserMap(list.map(p => p.upload_by))
      // 关联账单金额
      const billIds = list.map(p => p.bill_id).filter(Boolean)
      let billMap = {}
      if (billIds.length) {
        const bRes = await db.collection('expenses').where({ _id: db.command.in(billIds) }).get()
        for (const b of bRes.data || []) billMap[b._id] = b
      }

      return ok({
        total: countRes.total,
        has_more: skip + list.length < countRes.total,
        list: list.map(p => ({
          ...p,
          upload_by_nickname: (userMap[p.upload_by] || {}).nickname || '旅伴',
          upload_by_avatar: (userMap[p.upload_by] || {}).avatar || '',
          bill: billMap[p.bill_id] || null // {name, amount_fen, category}
        }))
      })
    }

    // ============ 详情 ============
    if (action === 'detail') {
      const photo_id = event.photo_id
      const res = await getDocRaw(photos, photo_id).catch(() => ({ data: null }))
      const p = res.data
      if (!p) return fail('照片不存在')
      if (!(await memberOf(p.trip_id, openid))) return fail('您不是该旅行成员')
      const tripIsSettled = !!((await getDocRaw(trips, p.trip_id)).data || {}).cleared_at
      const initiatorRes = await members.where({ trip_id: p.trip_id, openid, role: 'initiator' }).get()
      const isInitiator = !!(initiatorRes.data && initiatorRes.data.length)

      const userRes = await users.where({ wx_openid: p.upload_by }).get()
      const up = (userRes.data || [])[0] || {}
      let bill = null
      let billry = {}
      if (p.bill_id) {
        const bRes = await getDocRaw(db.collection('expenses'), p.bill_id).catch(() => ({ data: null }))
        if (bRes.data && !bRes.data.deleted) {
          const sharesRes = await db.collection('expense_shares').where({ expense_id: p.bill_id }).get()
          billry = { count: (sharesRes.data || []).length }
          bill = { ...bRes.data, share_count: billry.count }
        }
      }
      return ok({
        ...p,
        upload_by_nickname: up.nickname || '旅伴',
        upload_by_avatar: up.avatar || '',
        bill,
        can_unlink: !tripIsSettled && !!p.bill_id,
        trip_is_settled: tripIsSettled,
        can_delete: !tripIsSettled && (p.upload_by === openid || isInitiator)
      })
    }

    // ============ 删除（同时清理云存储文件） ============
    if (action === 'remove') {
      const photo_id = event.photo_id
      const res = await getDocRaw(photos, photo_id).catch(() => ({ data: null }))
      const p = res.data
      if (!p) return fail('照片不存在')
      const settled = await assertTripNotSettled(p.trip_id)
      if (settled) return settled
      const isUploader = p.upload_by === openid
      const mRes = await members.where({ trip_id: p.trip_id, openid, role: 'initiator' }).get()
      const isInitiator = !!(mRes.data && mRes.data.length)
      if (!isUploader && !isInitiator) return fail('仅上传者或发起人可删除')
      await photos.doc(photo_id).remove()
      if (validFileId(p.file_id)) {
        try {
          await uniCloud.deleteFile({ fileList: [p.file_id] })
        } catch (e) {
          // 数据删除成功优先，云文件清理失败不阻塞用户操作
        }
      }
      return ok({ file_id: p.file_id })
    }

    // ============ 关联账单（一对一，R11） ============
    if (action === 'link') {
      const { photo_id, bill_id } = event
      if (!photo_id || !bill_id) return fail('参数缺失')
      if (!validDocumentId(photo_id) || !validDocumentId(bill_id)) return fail('参数无效')
      const pRes = await getDocRaw(photos, photo_id).catch(() => ({ data: null }))
      const p = pRes.data
      if (!p) return fail('照片不存在')
      if (!(await memberOf(p.trip_id, openid))) return fail('您不是该旅行成员')
      const settled = await assertTripNotSettled(p.trip_id)
      if (settled) return settled
      const bRes = await getDocRaw(db.collection('expenses'), bill_id).catch(() => ({ data: null }))
      if (!bRes.data || bRes.data.deleted || bRes.data.trip_id !== p.trip_id) {
        return fail('账单不存在或不属于该旅行')
      }
      // 若该账单已关联其它照片，仅允许覆盖（MVP：直接覆盖）
      await photos.doc(photo_id).update({ bill_id, updated_at: Date.now() })
      return ok(true)
    }

    // ============ 解除关联 ============
    if (action === 'unlink') {
      const photo_id = event.photo_id
      const pRes = await getDocRaw(photos, photo_id).catch(() => ({ data: null }))
      const p = pRes.data
      if (!p) return fail('照片不存在')
      if (!(await memberOf(p.trip_id, openid))) return fail('您不是该旅行成员')
      const settled = await assertTripNotSettled(p.trip_id)
      if (settled) return settled
      await photos.doc(photo_id).update({ bill_id: '', updated_at: Date.now() })
      return ok(true)
    }

    return fail('未知操作')
  } catch (e) {
    console.error('[photo] action 失败', e && e.message)
    return fail('服务暂时不可用，请稍后重试')
  }
}
