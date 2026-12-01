// 天气卡片结果缓存（模块作用域：跨组件挂载/卸载保持）
// 说明：<script setup> 内的顶层变量会随组件实例重建，缓存必须放在独立模块里
const TTL = 60 * 60 * 1000
const MAX_ENTRIES = 50
const store = new Map()
const inflight = new Map()

export function readPanelCache(key) {
	if (!key) return null
	return store.get(key) || null
}

export function writePanelCache(key, payload) {
	if (!key) return null
	const hit = { key, payload, at: Date.now() }
	store.set(key, hit)
	if (store.size > MAX_ENTRIES) {
		const oldest = [...store.values()]
		.sort((a, b) => a.at - b.at)
		.slice(0, store.size - MAX_ENTRIES)
		for (const item of oldest) store.delete(item.key)
	}
	return hit
}

export function isFresh(hit) {
	if (!hit) return false
	// 上次是失败态：不要当新鲜缓存复用，允许下次进入时重试
	if (hit.payload && hit.payload.failed) return false
	return Date.now() - hit.at < TTL
}

// 同一个 key 的请求合并，避免快速来回切 tab 时重复打接口
export function takeInflight(key) {
	return inflight.get(key) || null
}

export function setInflight(key, promise) {
	if (key) inflight.set(key, promise)
}

export function clearInflight(key) {
	if (key) inflight.delete(key)
}
