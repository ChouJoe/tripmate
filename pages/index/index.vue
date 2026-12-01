<template>
	<view class="page">
		<view class="status-bar" :style="{ height: statusBarHeight + 'px' }"></view>

		<!-- 品牌 -->
		<view class="brand">
			<view class="brand-sun">
				<view class="ray r0"></view>
				<view class="ray r45"></view>
				<view class="ray r90"></view>
				<view class="ray r135"></view>
				<view class="core"></view>
			</view>
			<text class="brand-name">账游记</text>
		</view>

		<!-- Hero -->
		<view class="hero">
			<view class="hero-left">
				<text class="hero-title">我的旅行</text>
				<text class="hero-sub">把琐事交给我，把时间留给风景。</text>
			</view>
			<view class="hero-add" @click="goCreate">
				<view class="plus"></view>
			</view>
		</view>

		<!-- 分段 + 加入 -->
		<view class="seg" v-if="!entryPending">
			<view class="seg-item" :class="{ active: activeSeg === 'active' }" @click="activeSeg = 'active'">
				<text class="seg-label">进行中</text>
				<text class="seg-count">{{ activeCount }}</text>
				<view class="seg-line" v-if="activeSeg === 'active'"></view>
			</view>
			<view class="seg-item" :class="{ active: activeSeg === 'ended' }" @click="activeSeg = 'ended'">
				<text class="seg-label">已结束</text>
				<text class="seg-count">{{ endedCount }}</text>
				<view class="seg-line" v-if="activeSeg === 'ended'"></view>
			</view>
			<view class="seg-join" @click="joinTrip">
				<text>加入旅行</text>
				<text class="join-arrow">↗</text>
			</view>
		</view>

		<view class="container">
			<uni-swipe-action v-if="!entryPending">
				<view v-for="t in filtered" :key="t._id" class="trip-swipe">
					<uni-swipe-action-item
					>
						<template #right v-if="canDelete(t)">
							<view class="swipe-delete" @click.stop="confirmDeleteTrip(t)">
								<uni-icons type="trash" size="22" color="#FFFFFF" />
								<text>删除</text>
							</view>
						</template>
						<view class="trip-card" @click="goDetail(t._id)">
						<view class="cover-wrap">
							<image class="cover" :src="coverURL(t)" mode="aspectFill" />
							<view class="cover-badges">
								<text class="badge" :class="t.isSettled ? 'badge-ended' : 'badge-active'">
									{{ t.isSettled ? '已结束' : '进行中' }}
								</text>
							</view>
							<text v-if="t.note" class="cover-note">{{ t.note }}</text>
						</view>

						<view class="trip-body">
							<text class="trip-name">{{ t.name }}<text v-if="t.destination"> · {{ t.destination }}</text></text>
							<view class="trip-meta">
								<uni-icons type="map-pin" size="18" color="#858585" />
								<text class="meta-text">{{ metaText(t) }}</text>
							</view>

							<view class="trip-divider"></view>

							<view class="trip-foot">
								<view class="avatars">
									<tm-avatar
										v-for="(m, i) in (t.member_list || []).slice(0, 4)"
										:key="m.openid"
										:src="m.avatar"
										:name="m.nickname"
										:bg-color="softColors[i % softColors.length]"
										soft
										:size="48"
									/>
								</view>
								<text class="members-count">{{ t.memberCount || (t.member_list || []).length }} 人同行</text>
								<view class="trip-total">
									<text class="total-label">总支出</text>
									<text class="total-value">¥{{ fenToYuanText(t.totalFen) }}</text>
								</view>
							</view>
					</view>
						</view>
					</uni-swipe-action-item>
				</view>
			</uni-swipe-action>

			<!-- 无旅行时的备用卡片 -->
			<view v-if="!entryPending && activeSeg === 'active' && !filtered.length && !loading" class="empty-card">
				<view class="empty-bag">
					<view class="bag-body">
						<view class="bag-pocket"></view>
					</view>
				</view>
				<text class="empty-title">还没有旅行</text>
				<text class="empty-desc">和朋友一起记录旅途和花销</text>
				<view class="empty-btn">
					<tm-button variant="primary" small text="创建旅行" @click="goCreate" />
				</view>
			</view>

			<view v-if="entryPending || (loading && !filtered.length)" class="trip-skeleton-wrap">
				<view class="skeleton-heading">
					<text class="skeleton-heading-title">好旅途，正在路上</text>
					<text class="skeleton-heading-sub">正在加载你的旅行…</text>
				</view>
				<view class="trip-skeleton" v-for="i in 2" :key="i">
					<tm-skeleton height="290rpx" radius="24rpx" />
					<tm-skeleton width="380rpx" height="34rpx" radius="10rpx" />
					<tm-skeleton width="480rpx" height="22rpx" radius="8rpx" />
					<view class="skeleton-avatars">
						<tm-skeleton v-for="j in 4" :key="j" width="50rpx" height="50rpx" circle />
					</view>
				</view>
			</view>
		</view>

		<tm-profile-sheet :show="profileGate.show.value" @saved="profileGate.pass" @skip="profileGate.skip" @close="profileGate.close" />
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onShow } from '@dcloudio/uni-app'
	import { callFun, ensureLogin, resolveFileURLs } from '@/utils/api.js'
	import { fenToYuanText, fmtDateCN, AVATAR_SOFT_COLORS } from '@/utils/util.js'
	import { userStore } from '@/store/index.js'
	import { seedMembersFromTrips, invalidateMembersCache } from '@/utils/tripCache.js'
	import { pickAutoJumpTrip, consumeAutoEnter } from '@/utils/tripEntry.js'
	import { useProfileGate } from '@/utils/profile.js'

	const DEFAULT_COVER = '/static/defaultView.png'
	const softColors = AVATAR_SOFT_COLORS
	const activeSeg = ref('active')
	const trips = ref([])
	const coverURLs = ref({})
	const loading = ref(true)
	// 首屏判定中：只显示骨架，决定「直接进详情」还是「留在首页」后再渲染内容
	const entryPending = ref(true)
	let loadVersion = 0
	const user = computed(() => userStore.user)
	const statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 20
	const profileGate = useProfileGate()

	// 生命周期由结算状态派生：未结清 = 进行中，已结清 = 已结束
	const activeCount = computed(() => trips.value.filter(t => !t.isSettled).length)
	const endedCount = computed(() => trips.value.filter(t => !!t.isSettled).length)
	const filtered = computed(() =>
		trips.value.filter(t => (activeSeg.value === 'active' ? !t.isSettled : !!t.isSettled))
	)

	function coverURL(trip) {
		return coverURLs.value[trip._id] || DEFAULT_COVER
	}

	async function resolveTripCovers(list, version) {
		const covers = await resolveFileURLs(list.map((trip) => trip.cover || ''))
		if (version !== loadVersion) return
		const resolved = {}
		list.forEach((trip, index) => {
			if (covers[index]) resolved[trip._id] = covers[index]
		})
		coverURLs.value = resolved
	}

	function metaText(t) {
		const parts = [t.destination].filter(Boolean)
		if (t.start_date) {
			const range = t.end_date && t.end_date !== t.start_date
				? fmtDateCN(t.start_date) + ' — ' + fmtDateCN(t.end_date)
				: fmtDateCN(t.start_date)
			parts.push(range)
		}
		return parts.join(' · ')
	}

	async function load(version = ++loadVersion) {
		const session = await ensureLogin()
		if (version !== loadVersion) return
		if (!session) {
			loading.value = false
			releaseEntryPending()
			return
		}
		loading.value = true
		try {
			const res = await callFun('trip', 'list')
			if (version !== loadVersion) return
			trips.value = res || []
			// 只有真正拿到列表才消耗「本次启动唯一一次自动进入」的机会（请求失败时可留到下次）
			maybeAutoEnterTrip(res)
			seedMembersFromTrips(trips.value, userStore.user && userStore.user.openid)
			coverURLs.value = {}
			await resolveTripCovers(trips.value, version)
		} finally {
			if (version === loadVersion) loading.value = false
		}
	}

	// 进入小程序自动跳到「进行中的旅行」：仅一个进行中旅行时跳转，多个/没有则留在首页
	// consumeAutoEnter 保证本次启动只尝试一次，从详情返回首页不会再跳
	// 判定期间只渲染骨架，避免「先出现首页再跳走」的闪烁
	let entryFallbackTimer = null
	// 兜底超时后已经展示首页，就不再「迟到跳转」，避免把用户从首页拽走
	let entryAbandoned = false

	function releaseEntryPending() {
		entryPending.value = false
		if (entryFallbackTimer) {
			clearTimeout(entryFallbackTimer)
			entryFallbackTimer = null
		}
	}

	// 网络异常/超时兜底：最多等 3s，之后正常显示首页（本次启动不再自动进入），避免卡在骨架
	function armEntryFallback() {
		if (!entryPending.value || entryFallbackTimer) return
		entryFallbackTimer = setTimeout(() => {
			entryFallbackTimer = null
			entryAbandoned = true
			entryPending.value = false
		}, 3000)
	}

	function maybeAutoEnterTrip(list) {
		if (!Array.isArray(list)) {
			// 列表请求失败：不消耗这次机会，直接展示首页（后续加载成功也不再抢跳，避免打断）
			releaseEntryPending()
			return
		}
		if (entryAbandoned) {
			releaseEntryPending()
			return
		}
		if (!consumeAutoEnter()) {
			releaseEntryPending()
			return
		}
		const trip = pickAutoJumpTrip(list)
		if (!trip || !trip._id) {
			releaseEntryPending()
			return
		}
		// 命中唯一进行中旅行：保持骨架，跳转完成后再释放（首页被详情页盖住，不会闪现）
		setTimeout(() => {
			uni.navigateTo({
				url: '/pages/trip/detail?trip_id=' + trip._id,
				complete: () => releaseEntryPending()
			})
		}, 30)
	}

	onShow(() => {
		armEntryFallback()
		const version = ++loadVersion
		const cached = uni.getStorageSync('tm_trips_cache')
		if (cached && Array.isArray(cached)) {
			trips.value = cached
			coverURLs.value = {}
			// 缓存已经明确没有「唯一一个进行中的旅行」时，直接展示首页；
			// 若缓存可能触发自动进入，则等最新列表确认，避免错误跳转。
			if (!pickAutoJumpTrip(cached)) {
				consumeAutoEnter()
				releaseEntryPending()
			}
			resolveTripCovers(cached, version)
		}
		load(version)
	})

	function goCreate() {
		profileGate.guard(() => uni.navigateTo({ url: '/pages/trip/create' }))
	}

	/** 仅发起人可删除 */
	function canDelete(t) {
		const myOpenid = (userStore.user && userStore.user.openid) || ''
		const mine = (t.member_list || []).find((m) => m.openid === myOpenid)
		const role = mine ? mine.role : t.my_role
		return role === 'initiator'
	}

	function confirmDeleteTrip(t) {
		uni.showModal({
			title: '删除旅行',
			content: '删除「' + (t.name || '该旅行') + '」后，账单、行程、成员与结算记录都会被清除，且无法恢复。',
			confirmText: '删除',
			confirmColor: '#FF6B6B',
			success: async (r) => {
				if (!r.confirm) return
				const res = await callFun('trip', 'delete', { trip_id: t._id })
				if (res) {
					invalidateMembersCache(t._id)
					trips.value = trips.value.filter((item) => item._id !== t._id)
					uni.showToast({ title: '已删除', icon: 'success' })
				}
			}
		})
	}

	function goDetail(tripId) {
		uni.navigateTo({ url: '/pages/trip/detail?trip_id=' + tripId })
	}

	function joinTrip() {
		profileGate.guard(() => uni.navigateTo({ url: '/pages/trip/join-code' }))
	}
</script>

<style lang="scss" scoped>
	.status-bar {
		width: 100%;
	}

	/* 品牌 */
	.brand {
		display: flex;
		align-items: center;
		padding: 12rpx 40rpx 0;
		height: 72rpx;
		box-sizing: border-box;

		.brand-sun {
			position: relative;
			width: 36rpx;
			height: 36rpx;
			margin-right: 26rpx;

			.ray {
				position: absolute;
				left: 50%;
				top: 0;
				width: 4rpx;
				height: 36rpx;
				margin-left: -2rpx;
				background: $tm-primary;
				border-radius: 2rpx;

				&.r45 { transform: rotate(45deg); }
				&.r90 { transform: rotate(90deg); }
				&.r135 { transform: rotate(135deg); }
			}

			.core {
				position: absolute;
				left: 50%;
				top: 50%;
				width: 16rpx;
				height: 16rpx;
				margin: -8rpx 0 0 -8rpx;
				box-sizing: border-box;
				border: 4rpx solid $tm-primary;
				border-radius: 50%;
				background: $tm-bg;
			}
		}

		.brand-name {
			font-size: 32rpx;
			font-weight: 700;
			color: $tm-text;
		}
	}

	/* Hero */
	.hero {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 60rpx 40rpx 0;

		.hero-title {
			display: block;
			font-size: 52rpx;
			font-weight: 700;
			line-height: 1.2;
			color: $tm-text;
		}

		.hero-sub {
			display: block;
			margin-top: 10rpx;
			font-size: 24rpx;
			line-height: 1.4;
			color: $tm-text-2;
		}

		.hero-add {
			position: relative;
			width: 80rpx;
			height: 80rpx;
			border-radius: 24rpx;
			background: $tm-primary;
			flex-shrink: 0;

			.plus {
				position: absolute;
				left: 50%;
				top: 50%;
				width: 30rpx;
				height: 4rpx;
				margin: -2rpx 0 0 -15rpx;
				background: #fff;
				border-radius: 2rpx;

				&::after {
					content: '';
					position: absolute;
					left: 13rpx;
					top: -13rpx;
					width: 4rpx;
					height: 30rpx;
					background: #fff;
					border-radius: 2rpx;
				}
			}
		}
	}

	/* 分段 */
	.seg {
		display: flex;
		align-items: center;
		gap: 52rpx;
		padding: 40rpx 40rpx 0;

		.seg-item {
			position: relative;
			display: flex;
			align-items: baseline;
			padding-bottom: 22rpx;

			.seg-label {
				font-size: 30rpx;
				color: $tm-text-2;
			}

			.seg-count {
				margin-left: 12rpx;
				font-size: 30rpx;
				color: $tm-text-2;
			}

			&.active {
				.seg-label,
				.seg-count {
					font-weight: 700;
					color: $tm-text;
				}
			}

		.seg-line {
			position: absolute;
			left: 0;
			bottom: 0;
			width: 100%;
			height: 6rpx;
				border-radius: 3rpx;
				background: $tm-primary;
			}
		}

		.seg-join {
			display: flex;
			align-items: center;
			font-size: 24rpx;
			color: $tm-primary;

			.join-arrow {
				margin-left: 4rpx;
				font-size: 24rpx;
				line-height: 1;
			}
		}
	}

	.container {
		padding: 37rpx 40rpx 40rpx;
	}

	/* 旅行卡 loading skeleton */
	.trip-skeleton-wrap {
		padding-top: 4rpx;
	}

	.skeleton-heading {
		margin-bottom: 28rpx;
	}

	.skeleton-heading-title {
		display: block;
		font-size: 36rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.skeleton-heading-sub {
		display: block;
		margin-top: 8rpx;
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.trip-skeleton {
		display: flex;
		flex-direction: column;
		gap: 28rpx;
		margin-bottom: 28rpx;
		padding: 24rpx;
		background: #fff;
		border-radius: 32rpx;
	}

	.skeleton-avatars {
		display: flex;
		align-items: center;
		gap: 14rpx;
	}

	/* 旅行卡 */
	.trip-swipe {
		margin-bottom: 28rpx;
	}

	.swipe-delete {
		width: 144rpx;
		height: 100%;
		box-sizing: border-box;
		border-radius: 24rpx;
		background: #FF6B6B;
		color: #FFFFFF;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8rpx;
		font-size: 24rpx;
	}

	.trip-card {
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;
		overflow: hidden;

		.cover-wrap {
			position: relative;
			width: 100%;
			height: 344rpx;
		}

		.cover {
			display: block;
			width: 100%;
			height: 344rpx;
			background: $tm-primary-soft;
		}

		.cover-badges {
			position: absolute;
			left: 32rpx;
			top: 32rpx;
			display: flex;
			gap: 10rpx;
		}

		.badge {
			height: 40rpx;
			line-height: 40rpx;
			padding: 0 20rpx;
			border-radius: 20rpx;
			font-size: 22rpx;

			&.badge-active {
				background: #fff0e8;
				color: $tm-primary;
			}

			&.badge-ended {
				background: rgba(255, 255, 255, 0.9);
				color: $tm-text-2;
			}

		}

		.cover-note {
			position: absolute;
			left: 32rpx;
			bottom: 20rpx;
			max-width: 560rpx;
			height: 46rpx;
			line-height: 46rpx;
			padding: 0 20rpx;
			border-radius: 23rpx;
			background: rgba(255, 255, 255, 0.92);
			font-size: 22rpx;
			color: $tm-text;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		.trip-body {
			padding: 40rpx 30rpx 26rpx;
		}

		.trip-name {
			display: block;
			font-size: 40rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.trip-meta {
			display: flex;
			align-items: center;
			margin-top: 4rpx;

			.meta-text {
				margin-left: 8rpx;
				font-size: 24rpx;
				color: $tm-text-2;
			}
		}

		.trip-divider {
			height: 2rpx;
			background: $tm-divider;
			margin-top: 17rpx;
		}

		.trip-foot {
			display: flex;
			align-items: center;
			margin-top: 18rpx;
		}

		.avatars {
			display: flex;
			align-items: center;

			.tm-avatar {
				margin-left: -16rpx;
				border: 4rpx solid #fff;
				border-radius: 50%;
				box-sizing: content-box;
			}

			.tm-avatar:first-child {
				margin-left: 0;
			}
		}

		.members-count {
			margin-left: 12rpx;
			font-size: 24rpx;
			color: $tm-text-2;
		}

		.trip-total {
			margin-left: auto;
			text-align: right;

			.total-label {
				display: block;
				font-size: 20rpx;
				color: $tm-text-2;
			}

			.total-value {
				display: block;
				margin-top: 2rpx;
				font-size: 50rpx;
				font-weight: 600;
				line-height: 1.1;
				color: $tm-primary;
			}
		}
	}

	/* 空态备用卡 */
	.empty-card {
		margin-top: 8rpx;
		height: 600rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		background: $tm-card;
		border-radius: $tm-radius;

		.empty-bag {
			width: 54rpx;
			height: 66rpx;
			position: relative;
			margin-bottom: 26rpx;

			.bag-body {
				position: absolute;
				left: 0;
				bottom: 0;
				width: 54rpx;
				height: 48rpx;
				box-sizing: border-box;
				border: 4rpx solid $tm-primary;
				border-radius: 10rpx;
			}

			.bag-body::before {
				content: '';
				position: absolute;
				left: 50%;
				top: -20rpx;
				width: 24rpx;
				height: 20rpx;
				margin-left: -12rpx;
				box-sizing: border-box;
				border: 4rpx solid $tm-primary;
				border-bottom: 0;
				border-radius: 8rpx 8rpx 0 0;
			}

			.bag-pocket {
				position: absolute;
				left: 50%;
				bottom: -2rpx;
				width: 22rpx;
				height: 18rpx;
				margin-left: -11rpx;
				box-sizing: border-box;
				border: 4rpx solid $tm-primary;
				border-bottom: 0;
				border-radius: 6rpx 6rpx 0 0;
			}
		}

		.empty-title {
			font-size: 34rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.empty-desc {
			margin-top: 14rpx;
			font-size: 22rpx;
			color: $tm-text-2;
		}

		.empty-btn {
			margin-top: 30rpx;
		}
	}

	.loading {
		text-align: center;
		color: $tm-text-2;
		padding: 60rpx;
	}
</style>
