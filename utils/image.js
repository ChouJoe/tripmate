// 图片选择 / 压缩 / 上传的公共封装
// 注意：
// 1) 微信开发者工具与低版本基础库对 uni.chooseMedia 支持不稳定（常静默失败、无回调），
//    因此优先使用兼容性最好的 chooseImage，失败（非用户取消）时再回退 chooseMedia。
// 2) uni.compressImage 在部分平台不回调，用 3s 超时兜底，保证一定返回可用路径。
import { uploadFile, showLoading, hideLoading } from './api.js'

const COMPRESS_TIMEOUT = 3000

/**
 * 微信隐私授权：config 了 __usePrivacyCheck__ 后，调用相册/摄像头前必须先让用户同意
 * 《用户隐私保护指引》。未同意时 chooseImage 会直接失败，所以这里前置处理。
 */
function ensurePrivacy() {
	return new Promise((resolve) => {
		if (typeof wx === 'undefined' || !wx || typeof wx.getPrivacySetting !== 'function') return resolve(true)
		try {
			wx.getPrivacySetting({
				success: (res) => {
					if (!res || !res.needAuthorization) return resolve(true)
					if (typeof wx.requirePrivacyAuthorize !== 'function') return resolve(false)
					wx.requirePrivacyAuthorize({
						success: () => resolve(true),
						fail: () => resolve(false)
					})
				},
				fail: () => resolve(true)
			})
		} catch (e) {
			resolve(true)
		}
	})
}

function isCancel(err) {
	const msg = (err && (err.errMsg || err.message)) || ''
	return /cancel/i.test(msg)
}

/** 直接用 wx.chooseImage（小程序端）：绕过 uni 封装，开发者工具最稳 */
function pickByWx({ count, sourceType }) {
	if (typeof wx === 'undefined' || !wx || typeof wx.chooseImage !== 'function') return null
	return new Promise((resolve) => {
		try {
			wx.chooseImage({
				count,
				sizeType: ['compressed'],
				sourceType,
				success: (res) => resolve({ paths: ((res && res.tempFilePaths) || []).filter(Boolean), canceled: false }),
				fail: (err) => resolve({ paths: [], canceled: isCancel(err), errMsg: (err && err.errMsg) || '' })
			})
		} catch (e) {
			resolve({ paths: [], canceled: false, errMsg: e && e.message })
		}
	})
}

/** chooseImage（主路径）：返回 { paths, canceled } */
function pickByImage({ count, sourceType }) {
	return new Promise((resolve) => {
		if (typeof uni.chooseImage !== 'function') return resolve({ paths: [], canceled: false })
		try {
			uni.chooseImage({
				count,
				sizeType: ['compressed'],
				sourceType,
				success: (res) => resolve({ paths: ((res && res.tempFilePaths) || []).filter(Boolean), canceled: false }),
				fail: (err) => resolve({ paths: [], canceled: isCancel(err), errMsg: (err && err.errMsg) || '' })
			})
		} catch (e) {
			resolve({ paths: [], canceled: false, errMsg: e && e.message })
		}
	})
}

/** chooseMedia（兜底）：返回 { paths, canceled } */
function pickByMedia({ count, sourceType }) {
	return new Promise((resolve) => {
		if (typeof uni.chooseMedia !== 'function') return resolve({ paths: [], canceled: false })
		try {
			uni.chooseMedia({
				count,
				mediaType: ['image'],
				sourceType,
				success: (res) => {
					const list = (res && res.tempFiles) || []
					resolve({ paths: list.map((f) => f.tempFilePath).filter(Boolean), canceled: false })
				},
				fail: (err) => resolve({ paths: [], canceled: isCancel(err) })
			})
		} catch (e) {
			resolve({ paths: [], canceled: false })
		}
	})
}

/**
 * 选择图片，返回本地临时路径数组；用户取消或失败返回 []
 */
export async function pickImages({ count = 1, sourceType = ['album', 'camera'] } = {}) {
	const opts = { count, sourceType }

	// 前置隐私授权（尽力而为）：开启 __usePrivacyCheck__ 时需要用户先同意，
	// 未开启或基础库较旧时直接放行；无论结果如何都继续尝试选图，避免误拦。
	const privacyOk = await ensurePrivacy()
	if (!privacyOk) console.warn('[image] 隐私授权未通过，仍尝试选图')

	const hasImage = typeof uni.chooseImage === 'function'
	const hasMedia = typeof uni.chooseMedia === 'function'
	let lastErrMsg = ''

	// 0) 小程序端优先直接调用 wx.chooseImage
	const wxRes = pickByWx(opts)
	if (wxRes) {
		const res = await wxRes
		if (res.paths.length) return res.paths
		if (res.canceled) return []
		lastErrMsg = res.errMsg || lastErrMsg
	}

	// 1) uni.chooseImage
	if (hasImage) {
		const res = await pickByImage(opts)
		if (res.paths.length) return res.paths
		if (res.canceled) return []
		lastErrMsg = res.errMsg || lastErrMsg
	}

	// 2) 兜底：chooseMedia
	if (hasMedia) {
		const res = await pickByMedia(opts)
		if (res.paths.length) return res.paths
		if (res.canceled) return []
		lastErrMsg = res.errMsg || lastErrMsg
	}

	// 把真实失败原因直接展示出来（微信的错误信息很有指向性）
	const isPrivacy = /privacy|scope/i.test(lastErrMsg)
	uni.showModal({
		title: isPrivacy ? '相册权限未声明' : '打开相册失败',
		content: isPrivacy
			? '微信提示该接口的隐私范围未声明。请在 mp.weixin.qq.com →「设置 → 服务内容声明 → 用户隐私保护指引」中勾选「选中的照片或视频信息」与「摄像头」，并确认指引状态为「已生效」。\n\n原始错误：' + (lastErrMsg || '')
			: (lastErrMsg || '未知错误，请查看控制台日志'),
		showCancel: false
	})
	return []
}


/**
 * 尝试压缩；失败/不支持/超时都退回原图，保证一定会返回一个路径
 */
export function compressIfPossible(src) {
	return new Promise((resolve) => {
		if (!src) return resolve('')
		if (typeof uni.compressImage !== 'function') return resolve(src)

		let settled = false
		const finish = (path) => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			resolve(path || src)
		}
		const timer = setTimeout(() => finish(src), COMPRESS_TIMEOUT)

		try {
			uni.compressImage({
				src,
				quality: 80,
				success: (r) => finish((r && r.tempFilePath) || src),
				fail: () => finish(src)
			})
		} catch (e) {
			finish(src)
		}
	})
}

/**
 * 选图 + 压缩 + 上传，返回云文件 ID；失败返回 null
 * @param {object} opts { dir: 云存储目录, loadingText, count }
 */
export async function pickAndUploadImage({ dir = 'covers', loadingText = '上传中…', count = 1 } = {}) {
	const paths = await pickImages({ count })
	if (!paths.length) return null

	showLoading(loadingText)
	try {
		const results = []
		for (const p of paths) {
			const compressed = await compressIfPossible(p)
			const fileID = await uploadFile(compressed, `${dir}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`)
			if (fileID) results.push(fileID)
		}
		return count === 1 ? (results[0] || null) : results
	} finally {
		hideLoading()
	}
}