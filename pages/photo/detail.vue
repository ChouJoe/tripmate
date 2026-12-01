<template>
	<view class="page">
		<tm-nav title="照片详情" back />

		<view v-if="!photo && loading" class="container skeleton-photo">
			<tm-skeleton height="640rpx" radius="32rpx" />
			<view class="card meta-card">
				<tm-skeleton width="50%" height="30rpx" radius="8rpx" />
				<tm-skeleton width="36%" height="24rpx" radius="6rpx" />
			</view>
		</view>

		<view v-else-if="errorMsg" class="detail-error-state">
			<text class="detail-error-icon">⚠️</text>
			<text class="detail-error-title">{{ errorMsg }}</text>
			<tm-button variant="primary" text="重试" @click="load" />
		</view>

		<view v-else-if="photo" class="container">
			<image class="main-img" :src="displayUrl" mode="aspectFill" />

			<view class="card meta-card">
				<view class="flex-between">
					<view>
						<view>{{ photo.upload_by_nickname }} 上传</view>
						<view class="text-secondary text-sm">{{ fmtDateTime(photo.shot_at) }}</view>
					</view>
				</view>

				<!-- 已关联账单：仅展示，不再提供关联入口 -->
				<template v-if="photo.bill">
					<view class="divider" />
					<view class="linked-bill" @click="goBill(photo.bill._id)">
						<text class="linked-icon">🧾</text>
						<view class="linked-info flex1">
							<view>{{ photo.bill.name }}</view>
							<view class="text-secondary text-xs">{{ categoryByKey(photo.bill.category).icon }} {{ photo.bill.category }}</view>
						</view>
						<text class="amount text-primary">¥{{ fenToYuanText(photo.bill.amount_fen) }}</text>
					</view>
				</template>
			</view>

			<view class="bottom-bar">
				<tm-button variant="gray" block text="查看大图" @click="sharePhoto" />
				<tm-button v-if="photo.can_unlink" variant="gray" block text="解除关联" @click="unlinkBill" />
				<tm-button v-if="photo.can_delete" variant="danger" block text="删除照片" @click="confirmDelete" />
			</view>
		</view>
	</view>
</template>

<script setup>
	import { ref } from 'vue'
	import { onLoad } from '@dcloudio/uni-app'
	import { callFun, resolveFileURL } from '@/utils/api.js'
	import { fenToYuanText, fmtDateTime, categoryByKey } from '@/utils/util.js'

	const photo = ref(null)
	const errorMsg = ref('')
	const displayUrl = ref('')
	const loading = ref(true)
	let loadVersion = 0
	let photo_id = ''
	let trip_id = ''

	onLoad(async (options) => {
		photo_id = options.photo_id || ''
		trip_id = options.trip_id || ''
		await load()
	})

	async function load() {
		const version = ++loadVersion
		errorMsg.value = ''
		const res = await callFun('photo', 'detail', { photo_id })
		if (res && version === loadVersion) {
			photo.value = res
			displayUrl.value = await resolveFileURL(res.file_id)
		}
		if (!res && version === loadVersion) errorMsg.value = '照片加载失败，请重试'
		if (version === loadVersion) loading.value = false
	}

	async function unlinkBill() {
		if (photo.value && photo.value.trip_is_settled) return
		const res = await callFun('photo', 'unlink', { photo_id })
		if (res) await load()
	}

	function confirmDelete() {
		if (photo.value && photo.value.trip_is_settled) return
		uni.showModal({
			title: '删除照片',
			content: '确定删除这张照片吗？',
			confirmColor: '#FF6B6B',
			success: async (r) => {
				if (!r.confirm) return
				const tripId = (photo.value && photo.value.trip_id) || trip_id
				const deletedId = photo_id
				const res = await callFun('photo', 'remove', { photo_id })
				if (res) {
					// 通知动态页立即移除本地照片对象，避免返回后整页刷新造成跳变
					const deletedPayload = { photo_id: deletedId, trip_id: tripId }
					uni.setStorageSync('tm_deleted_photo', deletedPayload)
					try {
						if (typeof uni.$emit === 'function') {
							uni.$emit('tm:photo-deleted', deletedPayload)
						}
					} catch (e) {}
					uni.showToast({ title: '已删除', icon: 'success' })
					backToFeed(tripId)
				}
			}
		})
	}

	// 删除成功后回到该旅行的「动态」页；若旅行动态页不在栈中则直接跳转
	function backToFeed(tripId) {
		if (!tripId) {
			uni.navigateBack({
				fail: () => uni.switchTab({ url: '/pages/index/index' })
			})
			return
		}
		uni.setStorageSync('tm_trip_feed_focus', tripId)
		const pages = getCurrentPages()
		let delta = 0
		for (let i = pages.length - 2; i >= 0; i--) {
			const page = pages[i]
			const route = String(page.route || '').replace(/^\//, '')
			if (route !== 'pages/trip/detail') continue
			const pageTripId = page.options && page.options.trip_id
			if (pageTripId && pageTripId !== tripId) continue
			delta = pages.length - 1 - i
			break
		}
		if (delta > 0) {
			uni.navigateBack({
				delta,
				fail: () => {
					uni.redirectTo({ url: '/pages/trip/detail?trip_id=' + tripId + '&tab=feed' })
				}
			})
		} else {
			uni.redirectTo({ url: '/pages/trip/detail?trip_id=' + tripId + '&tab=feed' })
		}
	}

	function sharePhoto() {
		if (displayUrl.value) uni.previewImage({ urls: [displayUrl.value], current: displayUrl.value })
	}

	function goBill(billId) {
		uni.navigateTo({ url: '/pages/bill/detail?expense_id=' + billId })
	}
</script>

<style lang="scss" scoped>
	.main-img {
		width: 100%;
		height: 640rpx;
		border-radius: $tm-radius-xl;
		background: #f0ece7;
	}

	.skeleton-photo .meta-card {
		display: flex;
		flex-direction: column;
		gap: 14rpx;
	}

	.meta-card {
		margin-top: 24rpx;
	}

	.linked-bill {
		display: flex;
		align-items: center;
		gap: 16rpx;

		.linked-icon {
			font-size: 44rpx;
		}
	}

	.detail-error-state { display: flex; flex-direction: column; align-items: center; padding: 220rpx 40rpx; text-align: center; }
	.detail-error-icon { font-size: 80rpx; margin-bottom: 24rpx; }
	.detail-error-title { color: $tm-text-2; font-size: 28rpx; margin-bottom: 28rpx; }
</style>
