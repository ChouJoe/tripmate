// 轻量 KV 缓存（geo_cache / weather_cache）+ 并发限流
'use strict'

const COLLECTIONS = { geo: 'geo_cache', weather: 'weather_cache' }

async function readCache(kind, key) {
  const name = COLLECTIONS[kind]
  if (!name || !key) return null
  try {
    const res = await uniCloud.database().collection(name).where({ key }).limit(1).get()
    const doc = (res.data || [])[0]
    if (!doc) return null
    if (!doc.expire_at || Number(doc.expire_at) <= Date.now()) return null
    return doc.value === undefined ? null : doc.value
  } catch (e) {
    return null
  }
}

// 过期文档清理：每实例最多 10 分钟触发一次，且只有 5% 概率执行，成本可忽略
let lastCleanupAt = 0

async function cleanupExpired(name) {
  const now = Date.now()
  if (now - lastCleanupAt < 10 * 60 * 1000) return
  lastCleanupAt = now
  if (Math.random() > 0.05) return
  try {
    const db = uniCloud.database()
    const _ = db.command
    await db.collection(name).where({ expire_at: _.lt(now) }).limit(50).remove()
  } catch (e) {
    // 清理失败无关紧要，下次再试
  }
}

async function writeCache(kind, key, value, ttlMs) {
  const name = COLLECTIONS[kind]
  if (!name || !key) return
  const now = Date.now()
  const expire_at = now + (Number(ttlMs) > 0 ? Number(ttlMs) : 0)
  const doc = { key, value, expire_at, updated_at: now }
  try {
    const col = uniCloud.database().collection(name)
    // 先 update 再补 add：避免 read-then-add 的竞态产生重复文档
    const upd = await col.where({ key }).update(doc)
    const updated = upd && typeof upd.updated === 'number' ? upd.updated : -1
    if (updated > 0) {
      // 命中并已更新
    } else if (updated === 0) {
      await col.add(doc)
    } else {
      // 返回体没有 updated 字段：退回读一次判断，避免重复插入
      const exist = (await col.where({ key }).limit(1).get()).data || []
      if (!exist.length) await col.add(doc)
    }
  } catch (e) {
    // 缓存写入失败（含唯一索引冲突）不影响主流程
  }
  cleanupExpired(name)
}

// 并发受限的 map：最多同时执行 limit 个 worker
async function mapLimit(list, limit, worker) {
  const arr = Array.isArray(list) ? list : []
  const size = Math.max(1, Math.min(Number(limit) || 1, arr.length || 1))
  const results = new Array(arr.length)
  let cursor = 0
  const runners = []
  for (let i = 0; i < size; i++) {
    runners.push((async () => {
      while (cursor < arr.length) {
        const index = cursor++
        results[index] = await worker(arr[index], index)
      }
    })())
  }
  await Promise.all(runners)
  return results
}

module.exports = { readCache, writeCache, mapLimit }