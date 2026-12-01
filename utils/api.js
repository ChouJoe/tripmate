// 统一云函数调用封装（R6：{ code, msg, data }）
// 鉴权模型对齐 badminton-archives：请求携带 token，401 自动重登并重试一次
import { userStore } from '@/store/index.js'

/**
 * 调用云函数
 * @param {string} name 云函数名
 * @param {string} action 动作
 * @param {object} data 参数
 * @param {boolean} allowRetry 是否允许 401 重试（防止登录本身递归）
 * @returns {Promise<any>} 成功返回 data，失败返回 null
 */
export function callFun(name, action, data = {}, allowRetry = true) {
	const payload = { action, ...data }
	if (userStore.token) payload.token = userStore.token

	return new Promise((resolve) => {
		uniCloud.callFunction({
			name,
			data: payload,
			success: async (res) => {
				const r = res && res.result
				if (!r) {
					uni.showToast({ title: '服务异常，请重试', icon: 'none' })
					resolve(null)
					return
				}
				if (r.code === 0) {
					resolve(r.data)
					return
				}
				// 会话失效：清空并重登，成功则重试一次
				if (r.code === 401 && allowRetry) {
					userStore.logout()
					const ok = await ensureLogin(true)
					if (ok) {
						const retry = await callFun(name, action, data, false)
						resolve(retry)
					} else {
						resolve(null)
					}
					return
				}
				uni.showToast({ title: r.msg || '操作失败', icon: 'none' })
				resolve(null)
			},
			fail: () => {
				// R17 网络失败/超时 → 重试提示
				uni.showToast({ title: '网络异常，请重试', icon: 'none' })
				resolve(null)
			}
		})
	})
}

// R2 静默登录（幂等，App onLaunch 触发）
// force=true 时忽略缓存的 token，强制重新登录（401 重试场景使用）
let logging = null
export function ensureLogin(force = false) {
	if (!force && userStore.user && userStore.token) return Promise.resolve(userStore.user)
	if (logging) return logging

	logging = (async () => {
		const data = await new Promise((resolve) => {
			uni.login({
				provider: 'weixin',
				success: (res) => resolve({ code: res.code }),
				fail: () => resolve({ code: null })
			})
		})
		if (!data.code) {
			uni.showToast({ title: '微信登录失败', icon: 'none' })
			logging = null
			return null
		}
		// 登录请求本身不重试，避免 401 递归
		const res = await callFun('user', 'login', { code: data.code }, false)
		logging = null
		if (res && res.token) {
			userStore.setSession(res)
			return userStore.user
		}
		return null
	})()

	return logging
}

// 上传文件到云存储，返回 fileID；超时（30s）或失败都 resolve(null)，避免 loading 永久卡住
const UPLOAD_TIMEOUT = 30 * 1000

function uploadOnce(filePath, cloudPath) {
	return new Promise((resolve) => {
		let settled = false
		const finish = (fileID) => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			resolve(fileID || null)
		}
		const timer = setTimeout(() => finish(null), UPLOAD_TIMEOUT)

		try {
			uniCloud.uploadFile({
				filePath,
				cloudPath,
				success: (res) => finish(res && res.fileID),
				fail: () => finish(null)
			})
		} catch (e) {
			finish(null)
		}
	})
}

// 上传文件到云存储，返回 fileID；失败自动重试一次，最终失败给提示
export function uploadFile(filePath, cloudPath) {
	return (async () => {
		const first = await uploadOnce(filePath, cloudPath)
		if (first) return first
		const retry = await uploadOnce(filePath, cloudPath)
		if (!retry) uni.showToast({ title: '上传失败，请重试', icon: 'none' })
		return retry
	})()
}

// ===== 云存储临时 URL 缓存 =====
// getTempFileURL 每次调用都有网络开销，且返回的 URL 有有效期（约 2 小时）。
// 这里做内存 + 本地存储两级缓存，命中时同步返回，避免头像/封面二次进入时闪烁。
const URL_CACHE_KEY = 'tm_file_url_cache'
const URL_TTL = 50 * 60 * 1000
const URL_CACHE_MAX = 400
let urlCache = null
let urlPersistTimer = null

function loadUrlCache() {
	if (urlCache) return urlCache
	try {
		const stored = uni.getStorageSync(URL_CACHE_KEY)
		urlCache = stored && typeof stored === 'object' ? stored : {}
	} catch (e) {
		urlCache = {}
	}
	return urlCache
}

function persistUrlCache() {
	if (urlPersistTimer) return
	urlPersistTimer = setTimeout(() => {
		urlPersistTimer = null
		try {
			uni.setStorageSync(URL_CACHE_KEY, urlCache || {})
		} catch (e) {
			// 存储失败忽略，缓存仅用于优化体验
		}
	}, 600)
}

function pruneUrlCache() {
	const cache = loadUrlCache()
	const keys = Object.keys(cache)
	if (keys.length <= URL_CACHE_MAX) return
	const now = Date.now()
	for (const key of keys) {
		if (!cache[key] || cache[key].exp <= now) delete cache[key]
	}
	const rest = Object.keys(cache)
	if (rest.length > URL_CACHE_MAX) {
		rest
			.sort((a, b) => (cache[a].exp || 0) - (cache[b].exp || 0))
			.slice(0, rest.length - URL_CACHE_MAX)
			.forEach((key) => delete cache[key])
	}
}

function cacheUrl(fileID, url) {
	if (!fileID || !url) return
	const cache = loadUrlCache()
	cache[fileID] = { url, exp: Date.now() + URL_TTL }
	pruneUrlCache()
	persistUrlCache()
}

/**
 * 同步读取已缓存的展示地址；未命中返回空字符串。
 * 供组件初始化时同步取值，避免首帧闪回占位图。
 */
export function getCachedFileURL(fileID) {
	if (!fileID) return ''
	if (/^https?:\/\//i.test(fileID)) return fileID
	const cache = loadUrlCache()
	const item = cache[fileID]
	if (item && item.exp > Date.now()) return item.url
	if (item) {
		delete cache[fileID]
		persistUrlCache()
	}
	return ''
}

/** Resolve one cloud file ID into a displayable temporary URL. */
export async function resolveFileURL(fileID) {
	if (!fileID) return ''
	if (/^https?:\/\//i.test(fileID)) return fileID
	const cached = getCachedFileURL(fileID)
	if (cached) return cached
	try {
		const res = await uniCloud.getTempFileURL({ fileList: [fileID] })
		const url = res && res.fileList && res.fileList[0] ? (res.fileList[0].tempFileURL || '') : ''
		cacheUrl(fileID, url)
		return url
	} catch (e) {
		return ''
	}
}

/** Resolve cloud file IDs in one batch while preserving input order. */
export async function resolveFileURLs(fileIDs) {
	const ids = Array.isArray(fileIDs) ? fileIDs : []
	if (!ids.length) return []
	const result = ids.map((id) => (/^https?:\/\//i.test(id || '') ? id : ''))
	const pending = []
	ids.forEach((id, index) => {
		if (!id || /^https?:\/\//i.test(id)) return
		const cached = getCachedFileURL(id)
		if (cached) {
			result[index] = cached
			return
		}
		pending.push({ id, index })
	})
	if (!pending.length) return result
	try {
		const res = await uniCloud.getTempFileURL({ fileList: pending.map(({ id }) => id) })
		const files = (res && res.fileList) || []
		pending.forEach(({ id, index }, i) => {
			const file = files.find((item) => item.fileID === id) || files[i]
			const url = file ? (file.tempFileURL || '') : ''
			result[index] = url
			cacheUrl(id, url)
		})
	} catch (e) {
		return result
	}
	return result
}

export function showLoading(title = '加载中') {
	uni.showLoading({ title, mask: true })
}

export function hideLoading() {
	uni.hideLoading()
}
