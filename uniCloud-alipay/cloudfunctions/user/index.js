// 用户云函数：微信登录（uni-id-common）/ 更新资料（R2/R13）
// 与 badminton-archives 对齐：code → jscode2session → uni-id-users(wx_openid) → createToken 返回 { token, uid }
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


// 从 uni-config-center 读取 uni-id 配置（appid/appsecret/tokenSecret 等）
const createConfig = require('uni-config-center')
const uniIdConfig = createConfig({ pluginId: 'uni-id' })

exports.main = async (event, context) => {
  const action = event.action || ''

  // 注意：本函数不信任 event.openid，一律通过 code 向微信换 openid
  try {
    if (action === 'login') {
      const { code } = event
      if (!code) {
        return { code: 1, msg: '缺少 code 参数' }
      }

      // 与 badminton 一致：用 httpclient 调微信 jscode2session
      const mpWx = uniIdConfig.config('mp-weixin') || {}
      const wxRes = await uniCloud.httpclient.request(
        'https://api.weixin.qq.com/sns/jscode2session',
        {
          method: 'GET',
          dataType: 'json',
          data: {
            appid: mpWx.appid,
            secret: mpWx.appsecret,
            js_code: code,
            grant_type: 'authorization_code'
          }
        }
      )

      const wxData = (wxRes && wxRes.data) || {}
      const openid = wxData.openid
      if (!openid) {
        return { code: 2, msg: '微信登录失败', detail: { errcode: wxData.errcode, errmsg: wxData.errmsg } }
      }
      const sessionKey = wxData.session_key || ''

      const db = uniCloud.database()
      const users = db.collection('uni-id-users')

      // 查 / 建用户（合并集合：不再使用独立 users 表）
      let userRecord = await users.where({ wx_openid: openid }).limit(1).get()
      let user
      if (!userRecord.data || userRecord.data.length === 0) {
        const now = Date.now()
        const suffix = Math.random().toString(36).slice(-4)
        const newUser = {
          wx_openid: openid,
          wx_session_key: sessionKey,
          nickname: '旅伴' + suffix,
          avatar: '',
          register_date: now,
          register_ip: (context && context.CLIENTIP) || '',
          last_login_date: now
        }
        const addRes = await users.add(newUser)
        newUser._id = addRes.id
        user = newUser
      } else {
        user = userRecord.data[0]
        await users.doc(user._id).update({
          wx_session_key: sessionKey,
          last_login_date: Date.now()
        })
      }

      // uni-id-common 生成 token
      const uniID = require('uni-id-common')
      const uniIDIns = uniID.createInstance({ context })
      const tokenResult = await uniIDIns.createToken({
        uid: user._id,
        type: 'user'
      })

      return {
        code: 0,
        msg: '登录成功',
        data: {
          token: tokenResult.token || tokenResult,
          uid: user._id,
          user: {
            _id: user._id,
            openid: user.wx_openid,
            nickname: user.nickname || '旅伴',
            avatar: user.avatar || ''
          }
        }
      }
    }

    if (action === 'updateProfile') {
      // 需 token 鉴权
      const uniID = require('uni-id-common')
      const uniIDIns = uniID.createInstance({ context })
      const tokenRes = await uniIDIns.checkToken(event.token).catch(() => null)
      if (!tokenRes || !tokenRes.uid) {
        return { code: 401, msg: '登录已过期，请重新打开小程序' }
      }
      const uid = tokenRes.uid

      const data = {}
      if (typeof event.avatar === 'string') data.avatar = event.avatar
      if (typeof event.nickname === 'string' && event.nickname.trim()) {
        data.nickname = event.nickname.trim().slice(0, 20)
      }
      if (!data.avatar && data.nickname === undefined) {
        return { code: 1, msg: '没有可更新的内容' }
      }

      const db = uniCloud.database()
      await db.collection('uni-id-users').doc(uid).update({
        ...data,
        updated_at: Date.now()
      })
      const res = await getDocRaw(db.collection('uni-id-users'), uid)
      const u = res.data || {}
      return {
        code: 0,
        msg: 'ok',
        data: {
          _id: uid,
          openid: u.wx_openid,
          nickname: u.nickname || '旅伴',
          avatar: u.avatar || ''
        }
      }
    }

    return { code: 1, msg: '未知操作' }
  } catch (e) {
    console.error('[user] action 失败', e && e.message)
      return { code: 1, msg: '服务暂时不可用，请稍后重试' }
  }
}