<template>
	<view class="page">
		<tm-nav title="账单详情" back align="left" />

		<view v-if="!bill && loading" class="body skeleton-body">
			<view class="hero">
				<tm-skeleton width="112rpx" height="112rpx" radius="24rpx" />
				<tm-skeleton width="300rpx" height="40rpx" radius="10rpx" />
				<tm-skeleton width="240rpx" height="64rpx" radius="10rpx" />
				<tm-skeleton width="360rpx" height="24rpx" radius="8rpx" />
			</view>

			<view class="card info-card">
				<view class="info-row">
					<tm-skeleton width="120rpx" height="24rpx" radius="6rpx" />
					<tm-skeleton width="240rpx" height="24rpx" radius="6rpx" />
				</view>
				<view class="info-divider"></view>
				<view class="info-row">
					<tm-skeleton width="80rpx" height="24rpx" radius="6rpx" />
					<tm-skeleton width="320rpx" height="24rpx" radius="6rpx" />
				</view>
			</view>

			<view class="card split-card">
				<view class="split-head">
					<tm-skeleton width="160rpx" height="30rpx" radius="8rpx" />
					<tm-skeleton width="120rpx" height="24rpx" radius="6rpx" />
				</view>
				<view class="skeleton-share-row" v-for="i in 4" :key="i">
					<tm-skeleton width="46rpx" height="46rpx" circle />
					<tm-skeleton width="180rpx" height="26rpx" radius="6rpx" />
					<tm-skeleton width="100rpx" height="26rpx" radius="6rpx" />
				</view>
			</view>
		</view>

		<view v-else-if="errorMsg" class="detail-error-state">
			<text class="detail-error-icon">⚠️</text>
			<text class="detail-error-title">{{ errorMsg }}</text>
			<tm-button variant="primary" text="重试" @click="load" />
		</view>

		<view class="body" v-else-if="bill">
			<!-- 头部：类目图标 + 标题 + 金额 -->
			<view class="hero">
				<view class="hero-icon">
					<image class="hero-icon__img" :src="categoryByKey(bill.category).activeIconSrc" mode="aspectFit" />
				</view>
				<text class="hero-name">{{ bill.name }}</text>
				<text class="hero-amount">¥{{ fenToYuanText(bill.amount_fen) }}</text>
			<text class="hero-sub">{{ bill.payer_nickname }}已支付 · {{ participantCount }}人分摊</text>
			<view v-if="bill.trip_is_settled" class="settled-notice">
				<text>本次旅行已结清，账单为只读状态</text>
				<text class="settled-link" @click="goSettle">去结算页取消结清</text>
			</view>
			</view>

			<!-- 信息卡：消费时间 / 备注 -->
			<view class="card info-card">
				<view class="info-row">
					<text class="info-label">消费时间</text>
					<text class="info-value">{{ timeText }}</text>
				</view>
				<template v-if="bill.note">
					<view class="info-divider"></view>
					<view class="info-row">
						<text class="info-label">备注</text>
						<text class="info-value">{{ bill.note }}</text>
					</view>
				</template>
			</view>

			<!-- 分摊明细 -->
			<view class="card split-card">
				<view class="split-head">
					<text class="split-title">分摊明细</text>
					<text class="split-mode">{{ splitModeText }}</text>
				</view>
				<view class="share-row" v-for="(s, i) in bill.shares" :key="s.openid">
					<tm-avatar
						:src="s.avatar"
						:name="s.nickname"
						:size="46"
						soft
						:bg-color="softColors[i % softColors.length]"
					/>
					<text class="share-name">{{ s.nickname }}<text v-if="s.is_me" class="share-me">（我）</text></text>
					<text class="share-amount">¥{{ fenToYuanText(s.amount_fen) }}</text>
				</view>
			</view>

			<!-- 关联照片 -->
			<view v-if="bill.photos.length" class="card photo-card">
				<text class="card-title">关联照片</text>
				<view class="photo-list">
					<image
						v-for="(p, i) in bill.photos"
						:key="p._id"
						class="photo-thumb"
						:src="photoUrls[i]"
						mode="aspectFill"
						@click="goPhoto(p._id)"
					/>
				</view>
			</view>

			<view class="page-bottom-space"></view>
		</view>

		<view class="bottom-bar" v-if="bill">
			<template v-if="!bill.trip_is_settled">
				<tm-button variant="primary" block text="编辑账单" @click="edit" />
				<tm-button variant="white" block text="删除账单" @click="confirmDelete" />
			</template>
			<tm-button v-else variant="primary" block text="查看结算记录" @click="goSettle" />
		</view>
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onLoad, onShow } from '@dcloudio/uni-app'
	import { callFun, resolveFileURLs } from '@/utils/api.js'
	import { fenToYuanText, fmtDateTime, categoryByKey, AVATAR_SOFT_COLORS } from '@/utils/util.js'

	const softColors = AVATAR_SOFT_COLORS
	const bill = ref(null)
	const errorMsg = ref('')
	const photoUrls = ref([])
	const loading = ref(true)
	let loadVersion = 0
	let expense_id = ''
	let firstShow = true

	onLoad(async (options) => {
		expense_id = options.expense_id || ''
		await load()
	})

	// 从编辑页返回后刷新详情
	onShow(() => {
		if (firstShow) {
			firstShow = false
			return
		}
		if (expense_id) load()
	})

	async function load() {
		const version = ++loadVersion
		errorMsg.value = ''
		const res = await callFun('expense', 'detail', { expense_id })
		if (res && version === loadVersion) {
			bill.value = res
			photoUrls.value = await resolveFileURLs((res.photos || []).map(p => p.file_id))
		}
		if (!res && version === loadVersion) errorMsg.value = '账单加载失败，请重试'
		if (version === loadVersion) loading.value = false
	}

	const timeText = computed(() => (bill.value ? fmtDateTime(bill.value.bill_time).replace(/-/g, '.') : ''))
	const participantCount = computed(() => {
		if (!bill.value) return 0
		if (Number.isFinite(bill.value.participant_count)) return bill.value.participant_count
		return (bill.value.shares || []).filter((s) => Number(s.amount_fen) > 0).length
	})

	const splitModeText = computed(() => {
		const b = bill.value
		if (!b || !b.shares || b.shares.length < 2) return ''
		if (b.split_mode === 'custom') return '自定义分摊'
		if (b.split_mode === 'shares') return '按份额分摊'
		if (b.split_mode === 'average') return '平均分摊'
		const first = b.shares[0].amount_fen
		return b.shares.every((s) => s.amount_fen === first) ? '平均分摊' : '自定义分摊'
	})

	function edit() {
		const b = bill.value
		if (!b) return
		if (b.trip_is_settled) {
			uni.showToast({ title: '请先取消结清再编辑', icon: 'none' })
			return
		}
		if (b.can_edit === false) {
			uni.showToast({ title: '仅发起人或记录者可编辑', icon: 'none' })
			return
		}
		uni.navigateTo({
			url: `/pages/bill/add?expense_id=${b._id}&trip_id=${b.trip_id}`
		})
	}

	function confirmDelete() {
		// R10 二次确认
		uni.showModal({
			title: '删除账单',
			content: '删除后将重新计算分摊、结算作废，确定删除吗？',
			confirmText: '删除',
			confirmColor: '#FF6B6B',
			success: (r) => {
				if (r.confirm) doDelete()
			}
		})
	}

	async function doDelete() {
		if (bill.value && bill.value.trip_is_settled) return
		const res = await callFun('expense', 'remove', { expense_id })
		if (res) {
			uni.showToast({ title: '已删除', icon: 'success' })
			setTimeout(() => uni.navigateBack(), 500)
		}
	}

	function goSettle() {
		if (!bill.value) return
		uni.navigateTo({ url: '/pages/trip/settle?trip_id=' + bill.value.trip_id })
	}

	function goPhoto(photoId) {
		const tripId = bill.value && bill.value.trip_id
		uni.navigateTo({ url: '/pages/photo/detail?photo_id=' + photoId + (tripId ? '&trip_id=' + tripId : '') })
	}
</script>

<style lang="scss" scoped>
	.skeleton-body {
		.hero {
			gap: 16rpx;
		}

		.info-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
		}

		.split-head {
			display: flex;
			align-items: center;
			justify-content: space-between;
		}
	}

	.skeleton-share-row {
		display: flex;
		align-items: center;
		gap: 16rpx;
		padding: 16rpx 0;

		.tm-skeleton:last-child {
			margin-left: auto;
		}
	}

	.body {
		padding: 0 40rpx;
	}

	/* 覆盖全局卡片：Figma 详情页为 12px 圆角、无投影 */
	.card {
		border-radius: 24rpx;
		padding: 24rpx 32rpx;
		box-shadow: none;
		margin-bottom: 40rpx;
	}

	/* ============ 头部 ============ */
	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 48rpx 0;

		.hero-icon {
			width: 84rpx;
			height: 84rpx;
			border-radius: 26rpx;
			background: #FFE3D7;
			display: flex;
			align-items: center;
			justify-content: center;

			&__img {
				width: 40rpx;
				height: 40rpx;
			}
		}

		.hero-name {
			margin-top: 20rpx;
			font-size: 40rpx;
			font-weight: 700;
			line-height: 1.2;
			color: $tm-text;
		}

		.hero-amount {
			margin-top: 24rpx;
			font-size: 84rpx;
			font-weight: 500;
			line-height: 1;
			color: $tm-primary;
		}

		.hero-sub {
			margin-top: 20rpx;
			font-size: 26rpx;
			line-height: 1.4;
			color: $tm-text-2;
		}
	}

	.settled-notice {
		margin-top: 20rpx;
		padding: 18rpx 24rpx;
		border-radius: 14rpx;
		background: #fff0e8;
		font-size: 22rpx;
		color: $tm-text-2;
		text-align: center;

		.settled-link {
			display: block;
			margin-top: 8rpx;
			color: $tm-primary;
		}
	}

	/* ============ 信息卡 ============ */
	.info-card {
		padding: 8rpx 32rpx;

		.info-row {
			display: flex;
			align-items: center;
			min-height: 76rpx;
			font-size: 26rpx;
			line-height: 36rpx;
		}

		.info-label {
			flex-shrink: 0;
			margin-right: 24rpx;
			color: $tm-text-2;
		}

		.info-value {
			flex: 1;
			text-align: right;
			color: $tm-text;
		}

		.info-divider {
			height: 1rpx;
			background: $tm-divider;
		}
	}

	/* ============ 分摊明细 ============ */
	.split-card {
		.split-head {
			display: flex;
			align-items: center;
			justify-content: space-between;
			margin-bottom: 8rpx;
		}

		.split-title {
			font-size: 32rpx;
			font-weight: 700;
			line-height: 44rpx;
			color: $tm-text;
		}

		.split-mode {
			font-size: 24rpx;
			line-height: 44rpx;
			color: $tm-text-2;
		}

		.share-row {
			display: flex;
			align-items: center;
			min-height: 72rpx;
		}

		.share-name {
			flex: 1;
			margin-left: 24rpx;
			font-size: 28rpx;
			line-height: 1.4;
			color: $tm-text;
		}

		.share-me {
			font-size: 28rpx;
			color: $tm-text-2;
		}

		.share-amount {
			flex-shrink: 0;
			font-size: 28rpx;
			color: $tm-text;
		}
	}

	/* ============ 关联照片 ============ */
	.photo-card {
		.card-title {
			font-size: 32rpx;
			font-weight: 700;
			line-height: 44rpx;
			color: $tm-text;
		}

		.photo-list {
			display: flex;
			flex-wrap: wrap;
			gap: 16rpx;
			margin-top: 24rpx;

			.photo-thumb {
				width: 180rpx;
				height: 180rpx;
				border-radius: $tm-radius;
			}
		}
	}

	/* ============ 底栏 ============ */
	.bottom-bar {
		padding: 16rpx 40rpx;
		padding-bottom: calc(16rpx + env(safe-area-inset-bottom));
		background: $tm-bg;
		box-shadow: none;
	}

	.detail-error-state { display: flex; flex-direction: column; align-items: center; padding: 220rpx 40rpx; text-align: center; }
	.detail-error-icon { font-size: 80rpx; margin-bottom: 24rpx; }
	.detail-error-title { color: $tm-text-2; font-size: 28rpx; margin-bottom: 28rpx; }
</style>
