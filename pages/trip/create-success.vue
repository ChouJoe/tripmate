<template>
	<view class="page">
		<tm-nav title="创建成功" />
		<view class="success-wrap">
			<view class="success-icon" aria-label="创建成功">
				<view class="check-mark"></view>
			</view>
			<view class="success-title">旅行创建成功</view>

			<view class="trip-card">
				<view v-if="loading" class="skeleton-trip-card">
					<tm-skeleton height="224rpx" radius="0" />
					<view class="skeleton-trip-body">
						<tm-skeleton width="60%" height="34rpx" radius="8rpx" />
						<tm-skeleton width="40%" height="24rpx" radius="6rpx" />
						<tm-skeleton width="82%" height="24rpx" radius="6rpx" />
					</view>
				</view>
				<template v-else>
				<image class="trip-cover" :src="tripCover || DEFAULT_COVER" mode="aspectFill" />
				<view class="trip-summary">
					<view class="summary-heading">
						<view>
							<view class="trip-title">{{ trip.name || '我的旅行' }}</view>
							<view class="trip-date">{{ dateText }}</view>
						</view>
						<view class="avatar-group">
							<tm-avatar v-for="member in members" :key="member.openid" :src="member.avatar" :name="member.nickname" :size="52" soft />
						</view>
					</view>
					<view class="invite-status">
						<view class="status-dot"></view>
						<text>{{ trip.destination || '旅行' }} · {{ trip.status === 'ended' ? '已结束' : '进行中' }}</text>
					</view>
				</view>
				</template>
			</view>
		</view>

		<view class="bottom-bar">
			<tm-button class="detail-button" variant="gray" block text="进入旅行详情" @click="goDetail" />
		</view>
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onLoad, onShareAppMessage } from '@dcloudio/uni-app'
	import { callFun, ensureLogin, resolveFileURL } from '@/utils/api.js'

	let trip_id = ''
	const DEFAULT_COVER = '/static/defaultView.png'
	const trip = ref({})
	const tripCover = ref('')
	const loading = ref(true)
	const members = computed(() => (trip.value.member_list || []).slice(0, 4))
	const dateText = computed(() => {
		if (!trip.value.start_date && !trip.value.end_date) return '行程日期待定'
		return `${trip.value.start_date || ''} ~ ${trip.value.end_date || ''}`
	})

	onLoad(async (options) => {
		trip_id = options.trip_id || ''
		await ensureLogin()
		const data = await callFun('trip', 'detail', { trip_id })
		if (data) {
			trip.value = data
			tripCover.value = await resolveFileURL(data.cover)
		}
		loading.value = false
	})

	// R3：微信分享卡片携带 tripId + inviter，好友点开直达「加入旅行」
	onShareAppMessage(() => {
		const user = uni.getStorageSync('tm_user') || {}
		return {
			title: '一起旅行吗？快来加入我的旅程',
			path: '/pages/trip/join?trip_id=' + trip_id + '&inviter=' + (user.openid || '')
		}
	})

	function goDetail() {
		uni.redirectTo({ url: '/pages/trip/detail?trip_id=' + trip_id })
	}
</script>

<style lang="scss" scoped>
	.success-wrap {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 56rpx 40rpx 180rpx;
		text-align: center;
	}

	.success-icon {
		width: 112rpx;
		height: 112rpx;
		border-radius: 50%;
		background: $tm-green-soft;
		margin-bottom: 28rpx;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.check-mark {
		width: 46rpx;
		height: 26rpx;
		border-left: 8rpx solid $tm-green;
		border-bottom: 8rpx solid $tm-green;
		transform: rotate(-45deg) translate(3rpx, -4rpx);
	}

	.success-title {
		font-size: 44rpx;
		font-weight: 800;
	}

	.skeleton-trip-body {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
		padding: 28rpx;
	}

	.trip-card {
		width: 100%;
		margin-top: 56rpx;
		background: $tm-card;
		border-radius: $tm-radius-xl;
		overflow: hidden;
		text-align: left;
		box-shadow: 0 4rpx 20rpx rgba(36, 36, 36, 0.04);
	}

	.trip-cover {
		width: 100%;
		height: 224rpx;
		display: block;
	}

	.trip-summary {
		padding: 28rpx 28rpx 24rpx;
	}

	.summary-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.trip-title {
		font-size: 32rpx;
		font-weight: 700;
	}

	.trip-date {
		margin-top: 6rpx;
		color: $tm-text-2;
		font-size: 24rpx;
	}

	.avatar-group {
		display: flex;
		gap: 0;
		.tm-avatar + .tm-avatar {
			margin-left: -14rpx;
			border: 4rpx solid $tm-card;
			border-radius: 50%;
		}
	}

	.invite-status {
		display: flex;
		align-items: center;
		gap: 10rpx;
		margin-top: 24rpx;
		color: $tm-primary;
		font-size: 22rpx;
	}

	.status-dot {
		width: 12rpx;
		height: 12rpx;
		border-radius: 50%;
		background: $tm-primary;
	}

	:deep(.bottom-bar) {
		padding: 20rpx 40rpx calc(8rpx + env(safe-area-inset-bottom));
		gap: 16rpx;
		background: $tm-bg;
		box-shadow: none;
	}

	:deep(.bottom-bar tm-button) {
		flex: 1;
		min-width: 0;
	}
</style>
