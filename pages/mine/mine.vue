<template>
	<view class="page">
		<view class="status-bar" :style="{ height: statusBarHeight + 'px' }"></view>
		<view v-if="!user" class="profile card skeleton-profile">
			<tm-skeleton width="112rpx" height="112rpx" circle />
			<view class="profile-info">
				<tm-skeleton width="220rpx" height="34rpx" radius="8rpx" />
				<tm-skeleton width="280rpx" height="22rpx" radius="6rpx" />
			</view>
		</view>

		<view v-else class="profile card">
			<button class="avatar-btn" open-type="chooseAvatar" @chooseavatar="onChooseAvatar">
				<image v-if="displayAvatar" class="avatar-img" :src="displayAvatar" mode="aspectFill" />
				<view v-else class="avatar-fallback">
					<uni-icons type="person" size="30" color="#fff" />
				</view>
			</button>
			<view class="profile-info">
				<input
					class="nickname-input"
					type="nickname"
					:value="user ? user.nickname : ''"
					placeholder="点击设置昵称"
					placeholder-class="nickname-placeholder"
					@blur="onNicknameChange"
				/>
				<text class="text-xs text-secondary">点击头像或昵称可修改</text>
			</view>
		</view>

		<!-- 鸽子档案 -->
		<view v-if="pigeonProfile" class="card pigeon-card">
			<view class="pigeon-head">
				<view class="pigeon-badge-wrap">
					<image
						v-if="pigeonProfile.pigeon.badgeKey"
						class="pigeon-badge-img"
						:src="'/static/pigeon/' + pigeonProfile.pigeon.badgeKey + '.png'"
						mode="aspectFit"
					/>
					<view v-else class="pigeon-badge-empty">无</view>
				</view>
				<view class="pigeon-title-wrap">
					<text class="pigeon-name">{{ pigeonProfile.pigeon.titleText }}</text>
					<text class="pigeon-sub">{{ pigeonProfile.pigeon.isNegativeOverride ? '咕咕形态称号' : '守约称号' }}</text>
				</view>
			</view>

			<view class="pigeon-stats">
				<view class="pigeon-stat">
					<text class="pigeon-stat-num">{{ pigeonProfile.self.onTime }}</text>
					<text class="pigeon-stat-label">守约</text>
				</view>
				<view class="pigeon-stat">
					<text class="pigeon-stat-num">{{ pigeonProfile.self.rawFlake }}</text>
					<text class="pigeon-stat-label">咕咕</text>
				</view>
				<view class="pigeon-stat">
					<text class="pigeon-stat-num">{{ pigeonProfile.self.joined }}</text>
					<text class="pigeon-stat-label">参与</text>
				</view>
			</view>

			<view class="pigeon-progress" v-if="pigeonProgress">
				<text>{{ pigeonProgress }}</text>
			</view>
			<view class="pigeon-wash" v-if="pigeonWash">
				<text>{{ pigeonWash }}</text>
			</view>

			<view class="pigeon-history" v-if="pigeonHistory.length">
				<view class="pigeon-history-row" v-for="item in pigeonHistory.slice(0, 4)" :key="item.trip_id">
					<text class="pigeon-history-name">{{ item.trip_name || '未命名旅行' }}</text>
					<text class="pigeon-history-tag" :class="item.outcome">{{ outcomeLabel(item.outcome) }}</text>
				</view>
			</view>
			<text v-else class="pigeon-empty">还没有可展示的旅行记录</text>
		</view>

		<view class="menu card">
			<view class="menu-item flex-between" @click="goTravelStats">
				<text>旅行足迹</text>
				<view class="menu-right">
					<text class="menu-hint">花费与去过的地方</text>
					<uni-icons type="right" size="16" color="#BBB" />
				</view>
			</view>
			<view class="menu-item flex-between" @click="goSettings">
				<text>默认记账设置</text>
				<uni-icons type="right" size="16" color="#BBB" />
			</view>
			<view class="menu-item flex-between" @click="goHelp">
				<text>使用帮助</text>
				<uni-icons type="right" size="16" color="#BBB" />
			</view>
		</view>

		<view class="card privacy">
			<view class="flex-between">
				<text class="text-sm text-secondary">用户协议与隐私</text>
				<view class="flex gap">
					<text class="text-sm text-secondary">服务类目：工具-记账</text>
				</view>
			</view>
		</view>

		<view v-if="isDevEnv" class="card dev-card">
			<view class="dev-title">🧪 开发者调试（仅开发环境显示）</view>
			<view class="dev-sub text-secondary text-xs">mock 云函数需已上传部署</view>
			<view class="dev-actions">
				<view class="dev-btn dev-primary" @click="mockSeed">生成测试数据</view>
				<view class="dev-btn dev-danger" @click="mockCleanup">清理测试数据</view>
			</view>
			<view class="dev-tip text-xs" v-if="lastMockTripId">最近生成的旅行：{{ lastMockTripId }}</view>
		</view>
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onShow } from '@dcloudio/uni-app'
	import { callFun, uploadFile, resolveFileURL, getCachedFileURL, showLoading, hideLoading, ensureLogin } from '@/utils/api.js'
	import { userStore } from '@/store/index.js'
	import { clearMembersCache } from '@/utils/tripCache.js'

	const user = computed(() => userStore.user)
	// 有缓存时同步初始化，避免首帧闪占位图
	const uploadedAvatar = ref(getCachedFileURL(userStore.user && userStore.user.avatar))
	const displayAvatar = computed(() => uploadedAvatar.value || '')
	const statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 20

	// 仅开发环境显示调试入口
	const isDevEnv = (() => {
		try {
			const acc = uni.getAccountInfoSync()
			return !!(acc && acc.miniProgram && acc.miniProgram.envVersion === 'develop')
		} catch (e) {
			return false
		}
	})()
	const lastMockTripId = ref(uni.getStorageSync('tm_mock_trip_id') || '')
	const pigeonProfile = ref(null)

	const pigeonProgress = computed(() => {
		const data = pigeonProfile.value
		if (!data) return ''
		const self = data.self || {}
		if (data.pigeon && data.pigeon.isNegativeOverride) {
			if (self.nextFlakeAt === null || self.nextFlakeAt === undefined) return '已经是最高咕咕形态'
			const left = Number(self.nextFlakeAt) - Number(self.rawFlake || 0)
			return left > 0 ? `再咕 ${left} 次，升级下一档形态` : '即将升级'
		}
		if (self.nextOnTimeAt === null || self.nextOnTimeAt === undefined) return '已经是最高守约称号'
		const left = Number(self.nextOnTimeAt) - Number(self.onTime || 0)
		return left > 0 ? `再守约 ${left} 次，升级下一档称号` : '即将升级'
	})

	const pigeonWash = computed(() => {
		const data = pigeonProfile.value
		if (!data || !data.self) return ''
		const self = data.self
		if (!Number(self.rawFlake)) return ''
		if (Number(self.effectiveStage) === 0) return '咕咕形态已全部洗白'
		const prefix = Number(self.forgiven) > 0 ? `已洗白 ${self.forgiven} 档 · ` : ''
		const need = Number(self.streak) >= 1 ? 1 : 2
		return prefix + `再连续守约 ${need} 次，洗白一档`
	})

	const pigeonHistory = computed(() => (pigeonProfile.value && pigeonProfile.value.history) || [])

	async function loadPigeonProfile() {
		const res = await callFun('trip', 'pigeonProfile', {})
		if (res) pigeonProfile.value = res
	}

	function outcomeLabel(outcome) {
		if (outcome === 'on_time') return '守约'
		if (outcome === 'flake') return '咕咕'
		return '待定'
	}

	async function mockSeed() {
		await ensureLogin()
		if (!userStore.token) {
			uni.showToast({ title: '请先登录', icon: 'none' })
			return
		}
		showLoading('生成中…')
		const res = await callFun('mock', 'seed', { count: 4 })
		hideLoading()
		if (!res) {
			uni.showToast({ title: '请先上传 mock 云函数', icon: 'none' })
			return
		}
		uni.setStorageSync('tm_mock_trip_id', res.trip_id)
		lastMockTripId.value = res.trip_id
		uni.showModal({
			title: '生成成功',
			content: `旅行「${res.trip_name}」已创建\n成员 ${res.member_count} 人 · 账单 ${res.bill_count} 笔\n现在可在「旅行」列表查看`,
			showCancel: false,
			success: () => {}
		})
	}

	async function mockCleanup() {
		const tripId = lastMockTripId.value
		if (!tripId) {
			uni.showToast({ title: '还没有可清理的测试旅行', icon: 'none' })
			return
		}
		uni.showModal({
			title: '清理测试数据',
			content: `将删除旅行及其全部账单/成员/计划/照片，确定吗？`,
			confirmColor: '#FF6B6B',
			success: async (r) => {
				if (!r.confirm) return
				showLoading('清理中…')
				const res = await callFun('mock', 'cleanup', { trip_id: tripId, confirm: true })
				hideLoading()
				if (res) {
					uni.removeStorageSync('tm_mock_trip_id')
					lastMockTripId.value = ''
					uni.showToast({ title: '已清理', icon: 'success' })
				}
			}
		})
	}

		onShow(async () => {
		await ensureLogin()
		const user = userStore.user
		if (!user) return
		loadPigeonProfile()
		const avatarUrl = await resolveFileURL(user.avatar || '')
		if (avatarUrl && avatarUrl !== uploadedAvatar.value) uploadedAvatar.value = avatarUrl
	})

	function onChooseAvatar(e) {
		const temp = e.detail.avatarUrl
		if (!temp) return
		showLoading('上传头像…')
		uni.compressImage({
			src: temp,
			quality: 80,
			success: async (r) => {
				const fileID = await uploadFile(r.tempFilePath, 'avatars/' + userStore.user.openid + '_' + Date.now() + '.jpg')
				finalizeAvatar(fileID)
			},
			fail: async () => {
				const fileID = await uploadFile(temp, 'avatars/' + userStore.user.openid + '_' + Date.now() + '.jpg')
				finalizeAvatar(fileID)
			}
		})
	}

	async function finalizeAvatar(fileID) {
		hideLoading()
		if (!fileID) return
		const res = await callFun('user', 'updateProfile', { avatar: fileID })
		if (res) {
			userStore.set(res)
			clearMembersCache()
			const url = await resolveFileURL(res.avatar || fileID)
			if (url) uploadedAvatar.value = url
		}
	}

	async function onNicknameChange(e) {
		const nickname = (e.detail.value || '').trim()
		if (!nickname || nickname === userStore.user.nickname) return
		const res = await callFun('user', 'updateProfile', { nickname })
		if (res) {
			userStore.set(res)
			clearMembersCache()
		}
	}

	function goTravelStats() {
		uni.navigateTo({ url: '/pages/mine/travel' })
	}

	function goSettings() {
		uni.showToast({ title: 'MVP 暂未开放，默认全员分摊', icon: 'none' })
	}

	function goHelp() {
		uni.showModal({
			title: '使用帮助',
			content: '1. 创建旅行后分享邀请好友\n2. 选付款人、填金额即可 10 秒记账\n3. 结伴结束后来「AA 结算」自动算出最少转账\n4. 照片可关联账单，回忆和账目在一起',
			showCancel: false
		})
	}
</script>

<style lang="scss" scoped>
	.status-bar {
		width: 100%;
	}

	.profile {
		display: flex;
		align-items: center;
		gap: 28rpx;
		margin: 24rpx 32rpx;
	}

	.avatar-btn {
		width: 120rpx;
		height: 120rpx;
		padding: 0;
		border-radius: 50%;
		background: $tm-primary;
		overflow: hidden;
		flex-shrink: 0;
		border: none;

		&::after {
			border: none;
		}
	}

	.avatar-img,
	.avatar-fallback {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.avatar-fallback {
		background: $tm-primary;
	}

	.profile-info {
		flex: 1;
	}

	.skeleton-profile .profile-info {
		display: flex;
		flex-direction: column;
		gap: 14rpx;
	}

	.nickname-input {
		font-size: 36rpx;
		font-weight: 800;
		color: $tm-text;
		height: 60rpx;
	}

	.nickname-placeholder {
		color: #c0bcb6;
		font-weight: 400;
	}

	.menu {
		margin: 0 32rpx 28rpx;
		padding: 8rpx 32rpx;

		.menu-item {
			height: 100rpx;
			border-bottom: 1rpx solid $tm-divider;
			font-size: 30rpx;

			&:last-child {
				border-bottom: none;
			}
		}
	}

	.menu-right {
		display: flex;
		align-items: center;
		gap: 12rpx;
	}

	.menu-hint {
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.privacy {
		margin: 0 32rpx;
	}

	.dev-card {
		margin: 28rpx 32rpx;

		.dev-title {
			font-size: 28rpx;
			font-weight: 700;
		}

		.dev-sub {
			margin-top: 8rpx;
		}

		.dev-actions {
			display: flex;
			gap: 20rpx;
			margin-top: 20rpx;
		}

		.dev-btn {
			flex: 1;
			text-align: center;
			height: 76rpx;
			line-height: 76rpx;
			border-radius: $tm-radius;
			font-size: 28rpx;
			font-weight: 600;
		}

		.dev-primary {
			background: $tm-primary;
			color: #fff;
		}

		.dev-danger {
			background: $tm-bg;
			color: $tm-coral;
			border: 1rpx solid $tm-coral;
			line-height: 74rpx;
		}

		.dev-tip {
			margin-top: 16rpx;
			color: $tm-text-2;
			word-break: break-all;
		}
	}

	.pigeon-card {
		margin-top: 24rpx;
	}

	.pigeon-head {
		display: flex;
		align-items: center;
		gap: 24rpx;
	}

	.pigeon-badge-wrap {
		width: 96rpx;
		height: 96rpx;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.pigeon-badge-img {
		width: 96rpx;
		height: 96rpx;
	}

	.pigeon-badge-empty {
		width: 80rpx;
		height: 80rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 22rpx;
		color: $tm-text-2;
		background: $tm-bg;
		border-radius: 50%;
	}

	.pigeon-title-wrap {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4rpx;
	}

	.pigeon-name {
		font-size: 34rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.pigeon-sub {
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.pigeon-stats {
		margin-top: 24rpx;
		display: flex;
		padding: 20rpx 0;
		background: $tm-bg;
		border-radius: 20rpx;
	}

	.pigeon-stat {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4rpx;
	}

	.pigeon-stat-num {
		font-size: 32rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.pigeon-stat-label {
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.pigeon-progress {
		margin-top: 20rpx;
		padding: 14rpx 20rpx;
		font-size: 22rpx;
		color: $tm-primary;
		background: #fff0e8;
		border-radius: 16rpx;
	}

	.pigeon-wash {
		margin-top: 10rpx;
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.pigeon-history {
		margin-top: 20rpx;
		display: flex;
		flex-direction: column;
		gap: 10rpx;
	}

	.pigeon-history-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16rpx;
	}

	.pigeon-history-name {
		flex: 1;
		min-width: 0;
		font-size: 24rpx;
		color: $tm-text;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.pigeon-history-tag {
		flex-shrink: 0;
		padding: 2rpx 12rpx;
		font-size: 18rpx;
		color: $tm-text-2;
		background: $tm-bg;
		border-radius: 10rpx;

		&.on_time {
			color: $tm-green;
			background: $tm-green-soft;
		}

		&.flake {
			color: $tm-coral;
			background: #ffece6;
		}
	}

	.pigeon-empty {
		display: block;
		margin-top: 20rpx;
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.gap {
		gap: 12rpx;
	}
</style>
