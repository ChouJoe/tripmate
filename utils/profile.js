// 用户资料完善引导（R13：头像昵称由用户主动设置，不强制授权）
// 判定：既没有头像、昵称也还是默认值（旅伴 / 旅伴ab12）时，才提示完善；设置过任意一项后不再打扰。
import { ref } from 'vue'
import { userStore } from '@/store/index.js'

/** 默认昵称：旅伴 / 旅伴ab12 */
export function isDefaultNickname(name) {
	const n = String(name || '').trim()
	if (!n) return true
	return n === '旅伴' || /^旅伴[0-9a-z]{4}$/i.test(n)
}

/** 资料是否未完善（无头像 + 默认昵称） */
export function isProfileIncomplete(user) {
	if (!user) return true
	return !user.avatar && isDefaultNickname(user.nickname)
}

let skippedThisSession = false

/** 本次会话已跳过，不再重复弹 */
export function skipProfileForSession() {
	skippedThisSession = true
}

export function shouldPromptProfile(user) {
	if (skippedThisSession) return false
	return isProfileIncomplete(user || userStore.user)
}

/**
 * 页面内使用：guard(action) 判断资料是否完善，未完善则先弹「完善资料」，完善/跳过后再执行 action
 */
export function useProfileGate() {
	const show = ref(false)
	let pending = null

	function guard(action) {
		if (!shouldPromptProfile()) {
			if (action) action()
			return
		}
		pending = action || null
		show.value = true
	}

	/** 已保存资料 → 继续原动作 */
	function pass() {
		show.value = false
		const action = pending
		pending = null
		if (action) action()
	}

	/** 暂时跳过 → 本次会话不再提示，继续原动作 */
	function skip() {
		skipProfileForSession()
		pass()
	}

	function close() {
		show.value = false
		pending = null
	}

	return { show, guard, pass, skip, close }
}