// 旅行成员信息的内存缓存
// 目的：进入旅行详情/记一笔/账单详情时复用已取到的成员资料，避免每次都请求成员接口。
// 策略：内存缓存（不做持久化，冷启动重新拉取一次）；TTL 兜底 + 成员变更时显式失效。
const TTL = 5 * 60 * 1000
const cache = new Map()

export function getMembersCache(tripId) {
	if (!tripId) return null
	const item = cache.get(tripId)
	if (!item) return null
	if (item.exp <= Date.now()) {
		cache.delete(tripId)
		return null
	}
	return item.data
}

export function setMembersCache(tripId, data) {
	if (!tripId || !data) return
	cache.set(tripId, { data, exp: Date.now() + TTL })
}

/** 清空全部成员缓存（个人资料变更后调用，避免昵称/头像残留） */
export function clearMembersCache() {
	cache.clear()
}

export function invalidateMembersCache(tripId) {
	if (tripId) cache.delete(tripId)
}

/** 用首页 trip.list 返回的 member_list 预热缓存，减少首个页面进入时的请求 */
export function seedMembersFromTrips(trips, myOpenid) {
	for (const trip of trips || []) {
		if (!trip || !trip._id || !Array.isArray(trip.member_list)) continue
		setMembersCache(trip._id, {
			list: trip.member_list.map((m) => ({ ...m, is_me: m.openid === myOpenid })),
			trip_name: trip.name || '',
			trip_destination: trip.destination || '',
			code: trip.code || ''
		})
	}
}
