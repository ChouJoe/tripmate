// 通用工具：金额/日期/分类/uuid（金额一律以「分」整数存储，R14/R5）

// 元（字符串，允许输入校验）→ 分
export function yuanToFen(v) {
	const n = Math.round(parseFloat(v) * 100)
	return Number.isNaN(n) ? 0 : n
}

// 分 → 展示字符串（含千分位），如 248600 → '2,486.00'
export function fenToYuanText(fen) {
	const yuan = (Number(fen) / 100).toFixed(2)
	return yuan.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

// 分 → 不带千分位（用于金额输入/复制清单）
export function fenToYuanPlain(fen) {
	return (Number(fen) / 100).toFixed(2)
}

export function uuid() {
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0
		const v = c === 'x' ? r : (r & 0x3) | 0x8
		return v.toString(16)
	})
}

// 时间工具
export function fmtDate(ts) {
	const d = new Date(ts)
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function fmtDateCN(ts) {
	const d = new Date(ts)
	return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function fmtTime(ts) {
	const d = new Date(ts)
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fmtDateTime(ts) {
	return `${fmtDate(ts)} ${fmtTime(ts)}`
}

function pad(n) {
	return n < 10 ? '0' + n : '' + n
}

// 时间线按天分组关键词
export function dayKey(ts) {
	const d = new Date(ts)
	return `${d.getMonth() + 1}/${d.getDate()}`
}

// 行程日标题元信息（按本地时间计算，不改变 dayKey 的兼容行为）
export function planDayMeta(ts) {
	const date = new Date(ts)
	const now = new Date()
	const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
	const valid = !Number.isNaN(date.getTime())
	const source = valid ? date : now
	return {
		month: source.getMonth() + 1,
		day: source.getDate(),
		weekday: weekdays[source.getDay()],
		isToday: source.getFullYear() === now.getFullYear()
			&& source.getMonth() === now.getMonth()
			&& source.getDate() === now.getDate()
	}
}

// 头像兜底色（根据昵称 hash 从柔和色板取色）
const AVATAR_COLORS = ['#FF8A5B', '#FF6B6B', '#38A169', '#4A90D9', '#9B6BF2', '#F09A3E', '#2BB3A3', '#E56B8F']
export function avatarColor(name) {
	return AVATAR_COLORS[hashName(name) % AVATAR_COLORS.length]
}

// 柔和头像底色（Figma 记账页 / 分摊弹层）
export const AVATAR_SOFT_COLORS = ['#F6DCC8', '#FFE0DD', '#DDE8D9', '#DDE7F2', '#EADDF6', '#FBE7CF']
export function avatarSoftColor(name) {
	return AVATAR_SOFT_COLORS[hashName(name) % AVATAR_SOFT_COLORS.length]
}

function hashName(name) {
	let hash = 0
	const s = String(name || '')
	for (let i = 0; i < s.length; i++) {
		hash = (hash << 5) - hash + s.charCodeAt(i)
		hash |= 0
	}
	return Math.abs(hash)
}

export function initials(name) {
	const s = String(name || '')
	if (!s) return '?'
	// 中文名取最后一个字（如「小明」→「明」），英文名取首字母
	if (/[\u4e00-\u9fa5]/.test(s)) return s.slice(-1)
	return s.charAt(0).toUpperCase()
}

// 分类元信息（页面7：餐饮/交通/住宿/门票/购物/其他）
export const CATEGORIES = [
	{ key: 'food', label: '餐饮', icon: '🍜', iconSrc: '/static/icons/categories/food.png', activeIconSrc: '/static/icons/categories/food-active.png' },
	{ key: 'transport', label: '交通', icon: '🚕', iconSrc: '/static/icons/categories/transport.png', activeIconSrc: '/static/icons/categories/transport-active.png' },
	{ key: 'hotel', label: '住宿', icon: '🏨', iconSrc: '/static/icons/categories/hotel.png', activeIconSrc: '/static/icons/categories/hotel-active.png' },
	{ key: 'ticket', label: '门票', icon: '🎫', iconSrc: '/static/icons/categories/ticket.png', activeIconSrc: '/static/icons/categories/ticket-active.png' },
	{ key: 'shopping', label: '购物', icon: '🛍️', iconSrc: '/static/icons/categories/shopping.png', activeIconSrc: '/static/icons/categories/shopping-active.png' },
	{ key: 'other', label: '其他', icon: '📌', iconSrc: '/static/icons/categories/other.png', activeIconSrc: '/static/icons/categories/other-active.png' }
]

export function categoryByKey(key) {
	return CATEGORIES.find((c) => c.key === key) || CATEGORIES[CATEGORIES.length - 1]
}

// 行程类型元信息（与 itinerary_items.type 保持一致）
export const ITINERARY_TYPES = [
	{ key: 'sight', label: '景点', icon: '🎫', iconSrc: '/static/icons/categories/ticket.png', activeIconSrc: '/static/icons/categories/ticket-active.png' },
	{ key: 'hotel', label: '住宿', icon: '🏨', iconSrc: '/static/icons/categories/hotel.png', activeIconSrc: '/static/icons/categories/hotel-active.png' },
	{ key: 'transport', label: '交通', icon: '🚕', iconSrc: '/static/icons/categories/transport.png', activeIconSrc: '/static/icons/categories/transport-active.png' },
	{ key: 'food', label: '餐饮', icon: '🍜', iconSrc: '/static/icons/categories/food.png', activeIconSrc: '/static/icons/categories/food-active.png' },
	{ key: 'other', label: '其他', icon: '📌', iconSrc: '/static/icons/categories/other.png', activeIconSrc: '/static/icons/categories/other-active.png' }
]

export function itineraryTypeByKey(key) {
	return ITINERARY_TYPES.find((type) => type.key === key) || ITINERARY_TYPES[ITINERARY_TYPES.length - 1]
}

const KEYWORDS = [
	{ key: 'food', keywords: ['餐', '饭', '早', '午', '晚', '吃', '喝', '咖啡', '面', '火锅', '烧烤', '外卖', '小龙虾', '夜宵', '奶茶', '甜品'] },
	{ key: 'transport', keywords: ['车', '打车', '出租', '地铁', '公交', '高铁', '火车', '机票', '飞机', '油', '停车', 'taxi', '滴滴', '船', '门票观光车'] },
	{ key: 'hotel', keywords: ['住', '酒店', '民宿', '青旅', '房', '客栈', '度假村'] },
	{ key: 'ticket', keywords: ['票', '门票', '入场', '缆车', '索道', '滑雪', '演出', '电影'] },
	{ key: 'shopping', keywords: ['买', '购物', '纪念品', '超市', '特产', '商场', '衣服', '药'] }
]

// 根据名称猜测分类
export function guessCategory(name) {
	const s = String(name || '')
	for (const k of KEYWORDS) {
		for (const w of k.keywords) {
			if (s.indexOf(w) > -1) return k.key
		}
	}
	return 'other'
}
