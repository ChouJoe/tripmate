<template>
	<view class="page">
		<tm-nav title="同行旅伴" back align="left" />

		<view class="container">
			<view class="hero">
				<text class="hero-title">好风景，一起看。</text>
				<tm-skeleton v-if="!loaded" class="skeleton-hero-sub" width="300rpx" height="24rpx" radius="8rpx" />
				<text class="hero-sub" v-else-if="heroSub">{{ heroSub }}</text>
			</view>

			<view v-if="!loaded" class="invite-card skeleton-invite">
				<view class="skeleton-invite-info">
					<tm-skeleton width="140rpx" height="22rpx" radius="6rpx" />
					<tm-skeleton width="260rpx" height="46rpx" radius="10rpx" />
				</view>
				<tm-skeleton width="96rpx" height="56rpx" radius="28rpx" />
			</view>

			<view v-else-if="inviteCode" class="invite-card">
				<view>
					<text class="invite-label">旅行邀请码</text>
					<text class="invite-code" selectable>{{ inviteCode }}</text>
				</view>
				<view class="copy-btn" @tap="copyInviteCode">复制</view>
			</view>

			<!-- 发起人：确认到场 -->
			<view v-if="attendancePending" class="attendance-card">
				<view class="attendance-head">
					<text class="attendance-title">确认到场名单</text>
					<text v-if="attendanceDeadlineText" class="attendance-deadline">{{ attendanceDeadlineText }}</text>
				</view>
				<text class="attendance-desc">未勾选的成员会记为咕咕；超时未处理则默认全员守约。</text>
				<view class="attendance-list">
					<view class="attendance-row" v-for="m in attendanceCandidates" :key="m.openid" @click="toggleAttendance(m.openid)">
						<tm-avatar :src="m.avatar" :name="m.nickname" :size="56" soft />
						<text class="attendance-name">{{ m.nickname }}</text>
						<view class="attendance-check" :class="{ checked: attendanceDraft.includes(m.openid) }">
							<image
								v-if="attendanceDraft.includes(m.openid)"
								class="attendance-check-icon"
								src="/static/icons/ui/check.png"
								mode="aspectFit"
							/>
						</view>
					</view>
				</view>
				<view class="attendance-submit" @click="submitAttendance">
					确认到场（{{ attendanceDraft.length }}/{{ attendanceCandidates.length }}）
				</view>
			</view>

			<view v-if="!loaded" class="member-card skeleton-member-card">
				<view class="skeleton-member-row" v-for="i in 3" :key="i">
					<tm-skeleton width="80rpx" height="80rpx" circle />
					<tm-skeleton width="180rpx" height="28rpx" radius="8rpx" />
					<tm-skeleton width="80rpx" height="36rpx" radius="10rpx" />
				</view>
			</view>

			<view v-else-if="members.length" class="member-card">
				<view class="member-item" v-for="(m, i) in members" :key="m.openid">
					<view v-if="i > 0" class="row-divider"></view>
					<view class="member-row">
						<tm-avatar
							class="member-avatar"
							:src="m.avatar"
							:name="m.nickname"
							:bg-color="softColors[i % softColors.length]"
							:badge-key="m.pigeon && m.pigeon.badgeKey"
							soft
							:size="80"
						/>
						<text class="member-name">{{ m.nickname }}</text>
						<text class="role-tag" :class="{ initiator: m.role === 'initiator' }">{{ roleLabel(m) }}</text>
						<text v-if="memberTitle(m)" class="pigeon-title" :class="{ negative: m.pigeon.isNegativeOverride }">{{ memberTitle(m) }}</text>
						<view v-if="canRequestQuit(m)" class="quit-btn" @click="requestQuit(m)">
							<image class="quit-icon" src="/static/icons/ui/pigeon.png" mode="aspectFit" />
							<text>咕咕</text>
						</view>
						<text v-else-if="selfQuitPending(m)" class="quit-tag">咕咕申请中</text>
						<text v-if="canReviewQuit(m)" class="quit-tag">申请咕咕</text>
						<view v-if="canRemove(m) && !canReviewQuit(m)" class="remove-btn" @click="removeMember(m)">移除</view>
					</view>
					<view v-if="canReviewQuit(m)" class="quit-review-row">
						<text class="quit-review-hint">同意后 TA 将退出本次旅行，历史账单仍会保留</text>
						<view class="review-btn reject" @click="reviewQuit(m, 'reject')">拒绝</view>
						<view class="review-btn approve" @click="reviewQuit(m, 'approve')">同意</view>
					</view>
				</view>
			</view>

			<view v-else-if="loaded && loadError" class="empty-box">
				<text class="text-secondary text-sm">{{ loadError }}</text>
			</view>

			<view v-else-if="loaded" class="empty-box">
				<text class="text-secondary text-sm">还没有成员</text>
			</view>

			<!-- 发起人管理 -->
			<view v-if="isInitiator && loaded" class="manage-card">
				<text class="manage-title">发起人管理</text>
				<text class="manage-desc">退出会记一次咕咕，并由其他成员接任发起人。</text>
				<view class="manage-actions">
					<view class="manage-btn" @click="openTransfer">转让发起人</view>
					<view class="manage-btn danger" @click="confirmLeave">退出旅行</view>
				</view>
			</view>

			<text v-if="members.length" class="note">成员有未结清账目时，请先完成结算再移除，以免遗漏旅途中的共同花销。</text>
		</view>

		<view class="bottom-bar">
			<tm-button variant="primary" text="邀请成员" :text-size="31" open-type="share" />
		</view>

		<tm-member-picker
			v-if="transferSheet"
			:show="transferSheet"
			title="转让发起人"
			:members="transferCandidates"
			:model-value="''"
			:multiple="false"
			empty-message="请选择一位成员"
			@confirm="onTransferConfirm"
			@close="transferSheet = false"
		/>
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onLoad, onShow, onShareAppMessage } from '@dcloudio/uni-app'
	import { callFun } from '@/utils/api.js'
	import { getMembersCache, setMembersCache, invalidateMembersCache } from '@/utils/tripCache.js'
	import { AVATAR_SOFT_COLORS, fmtDateTime } from '@/utils/util.js'

	const softColors = AVATAR_SOFT_COLORS
	const members = ref([])
	const tripName = ref('')
	const tripDestination = ref('')
	const tripStartDate = ref('')
	const tripStartAt = ref(0)
	const attendanceDeadline = ref(0)
	const pigeonEvaluatedAt = ref(0)
	const pigeonSupported = ref(false)
	const attendanceDraft = ref([])
	let attendanceTouched = false
	const transferSheet = ref(false)
	const transferCandidates = ref([])
	const inviteCode = ref('')
	const loadError = ref('')
	const loaded = ref(false)
	let trip_id = ''

	const isInitiator = computed(() => members.value.some(m => m.is_me && m.role === 'initiator'))

	const attendanceCandidates = computed(() =>
		members.value.filter(m =>
			!m.is_me && (!tripStartAt.value || !m.joined_at || Number(m.joined_at) <= tripStartAt.value)
		)
	)

	const attendancePending = computed(() =>
		isInitiator.value &&
		pigeonSupported.value &&
		tripStartAt.value > 0 &&
		!Number(pigeonEvaluatedAt.value) &&
		Date.now() >= tripStartAt.value &&
		attendanceCandidates.value.length > 0
	)

	const attendanceDeadlineText = computed(() =>
		attendanceDeadline.value ? '请于 ' + fmtDateTime(attendanceDeadline.value) + ' 前确认' : ''
	)

	const heroSub = computed(() => {
		const parts = [tripName.value, tripDestination.value].filter(Boolean)
		if (members.value.length) parts.push(members.value.length + ' 人')
		return parts.join(' · ')
	})

	// 北京时间（YYYY-MM-DD），与云端咕咕校验保持一致
	function beijingToday() {
		return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
	}
	const tripStarted = computed(() => {
		const s = String(tripStartDate.value || '').trim()
		return /^\d{4}-\d{2}-\d{2}$/.test(s) && beijingToday() > s
	})

	onLoad(async (options) => {
		trip_id = options.trip_id || ''
		try {
			await load()
		} catch (e) {
			console.error('[members] 页面加载异常', e)
			loadError.value = '页面加载失败，请重试'
			loaded.value = true
		}
	})

	// 返回页面时刷新，及时同步咕咕申请的处理结果
	let firstShow = true
	onShow(async () => {
		if (firstShow) {
			firstShow = false
			return
		}
		if (trip_id) await load()
	})

	function applyMembers(data) {
		const raw = Array.isArray(data.list) ? data.list : []
		members.value = raw.filter(m => m.openid !== undefined && m.openid !== null)
		tripName.value = data.trip_name || ''
		tripDestination.value = data.trip_destination || ''
		tripStartDate.value = data.trip_start_date || ''
		tripStartAt.value = Number(data.trip_start_at) || 0
		attendanceDeadline.value = Number(data.attendance_deadline) || 0
		pigeonEvaluatedAt.value = Number(data.pigeon_evaluated_at) || 0
		pigeonSupported.value = !!data.pigeon_supported
		inviteCode.value = String(data.code || '').trim().toUpperCase()
		syncAttendanceDraft()
		loaded.value = true
	}

	function syncAttendanceDraft() {
		const candidateIds = attendanceCandidates.value.map(m => m.openid)
		if (attendanceTouched) {
			attendanceDraft.value = attendanceDraft.value.filter(openid => candidateIds.includes(openid))
			return
		}
		attendanceDraft.value = candidateIds
	}

	async function load() {
		loadError.value = ''
		// 先用缓存渲染，避免成员头像闪烁
		const cached = getMembersCache(trip_id)
		if (cached) applyMembers(cached)

		const res = await callFun('trip', 'members', { trip_id })
		if (!res) {
			if (!cached) {
				loadError.value = '加载失败，请确认你是该旅行成员后重试'
				loaded.value = true
			}
			return
		}
		const data = Array.isArray(res)
			? { list: res, trip_name: '', trip_destination: '', trip_start_date: '', trip_start_at: 0, attendance_deadline: 0, pigeon_evaluated_at: 0, pigeon_supported: false, code: '' }
			: {
				list: res.list || [],
				trip_name: res.trip_name || '',
				trip_destination: res.trip_destination || '',
				trip_start_date: res.trip_start_date || '',
				trip_start_at: res.trip_start_at || 0,
				attendance_deadline: res.attendance_deadline || 0,
				pigeon_evaluated_at: res.pigeon_evaluated_at || 0,
				pigeon_supported: !!res.pigeon_supported,
				code: res.code || ''
			}
		setMembersCache(trip_id, data)
		applyMembers(data)
	}

	function copyInviteCode() {
		const code = String(inviteCode.value || '').trim()
		if (!code) {
			uni.showToast({ title: '邀请码为空，请刷新重试', icon: 'none' })
			return
		}

		let finished = false
		const success = () => {
			if (finished) return
			finished = true
			uni.showToast({ title: '邀请码已复制', icon: 'success' })
		}
		const fail = (err) => {
			console.warn('[members] 复制邀请码失败', err && (err.errMsg || err.message || err))
			if (typeof wx !== 'undefined' && wx && typeof wx.setClipboardData === 'function') {
				wx.setClipboardData({ data: code, success, fail: showCopyFailure })
			} else {
				showCopyFailure()
			}
		}
		const showCopyFailure = () => {
			if (finished) return
			finished = true
			uni.showToast({ title: '复制失败，请长按邀请码复制', icon: 'none' })
		}

		try {
			if (typeof uni !== 'undefined' && typeof uni.setClipboardData === 'function') {
				uni.setClipboardData({ data: code, success, fail })
			} else {
				fail(new Error('uni clipboard api unavailable'))
			}
		} catch (e) {
			fail(e)
		}
	}

	function roleLabel(m) {
		if (m.role === 'initiator') return '发起人'
		if (m.is_me) return '我'
		return '成员'
	}

	function memberTitle(m) {
		const title = m.pigeon && m.pigeon.titleText
		return title && title !== '待出发' ? title : ''
	}

	function canRemove(m) {
		return isInitiator.value && !m.is_me && m.role !== 'initiator'
	}

	// 咕咕：仅本人、非发起人、旅行未开始、且没有待处理申请时显示
	function canRequestQuit(m) {
		return m.is_me && m.role !== 'initiator' && !tripStarted.value && !(Number(m.quit_requested_at) > 0)
	}

	function selfQuitPending(m) {
		return m.is_me && m.role !== 'initiator' && Number(m.quit_requested_at) > 0
	}

	// 发起人处理他人的咕咕申请
	function canReviewQuit(m) {
		return isInitiator.value && !m.is_me && m.role !== 'initiator' && Number(m.quit_requested_at) > 0
	}

	function requestQuit(m) {
		uni.showModal({
			title: '确认咕咕？',
			content: '发起咕咕申请后，需要旅行发起人同意才能退出。历史账单仍会保留。',
			confirmText: '发起申请',
			confirmColor: '#FF8A5B',
			success: async (r) => {
				if (!r.confirm) return
				const res = await callFun('trip', 'requestQuit', { trip_id })
				if (!res) return
				invalidateMembersCache(trip_id)
				await load()
				uni.showToast({ title: '已提交咕咕申请', icon: 'success' })
			}
		})
	}

	function reviewQuit(m, decision) {
		const approve = decision === 'approve'
		uni.showModal({
			title: approve ? '同意咕咕' : '拒绝咕咕',
			content: approve
				? '确定让 ' + m.nickname + ' 退出本次旅行吗？'
				: '确定拒绝 ' + m.nickname + ' 的咕咕申请吗？',
			confirmText: approve ? '同意' : '拒绝',
			confirmColor: approve ? '#FF8A5B' : '#FF6B6B',
			success: async (r) => {
				if (!r.confirm) return
				const res = await callFun('trip', 'quitReview', {
					trip_id,
					target_openid: m.openid,
					decision
				})
				if (!res) return
				invalidateMembersCache(trip_id)
				await load()
				uni.showToast({ title: approve ? '已同意咕咕' : '已拒绝咕咕', icon: 'success' })
			}
		})
	}

	function removeMember(m) {
		uni.showModal({
			title: '移除成员',
			content: '确定移除 ' + m.nickname + ' 吗？',
			confirmColor: '#FF6B6B',
			success: async (r) => {
				if (!r.confirm) return
				const res = await callFun('trip', 'removeMember', {
					trip_id,
					target_openid: m.openid
				})
				if (res) {
					invalidateMembersCache(trip_id)
					await load()
					uni.showToast({ title: '已移除', icon: 'success' })
				}
			}
		})
	}

	function toggleAttendance(openid) {
		attendanceTouched = true
		const list = [...attendanceDraft.value]
		const index = list.indexOf(openid)
		if (index > -1) list.splice(index, 1)
		else list.push(openid)
		attendanceDraft.value = list
	}

	async function submitAttendance() {
		const res = await callFun('trip', 'confirmAttendance', {
			trip_id,
			present_openids: [...attendanceDraft.value]
		})
		if (!res) return
		attendanceTouched = false
		invalidateMembersCache(trip_id)
		await load()
		uni.showToast({ title: '到场名单已确认', icon: 'success' })
	}

	function openTransfer() {
		const list = members.value.filter(m =>
			!m.is_me && m.role !== 'initiator' && !(Number(m.quit_requested_at) > 0)
		)
		if (!list.length) {
			uni.showToast({ title: '暂无可转让成员', icon: 'none' })
			return
		}
		transferCandidates.value = list
		transferSheet.value = true
	}

	async function onTransferConfirm(openid) {
		transferSheet.value = false
		const res = await callFun('trip', 'transferInitiator', {
			trip_id,
			target_openid: openid
		})
		if (!res) return
		invalidateMembersCache(trip_id)
		await load()
		uni.showToast({ title: '已转让发起人', icon: 'success' })
	}

	function confirmLeave() {
		uni.showModal({
			title: '退出旅行',
			content: '退出会记一次咕咕，并由其他成员接任发起人。确定退出吗？',
			confirmColor: '#FF6B6B',
			success: async (r) => {
				if (!r.confirm) return
				const res = await callFun('trip', 'leaveTrip', { trip_id })
				if (!res) return
				invalidateMembersCache(trip_id)
				uni.showToast({ title: '已退出旅行', icon: 'success' })
				setTimeout(() => uni.reLaunch({ url: '/pages/index/index' }), 500)
			}
		})
	}

	onShareAppMessage(() => {
		const user = uni.getStorageSync('tm_user') || {}
		return {
			title: '一起旅行吗？快来加入我的旅程',
			path: '/pages/trip/join?trip_id=' + trip_id + '&inviter=' + (user.openid || '')
		}
	})
</script>

<style lang="scss" scoped>
	.container {
		padding: 0 40rpx 240rpx;
	}

	/* Hero */
	.skeleton-hero-sub {
		margin-top: 18rpx;
	}

	.hero {
		padding-top: 36rpx;

		.hero-title {
			display: block;
			font-size: 50rpx;
			font-weight: 700;
			line-height: 1.2;
			color: $tm-text;
		}

		.hero-sub {
			display: block;
			margin-top: 18rpx;
			font-size: 24rpx;
			line-height: 1.4;
			color: $tm-text-2;
		}
	}

	.invite-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 32rpx;
		padding: 24rpx 28rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;
	}

	.skeleton-invite-info {
		display: flex;
		flex-direction: column;
		gap: 12rpx;
	}

	.skeleton-member-card {
		padding: 0 32rpx;
	}

	.skeleton-member-row {
		display: flex;
		align-items: center;
		gap: 24rpx;
		min-height: 146rpx;

		.tm-skeleton:nth-child(3) {
			margin-left: auto;
		}
	}

	.invite-label {
		display: block;
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.invite-code {
		display: block;
		margin-top: 6rpx;
		font-size: 38rpx;
		font-weight: 700;
		letter-spacing: 6rpx;
		color: $tm-text;
	}

	.copy-btn {
		padding: 12rpx 24rpx;
		font-size: 24rpx;
		color: $tm-primary;
		border: 1rpx solid $tm-primary;
		border-radius: 30rpx;
	}

	/* 成员卡 */
	/* 到场确认 / 发起人管理 */
	.attendance-card,
	.manage-card {
		margin-top: 32rpx;
		padding: 28rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;
		text-align: left;
	}

	.attendance-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12rpx;
	}

	.attendance-title {
		font-size: 28rpx;
		font-weight: 600;
		color: $tm-text;
	}

	.attendance-deadline {
		flex-shrink: 0;
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.attendance-desc {
		display: block;
		margin-top: 8rpx;
		font-size: 22rpx;
		line-height: 1.5;
		color: $tm-text-2;
	}

	.attendance-list {
		margin-top: 16rpx;
		display: flex;
		flex-direction: column;
	}

	.attendance-row {
		display: flex;
		align-items: center;
		gap: 16rpx;
		padding: 12rpx 0;
	}

	.attendance-name {
		flex: 1;
		min-width: 0;
		font-size: 26rpx;
		color: $tm-text;
	}

	.attendance-check {
		width: 40rpx;
		height: 40rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		border: 2rpx solid $tm-divider;
		border-radius: 50%;
		box-sizing: border-box;

		&.checked {
			background: $tm-primary;
			border-color: $tm-primary;
		}
	}

	.attendance-check-icon {
		width: 24rpx;
		height: 24rpx;
	}

	.attendance-submit {
		margin-top: 20rpx;
		height: 72rpx;
		line-height: 72rpx;
		text-align: center;
		font-size: 26rpx;
		color: #fff;
		background: $tm-primary;
		border-radius: 36rpx;
	}

	.manage-title {
		display: block;
		font-size: 28rpx;
		font-weight: 600;
		color: $tm-text;
	}

	.manage-desc {
		display: block;
		margin-top: 8rpx;
		font-size: 22rpx;
		line-height: 1.5;
		color: $tm-text-2;
	}

	.manage-actions {
		margin-top: 20rpx;
		display: flex;
		gap: 20rpx;
	}

	.manage-btn {
		flex: 1;
		height: 72rpx;
		line-height: 72rpx;
		text-align: center;
		font-size: 24rpx;
		color: $tm-primary;
		border: 1rpx solid $tm-primary;
		border-radius: 36rpx;

		&.danger {
			color: $tm-coral;
			border-color: $tm-coral;
		}
	}

	.member-card {
		margin-top: 38rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;
	}

	.member-item {
		position: relative;
	}

	.row-divider {
		position: absolute;
		left: 32rpx;
		right: 32rpx;
		top: 0;
		height: 2rpx;
		background: $tm-divider;
	}

	.member-row {
		display: flex;
		align-items: center;
		min-height: 146rpx;
		padding: 0 32rpx;

		.member-avatar {
			margin-right: 24rpx;
		}

		.member-name {
			font-size: 28rpx;
			font-weight: 600;
			color: $tm-text;
			max-width: 300rpx;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		.role-tag {
			margin-left: 12rpx;
			height: 46rpx;
			line-height: 46rpx;
			padding: 0 20rpx;
			font-size: 18rpx;
			border-radius: 12rpx;
			background: $tm-divider;
			color: $tm-text-2;

			&.initiator {
				background: #fff0e8;
				color: $tm-primary;
			}
		}

		.remove-btn {
			margin-left: auto;
			font-size: 22rpx;
			color: $tm-coral;
			border: 1rpx solid $tm-coral;
			padding: 6rpx 20rpx;
			border-radius: 30rpx;
		}
	}

	/* 咕咕 */
	.pigeon-title {
		flex-shrink: 0;
		max-width: 160rpx;
		height: 40rpx;
		line-height: 40rpx;
		margin-left: 8rpx;
		padding: 0 12rpx;
		font-size: 18rpx;
		color: $tm-primary;
		background: #fff0e8;
		border-radius: 10rpx;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;

		&.negative {
			color: $tm-coral;
			background: #ffece6;
		}
	}

	.quit-btn {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 6rpx;
		padding: 6rpx 20rpx;
		font-size: 22rpx;
		color: $tm-primary;
		border: 1rpx solid $tm-primary;
		border-radius: 30rpx;
	}

	.quit-icon {
		width: 34rpx;
		height: 34rpx;
	}

	.quit-tag {
		margin-left: auto;
		padding: 6rpx 16rpx;
		font-size: 20rpx;
		color: $tm-text-2;
		background: $tm-divider;
		border-radius: 24rpx;
	}

	.quit-review-row {
		display: flex;
		align-items: center;
		gap: 14rpx;
		padding: 0 32rpx 24rpx;
	}

	.quit-review-hint {
		flex: 1;
		min-width: 0;
		font-size: 20rpx;
		line-height: 1.4;
		color: $tm-text-2;
	}

	.review-btn {
		flex-shrink: 0;
		padding: 8rpx 24rpx;
		font-size: 22rpx;
		border: 1rpx solid $tm-divider;
		border-radius: 30rpx;
		color: $tm-text-2;

		&.approve {
			color: $tm-primary;
			border-color: $tm-primary;
		}
	}

	.empty-box {
		margin-top: 38rpx;
		padding: 100rpx 0;
		text-align: center;
	}

	.note {
		display: block;
		margin-top: 40rpx;
		font-size: 22rpx;
		line-height: 1.45;
		color: $tm-text-2;
	}

	/* 底部固定邀请按钮 */
	.bottom-bar {
		padding: 16rpx 40rpx calc(16rpx + env(safe-area-inset-bottom));
		background: $tm-bg;
		box-shadow: none;
	}
</style>
