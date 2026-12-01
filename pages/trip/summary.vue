<template>
	<view class="page">
		<tm-nav title="旅行总结" back />

		<view v-if="!trip && loading" class="summary-page skeleton-summary">
			<view class="summary-card card">
				<tm-skeleton width="260rpx" height="44rpx" radius="10rpx" />
				<tm-skeleton width="360rpx" height="24rpx" radius="6rpx" />
				<view class="stats-row">
					<view class="stat" v-for="i in 4" :key="i">
						<tm-skeleton width="100rpx" height="36rpx" radius="8rpx" />
						<tm-skeleton width="64rpx" height="20rpx" radius="4rpx" />
					</view>
				</view>
			</view>
			<view class="summary-text">
				<tm-skeleton width="70%" height="26rpx" radius="6rpx" />
				<tm-skeleton width="48%" height="26rpx" radius="6rpx" />
			</view>
			<view class="bottom-bar wrap">
				<tm-skeleton height="96rpx" radius="24rpx" />
				<tm-skeleton height="96rpx" radius="24rpx" />
			</view>
		</view>

		<view v-else-if="trip" class="summary-page">
			<view class="summary-card card" :style="{ background: trip.cover ? 'transparent' : '' }">
				<image v-if="trip.cover" class="summary-cover" :src="trip.cover" mode="aspectFill" />
				<view class="summary-name">{{ trip.name }}</view>
				<view class="text-secondary text-sm">{{ trip.destination || '未填目的地' }} · {{ trip.start_date }} ~ {{ trip.end_date }}</view>

				<view class="stats-row">
					<view class="stat">
						<text class="stat-num amount">¥{{ fenToYuanText(trip.totalFen) }}</text>
						<text class="stat-label">总花费</text>
					</view>
					<view class="stat">
						<text class="stat-num amount">¥{{ fenToYuanText(trip.mySpendFen) }}</text>
						<text class="stat-label">我的支出</text>
					</view>
					<view class="stat">
						<text class="stat-num">{{ trip.photo_count }}</text>
						<text class="stat-label">张照片</text>
					</view>
					<view class="stat">
						<text class="stat-num">{{ trip.member_count }}</text>
						<text class="stat-label">一起出发的人</text>
					</view>
				</view>
			</view>

			<view class="summary-text">
				<text>这次旅行一共花了 ¥{{ fenToYuanText(trip.totalFen) }}</text>
				<text class="stat-extra">实际支付 ¥{{ fenToYuanText(trip.myPaidFen) }}</text>
				<text class="stat-extra" v-if="trip.photo_count"> · 留下了 {{ trip.photo_count }} 张照片</text>
				<text class="stat-extra" v-if="trip.member_count"> · 和 {{ trip.member_count }} 个一起出发的人</text>
			</view>

			<view v-if="trip.isSettled" class="recap-card card">
				<text class="recap-title">回看记录</text>
				<view class="recap-list">
					<view class="recap-item" @click="goSettleRecord">
						<view class="recap-icon">🧾</view>
						<view class="recap-info">
							<text class="recap-item-title">查看结算记录</text>
							<text class="recap-item-sub">转账安排与结清状态</text>
						</view>
						<uni-icons type="right" size="16" color="#BBB" />
					</view>
					<view class="recap-divider"></view>
					<view class="recap-item" @click="goTripBills">
						<view class="recap-icon">📒</view>
						<view class="recap-info">
							<text class="recap-item-title">查看旅行账单</text>
							<text class="recap-item-sub">这次旅行的全部花销</text>
						</view>
						<uni-icons type="right" size="16" color="#BBB" />
					</view>
				</view>
			</view>

			<view class="bottom-bar wrap">
				<tm-button variant="gray" block text="保存图片" @click="saveImage" />
				<tm-button variant="primary" block text="分享给朋友" open-type="share" @click="doCopy" />
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref } from 'vue'
	import { onLoad, onShareAppMessage } from '@dcloudio/uni-app'
	import { callFun } from '@/utils/api.js'
	import { fenToYuanText } from '@/utils/util.js'

	const trip = ref(null)
	const loading = ref(true)
	let trip_id = ''

	onLoad(async (options) => {
		trip_id = options.trip_id || ''
		await load()
	})

	async function load() {
		const res = await callFun('trip', 'detail', { trip_id })
		if (res) trip.value = res
		loading.value = false
	}

	function goSettleRecord() {
		const pages = getCurrentPages()
		const prev = pages[pages.length - 2]
		const route = prev && String(prev.route || '').replace(/^\//, '')
		if (route === 'pages/trip/settle') {
			uni.navigateBack()
			return
		}
		uni.navigateTo({ url: '/pages/trip/settle?trip_id=' + trip_id })
	}

	function goTripBills() {
		uni.setStorageSync('tm_trip_bill_focus', trip_id)
		const pages = getCurrentPages()
		let delta = 0
		for (let i = pages.length - 2; i >= 0; i--) {
			const page = pages[i]
			const route = String(page.route || '').replace(/^\//, '')
			if (route !== 'pages/trip/detail') continue
			const pageTripId = page.options && page.options.trip_id
			if (pageTripId && pageTripId !== trip_id) continue
			delta = pages.length - 1 - i
			break
		}
		if (delta > 0) {
			uni.navigateBack({ delta })
		} else {
			uni.navigateTo({ url: '/pages/trip/detail?trip_id=' + trip_id + '&tab=bill' })
		}
	}

	function saveImage() {
		uni.showToast({ title: 'MVP 暂以文字分享代替保存图片', icon: 'none' })
		doCopy()
	}

	async function doCopy() {
		const res = await callFun('settle', 'copyText', { trip_id })
		if (res && res.text) {
			const text = '🗺️ ' + trip.value.name + '\n目的地：' + (trip.value.destination || '未填') +
				'\n日期：' + trip.value.start_date + ' ~ ' + trip.value.end_date + '\n\n' + res.text
			uni.setClipboardData({ data: text })
		}
	}

	onShareAppMessage(() => {
		return {
			title: '一起旅行吗？快来加入我的旅程',
			path: '/pages/trip/join?trip_id=' + trip_id
		}
	})
</script>

<style lang="scss" scoped>
	.summary-page {
		padding: 24rpx 32rpx;
	}

	.skeleton-summary {
		.summary-card {
			display: flex;
			flex-direction: column;
			align-items: center;
			gap: 16rpx;
		}

		.summary-text {
			display: flex;
			flex-direction: column;
			gap: 14rpx;
		}
	}

	.summary-card {
		position: relative;
		overflow: hidden;
		text-align: center;
		padding: 44rpx 32rpx;

		.summary-cover {
			position: absolute;
			left: 0;
			right: 0;
			top: 0;
			width: 100%;
			height: 100%;
			opacity: 0.85;
		}

		.summary-name {
			position: relative;
			font-size: 44rpx;
			font-weight: 800;
		}

		> view {
			position: relative;
		}
	}

	.stats-row {
		display: flex;
		justify-content: space-around;
		margin-top: 40rpx;

		.stat {
			display: flex;
			flex-direction: column;
			align-items: center;

			.stat-num {
				font-size: 36rpx;
			}

			.stat-label {
				font-size: 22rpx;
				color: $tm-text-2;
				margin-top: 6rpx;
			}
		}
	}

	.summary-text {
		margin: 32rpx 8rpx;
		font-size: 28rpx;
		color: $tm-text-2;
		line-height: 1.8;
	}

	.recap-card {
		margin-top: 8rpx;
	}

	.recap-title {
		display: block;
		font-size: 30rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.recap-list {
		margin-top: 8rpx;
	}

	.recap-item {
		display: flex;
		align-items: center;
		gap: 20rpx;
		padding: 22rpx 0;
	}

	.recap-icon {
		width: 64rpx;
		height: 64rpx;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 20rpx;
		background: $tm-primary-soft;
		font-size: 32rpx;
	}

	.recap-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4rpx;
	}

	.recap-item-title {
		font-size: 28rpx;
		font-weight: 600;
		color: $tm-text;
	}

	.recap-item-sub {
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.recap-divider {
		height: 1rpx;
		margin-left: 84rpx;
		background: $tm-divider;
	}

	.wrap {
		position: static;
	}
</style>
