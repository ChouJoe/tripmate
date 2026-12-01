// dev 专用 mock 云函数：一键生成多人记账验证数据（仅联调用，上线前请删除本函数）
// seed: 创建旅行 + N 个假用户成员 + 多笔账单，并为每个假用户签发 token（可用来模拟不同成员调接口）
// cleanup: 删除指定旅行及其关联数据
'use strict'

// 兼容 uniCloud 服务端 doc().get() 返回数组/对象两种情况
async function getDocRaw(col, id) {
  try {
    const res = await col.doc(id).get()
    const d = res && res.data
    return { data: Array.isArray(d) ? (d[0] || null) : (d || null) }
  } catch (e) {
    return { data: null }
  }
}

exports.main = async (event, context) => {
  const action = event.action || ''
  const db = uniCloud.database()

  try {
    // ============ 生成测试数据 ============
    if (action === 'seed') {
      // 1) 当前调用者（必须已登录，作为发起人）
      const uniID = require('uni-id-common')
      const uniIDIns = uniID.createInstance({ context })
      const tokenRes = await uniIDIns.checkToken(event.token)
      if (!tokenRes || !tokenRes.uid) {
        return { code: 1, msg: '请先登录（mock 需要在已登录状态下调用）' }
      }
      const callerUid = tokenRes.uid
      const callerDoc = await getDocRaw(db.collection('uni-id-users'), callerUid)
      if (!callerDoc.data || !callerDoc.data.wx_openid) {
        return { code: 1, msg: '当前用户缺少 wx_openid' }
      }
      const callerOpenid = callerDoc.data.wx_openid

      const users = db.collection('uni-id-users')
      const members = db.collection('trip_members')
      const expenses = db.collection('expenses')
      const shares = db.collection('expense_shares')

      // 2) 假用户列表（可按 event.count 调整数量）
      const count = Math.min(8, Math.max(1, Number(event.count) || 4))
      const fakeNames = ['小明', '小红', '小刚', '小李', '小美', '阿杰', '阿芳', '小胖']
      const fakeUsers = [] // { openid, uid, nickname }
      for (let i = 0; i < count; i++) {
        const nickname = fakeNames[i] || ('伴友' + (i + 1))
        const openid = 'mock_' + nickname + '_' + Math.random().toString(36).slice(2, 8)
        const getRes = await users.where({ wx_openid: openid }).limit(1).get()
        let uid
        if (getRes.data && getRes.data.length) {
          uid = getRes.data[0]._id
        } else {
          const addRes = await users.add({
            wx_openid: openid,
            nickname,
            avatar: '',
            register_date: Date.now(),
            last_login_date: Date.now()
          })
          uid = addRes.id
        }
        fakeUsers.push({ openid, uid, nickname })
      }

      // 3) 创建旅行（调用者为发起人）
      const now = Date.now()
      const tripName = event.name || 'Mock 多人记账旅行'
      const tripRes = await db.collection('trips').add({
        name: tripName,
        code: 'M' + Math.random().toString(36).slice(2, 9),
        destination: '测试目的地',
        start_date: '',
        end_date: '',
        cover: '',
        note: '',
        status: 'active',
        cleared_at: 0,
        owner: callerOpenid,
        created_at: now,
        updated_at: now
      })
      const tripId = tripRes.id

      await members.add({ trip_id: tripId, openid: callerOpenid, role: 'initiator', joined_at: now })
      for (const f of fakeUsers) {
        await members.add({ trip_id: tripId, openid: f.openid, role: 'member', joined_at: now })
      }
      const allOpenids = [callerOpenid, ...fakeUsers.map(f => f.openid)]

      // 4) 生成多笔账单：不同付款人 / 不同分摊方式
      const billTemplates = [
        { name: '第一天晚餐', category: 'food', amount_fen: 26800, payerIdx: 0, mode: 'average', participants: 'all' },
        { name: '城际高铁', category: 'transport', amount_fen: 18400, payerIdx: 1, mode: 'average', participants: 'all' },
        { name: '民宿两晚', category: 'hotel', amount_fen: 43200, payerIdx: 2, mode: 'average', participants: 'all' },
        { name: '景区门票', category: 'ticket', amount_fen: 6000, payerIdx: 1, mode: 'average', participants: 'half' },
        { name: '打车去机场', category: 'transport', amount_fen: 3600, payerIdx: 3, mode: 'custom', participants: 'custom' }
      ]

      const billIds = []
      for (let b = 0; b < billTemplates.length; b++) {
        const tpl = billTemplates[b]
        let payer = callerOpenid
        if (tpl.payerIdx > 0 && fakeUsers[tpl.payerIdx - 1]) payer = fakeUsers[tpl.payerIdx - 1].openid
        let participants = allOpenids
        if (tpl.participants === 'half') participants = allOpenids.slice(0, Math.max(2, Math.ceil(allOpenids.length / 2)))
        if (tpl.participants === 'custom') participants = allOpenids

        let shareList = []
        const n = participants.length
        if (tpl.mode === 'average') {
          const base = Math.floor(tpl.amount_fen / n)
          const remainder = tpl.amount_fen - base * n
          shareList = participants.map(oid => ({
            openid: oid,
            amount_fen: base + (oid === payer ? remainder : 0)
          }))
        } else {
          // custom：把总额分摊给前 n-1 人整数，最后一人补齐；仅计算展示用
          const base = Math.floor(tpl.amount_fen / n)
          let used = 0
          shareList = participants.map((oid, idx) => {
            const isLast = idx === participants.length - 1
            const amt = isLast ? tpl.amount_fen - used : base
            used += amt
            return { openid: oid, amount_fen: amt }
          })
        }

        const expenseId = 'mock_bill_' + b + '_' + Math.random().toString(36).slice(2, 8)
        await expenses.add({
          _id: expenseId,
          trip_id: tripId,
          category: tpl.category,
          name: tpl.name,
          amount_fen: tpl.amount_fen,
          payer,
          split_mode: tpl.mode,
          split_openids: participants,
          bill_time: now - (billTemplates.length - b) * 3600000,
          note: '',
          record_by: payer,
          deleted: false,
          created_at: now
        })
        for (const s of shareList) {
          await shares.add({ expense_id: expenseId, trip_id: tripId, openid: s.openid, amount_fen: s.amount_fen })
        }
        billIds.push(expenseId)
      }

      // 5) 为每个假用户签发 token（用于在 HBuilder 面板里模拟该成员调接口）
      const tokens = {}
      for (const f of fakeUsers) {
        const t = await uniIDIns.createToken({ uid: f.uid, type: 'user' })
        tokens[f.openid] = t.token || t
      }

      return {
        code: 0,
        msg: 'ok',
        data: {
          trip_id: tripId,
          trip_name: tripName,
          caller_openid: callerOpenid,
          member_count: allOpenids.length,
          bill_count: billIds.length,
          fake_users: fakeUsers.map(f => ({ nickname: f.nickname, openid: f.openid, token: tokens[f.openid] }))
        }
      }
    }

    // ============ 清理测试数据 ============
    if (action === 'cleanup') {
      // 注意：cleanup 走的是服务端权限，需要二次确认参数
      if (!event.confirm) {
        return { code: 1, msg: '请传 confirm: true 确认删除' }
      }
      const tripId = event.trip_id
      if (!tripId) return { code: 1, msg: '缺少 trip_id' }

      await db.collection('trip_members').where({ trip_id: tripId }).remove()
      const expList = await db.collection('expenses').where({ trip_id: tripId }).get()
      const expIds = (expList.data || []).map(e => e._id)
      if (expIds.length) {
        await db.collection('expense_shares').where({ expense_id: db.command.in(expIds) }).remove()
      }
      await db.collection('expenses').where({ trip_id: tripId }).remove()
      await db.collection('itinerary_items').where({ trip_id: tripId }).remove()
      await db.collection('photos').where({ trip_id: tripId }).remove()
      await db.collection('settlements').where({ trip_id: tripId }).remove()
      await db.collection('trips').doc(tripId).remove()
      return { code: 0, msg: 'ok', data: { deleted_trip: tripId } }
    }

    return { code: 1, msg: '未知操作（seed / cleanup）' }
  } catch (e) {
    return { code: 1, msg: '服务错误：' + e.message }
  }
}