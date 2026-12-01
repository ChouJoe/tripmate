import { reactive } from 'vue'

// 全局会话状态（R2 静默登录结果，对齐 badminton-archives：token + uid + user）
const SESSION_KEY = 'tm_session'
const stored = uni.getStorageSync(SESSION_KEY) || null

export const userStore = reactive({
	user: stored ? stored.user : null,
	token: stored ? stored.token : '',
	uid: stored ? stored.uid : '',
	// 登录成功：写入完整会话
	setSession({ token, uid, user }) {
		this.token = token || ''
		this.uid = uid || ''
		this.user = user || null
		if (this.user) {
			uni.setStorageSync(SESSION_KEY, { token: this.token, uid: this.uid, user: this.user })
			// 兼容既有页面直接读取 tm_user
			uni.setStorageSync('tm_user', this.user)
		} else {
			uni.removeStorageSync(SESSION_KEY)
			uni.removeStorageSync('tm_user')
		}
	},
	// 仅更新用户资料（保留 token/uid）
	set(user) {
		this.user = user || null
		if (this.user) {
			uni.setStorageSync('tm_user', this.user)
			uni.setStorageSync(SESSION_KEY, { token: this.token, uid: this.uid, user: this.user })
		}
	},
	logout() {
		this.token = ''
		this.uid = ''
		this.setSession({ token: '', uid: '', user: null })
	}
})

export function useUser() {
	return userStore
}