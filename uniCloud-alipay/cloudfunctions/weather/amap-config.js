// 高德 Web 服务 Key（仅服务端）
// 读取优先级：环境变量 AMAP_KEY > 本函数目录下的 amap/config.json > 空
// 注意：不要把 Key 写回代码里；线上请用环境变量或单独的配置文件（勿提交仓库）
'use strict'

function loadKey() {
  const fromEnv = process.env.AMAP_KEY
  if (fromEnv) return String(fromEnv).trim()
  try {
    const createConfig = require('uni-config-center')
    // root 指向本云函数目录，配置放在 weather/amap/config.json
    const cfg = createConfig({ pluginId: 'amap', root: __dirname })
    const conf = cfg.config() || {}
    return String(conf.key || '').trim()
  } catch (e) {
    return ''
  }
}

const KEY = loadKey()
if (!KEY) {
  console.warn('[weather] 未配置高德 Key：请设置环境变量 AMAP_KEY 或填写 weather/amap/config.json')
}

module.exports = {
  KEY,
  HOST: 'https://restapi.amap.com',
  // 单次外呼超时（云函数总超时 5s，需留出缓存读写与组装时间）
  TIMEOUT: 3000
}