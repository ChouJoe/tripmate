<template>
	<view class="page">
		<tm-nav title="旅行详情" align="left" back />

		<!-- 首次加载骨架 -->
		<view v-if="!trip && loading" class="detail-skeleton">
			<tm-skeleton height="282rpx" radius="0" />
			<view class="detail-skeleton-body">
				<view class="sk-member-row">
					<view class="sk-avatars">
						<tm-skeleton v-for="i in 4" :key="i" width="54rpx" height="54rpx" circle />
					</view>
					<tm-skeleton width="240rpx" height="24rpx" radius="8rpx" />
				</view>
				<view class="sk-tab-row">
					<tm-skeleton v-for="i in 3" :key="i" width="96rpx" height="28rpx" radius="8rpx" />
				</view>
				<view class="sk-plan-card" v-for="i in 3" :key="i">
					<view class="sk-plan-head">
						<tm-skeleton width="64rpx" height="28rpx" radius="8rpx" />
						<tm-skeleton width="260rpx" height="34rpx" radius="10rpx" />
					</view>
					<tm-skeleton width="82%" height="24rpx" radius="8rpx" />
					<tm-skeleton width="56%" height="22rpx" radius="8rpx" />
				</view>
			</view>
		</view>

		<!-- 详情加载失败 -->
		<view v-else-if="detailError" class="detail-error-state">
			<text class="detail-error-icon">⚠️</text>
			<text class="detail-error-title">{{ detailError }}</text>
			<tm-button variant="primary" text="重试" @click="loadAll" />
		</view>

		<!-- 封面 Hero -->
		<view class="hero" v-if="trip">
			<image class="hero-cover" :src="coverUrl || DEFAULT_COVER" mode="aspectFill" />
			<view class="hero-scrim"></view>
			<view class="hero-identity">
				<view class="hero-title-wrap">
					<text class="hero-title">{{ trip.name }}</text>
					<text class="hero-sub">{{ tripSubtitle }}</text>
				</view>
				<view v-if="isInitiator" class="hero-settings" @click="goEdit">
					<image class="hero-settings-icon" src="/static/icons/ui/settings.png" mode="aspectFit" />
				</view>
			</view>
		</view>

		<!-- 旅伴 -->
		<view class="members" v-if="trip" @click="goMembers">
			<view class="members-avatars">
				<view
					class="member-avatar"
					v-for="(m, i) in memberSlice.slice(0, 4)"
					:key="m.openid"
					:style="{ marginLeft: i ? '-14rpx' : '0', zIndex: 10 - i }"
				>
					<tm-avatar :src="m.avatar" :name="m.nickname" :label="memberLabel(m.nickname)" :size="46" :bg-color="softColors[i % softColors.length]" soft />
				</view>
			</view>
			<text class="members-text">{{ memberSlice.length }} 位旅伴 · 一起出发</text>
			<image class="members-chevron" src="/static/icons/ui/chevron-right.png" mode="aspectFit" />
		</view>

		<!-- Tab 导航 -->
		<view class="tabs" v-if="trip">
			<view v-for="t in tabs" :key="t.key" class="tab" @click="switchTab(t.key)">
				<text class="tab-label" :class="{ active: activeTab === t.key }">{{ t.label }}</text>
				<view class="tab-indicator" :class="{ active: activeTab === t.key }"></view>
			</view>
		</view>

		<!-- 计划 -->
		<view v-if="trip && activeTab === 'plan'" class="tab-body">
			<!-- 旅途天气（设计稿《天气模块 · 状态与规则》） -->
			<tm-weather-panel :trip-id="tripId" :trip="trip" :active="activeTab === 'plan'" :revision="planRevision" :ended="isSettled" />
			<view v-if="planGroups.length">
				<view class="day-group" v-for="g in planGroups" :key="g.day">
					<view class="day-header">
						<view>
							<view class="day-title">Day {{ g.index }} · {{ g.meta.month }}月{{ g.meta.day }}日</view>
							<view class="day-weekday">{{ g.meta.weekday }}</view>
						</view>
						<view v-if="g.meta.isToday" class="today-pill">今天</view>
					</view>
					<view class="plan-item" v-for="(it, itemIndex) in g.list" :key="it._id">
						<view class="plan-time">{{ fmtTime(it.plan_time) }}</view>
						<view class="plan-track">
							<view class="plan-icon">
								<text v-if="planIconFailed[itineraryType(it).key]" class="plan-icon-emoji">{{ itineraryType(it).icon }}</text>
								<image v-else class="plan-icon-image" :src="itineraryType(it).activeIconSrc" mode="aspectFit" @error="onPlanIconError(itineraryType(it).key)" />
							</view>
							<view v-if="itemIndex < g.list.length - 1" class="plan-connector"></view>
						</view>
						<view class="plan-body">
							<view class="plan-title">{{ it.title }}</view>
							<view v-if="it.location || it.note" class="plan-detail">{{ [it.location, it.note].filter(Boolean).join(' · ') }}</view>
						</view>
						<view v-if="!isSettled" class="plan-more" @click.stop="openPlanActions(it)">···</view>
					</view>
				</view>
			</view>
			<tm-empty
				v-else
				icon="🗓️"
				:title="isSettled ? '这次旅行没有计划记录' : '还没有行程计划'"
				:desc="isSettled ? '旅行已经结束，回看账单和照片吧' : '添加第一站，规划你们的旅途'"
			/>

			<tm-plan-editor
				:show="showPlanModal"
				:trip-id="tripId"
				:trip="trip"
				:editing="planEditing"
				:locked="isSettled"
				@close="closePlanModal"
				@saved="onPlanSaved"
			/>
		</view>

		<!-- 动态 -->
		<view v-if="trip && activeTab === 'feed'" class="tab-body">
			<tm-feed-tab
				:timeline="timeline"
				:loading="loading"
				:is-settled="isSettled"
				@open-expense="goBill"
				@open-photo="goPhoto"
			/>
		</view>

		<!-- 账单 -->
		<tm-bill-tab
			v-if="trip && activeTab === 'bill'"
			:trip-id="tripId"
			:trip="trip"
			:revision="billRevision"
			@open-bill="goBill"
			@settle="goSettle"
		/>

		<!-- 账单固定底部操作 -->
		<view v-if="trip && activeTab === 'bill'" class="bottom-action">
			<tm-button v-if="!isSettled" variant="primary" icon="plus" text="记一笔" @click="goAddBill" />
			<tm-button v-else variant="primary" block text="查看结算记录" @click="goSettle" />
		</view>

		<!-- 底部固定操作（计划 Tab） -->
		<view v-if="trip && activeTab === 'plan'" class="bottom-bar">
			<tm-button v-if="!isSettled" variant="primary" block text="添加计划" @click="openPlanModal" />
			<tm-button v-else variant="primary" block text="查看结算记录" @click="goSettle" />
		</view>

		<!-- 底部固定操作（动态 Tab）：已结清后不再提供拍照和记账入口 -->
		<view v-if="trip && activeTab === 'feed'" class="bottom-bar feed-actions">
			<template v-if="!isSettled">
				<view class="photo-btn" @click="uploadPhotos">
					<image class="photo-btn-icon" src="/static/icons/ui/camera.png" mode="aspectFit" />
					<text>拍照</text>
				</view>
			</template>
			<tm-button v-else variant="primary" block text="查看结算记录" @click="goSettle" />
		</view>

		<view class="page-bottom-space"></view>

		<tm-profile-sheet :show="profileGate.show.value" @saved="profileGate.pass" @skip="profileGate.skip" @close="profileGate.close" />
	</view>
</template>

<script setup>
	import { ref, reactive, computed } from 'vue'
	import { onLoad, onShow, onPullDownRefresh, onUnload } from '@dcloudio/uni-app'
	import { callFun, ensureLogin, resolveFileURL, resolveFileURLs, uploadFile, showLoading, hideLoading } from '@/utils/api.js'
	import { fenToYuanText, fmtTime, AVATAR_SOFT_COLORS, itineraryTypeByKey } from '@/utils/util.js'
	import { buildPlanGroups, planRevisionOf } from '@/utils/plan.js'
	import { useProfileGate } from '@/utils/profile.js'

	const DEFAULT_COVER = '/static/defaultView.png'
	const softColors = AVATAR_SOFT_COLORS
	const tabs = [
		{ key: 'plan', label: '计划' },
		{ key: 'feed', label: '动态' },
		{ key: 'bill', label: '账单' }
	]

	const tripId = ref('')
	const trip = ref(null)
	const detailError = ref('')
	const coverUrl = ref('')
	let loadVersion = 0
	const activeTab = ref('plan')
	const timeline = ref([])
	// 账单数据由 tm-bill-tab 自己分页加载，页面只负责在刷新时打个「版本号」
	const billRevision = ref(0)
	const loading = ref(true)
	const loadedOnce = ref(false)
	let skipNextLoad = false
	const profileGate = useProfileGate()

	// 照片详情删除后，先在本地移除，避免返回动态页时整页刷新造成跳变
	if (typeof uni.$on === 'function') {
		uni.$on('tm:photo-deleted', onPhotoDeleted)
	}
	onUnload(() => {
		if (typeof uni.$off === 'function') {
			uni.$off('tm:photo-deleted', onPhotoDeleted)
		}
	})

	function onPhotoDeleted(payload) {
		if (!payload || !payload.trip_id || payload.trip_id !== tripId.value) return
		const before = timeline.value.length
		timeline.value = timeline.value.filter(
			(e) => !(e.type === 'photo' && e.photo_id === payload.photo_id)
		)
		if (timeline.value.length === before) return
		skipNextLoad = true
		if (trip.value && typeof trip.value.photo_count === 'number') {
			trip.value = { ...trip.value, photo_count: Math.max(0, trip.value.photo_count - 1) }
		}
	}

	const memberSlice = computed(() => trip.value ? (trip.value.member_list || []) : [])
	const isInitiator = computed(() => !!(trip.value && trip.value.my_role === 'initiator'))
	const isSettled = computed(() => !!(trip.value && trip.value.isSettled))
	const myBalanceFen = computed(() => trip.value ? (trip.value.myBalanceFen || 0) : 0)
	const myBalanceLabel = computed(() => {
		const v = myBalanceFen.value
		return v >= 0 ? '你应收 ¥' + fenToYuanText(v) : '你应付 ¥' + fenToYuanText(-v)
	})

	const tripSubtitle = computed(() => {
		if (!trip.value) return ''
		const dest = trip.value.destination || '未填目的地'
		const range = (trip.value.start_date || trip.value.end_date)
			? `${mdText(trip.value.start_date)} — ${mdText(trip.value.end_date)}`
			: ''
		return range ? `${dest} · ${range}` : dest
	})

	function memberLabel(name) {
		const s = String(name || '')
		if (!s) return '?'
		if (/[\u4e00-\u9fa5]/.test(s)) return s.slice(-1)
		return s.charAt(0).toUpperCase()
	}

	function mdText(d) {
		if (!d) return ''
		const s = String(d).trim()
		const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
		if (m) return `${Number(m[2])}.${Number(m[3])}`
		const m2 = s.match(/^(\d{1,2})[-/.](\d{1,2})$/)
		if (m2) return `${Number(m2[1])}.${Number(m2[2])}`
		const dt = new Date(typeof d === 'number' ? d : s.replace(/-/g, '/'))
		if (!isNaN(dt.getTime())) return `${dt.getMonth() + 1}.${dt.getDate()}`
		return s
	}



	const showPlanModal = ref(false)
	// 为空表示新增，否则为待编辑的计划
	const planEditing = ref(null)
	// 计划列表里类型图标加载失败时的 emoji 兜底
	const planIconFailed = reactive({})

	// 行程签名：计划或旅行日期/目的地变化后，天气卡片都必须重新拉取
	const planRevision = computed(() => {
		const t = trip.value || {}
		return [
			planRevisionOf(t.itinerary),
			t.start_date || '',
			t.end_date || '',
			t.destination || ''
		].join('|')
	})

	const planGroups = computed(() => buildPlanGroups(trip.value && trip.value.itinerary))

	onLoad(async (options) => {
		await ensureLogin()
		tripId.value = options.trip_id || ''
		if (options.tab && tabs.some((t) => t.key === options.tab)) {
			activeTab.value = options.tab
		}
		await loadAll()
		loadedOnce.value = true
	})

	// 从「记一笔/账单详情/照片详情/成员管理/结算」返回时刷新（首次进入由 onLoad 负责）
	onShow(() => {
		const deletedPhoto = uni.getStorageSync('tm_deleted_photo')
		if (deletedPhoto && deletedPhoto.trip_id === tripId.value) {
			onPhotoDeleted(deletedPhoto)
			uni.removeStorageSync('tm_deleted_photo')
		}
		const focusTripId = uni.getStorageSync('tm_trip_feed_focus')
		if (focusTripId && focusTripId === tripId.value) {
			activeTab.value = 'feed'
			uni.removeStorageSync('tm_trip_feed_focus')
		}
		const billFocusTripId = uni.getStorageSync('tm_trip_bill_focus')
		if (billFocusTripId && billFocusTripId === tripId.value) {
			activeTab.value = 'bill'
			uni.removeStorageSync('tm_trip_bill_focus')
		}
		if (skipNextLoad) {
			skipNextLoad = false
			return
		}
		if (loadedOnce.value) loadAll()
	})

	onPullDownRefresh(async () => {
		await loadAll()
		uni.stopPullDownRefresh()
	})

	async function loadAll() {
		const version = ++loadVersion
		loading.value = true
		detailError.value = ''
		const res = await callFun('trip', 'detail', { trip_id: tripId.value })
		if (res && version === loadVersion) {
			trip.value = res
			const resolvedCover = await resolveFileURL(res.cover)
			if (version === loadVersion) coverUrl.value = resolvedCover
		}

		if (!res && version === loadVersion) detailError.value = '旅行详情加载失败，请检查网络后重试'
		const tl = await callFun('timeline', 'list', { trip_id: tripId.value })
		// 通知账单组件重新拉第一页（组件自己管理分页状态）
		billRevision.value++
		const entries = (tl && tl.entries) || []
		const urls = await resolveFileURLs(entries.map((entry) => entry.photo || entry.file_id || ''))
		timeline.value = entries.map((entry, index) => ({ ...entry, photo: urls[index] || '' }))
		loading.value = false
	}

	function switchTab(key) {
		activeTab.value = key
	}

	function goPhoto(photoId) {
		uni.navigateTo({ url: '/pages/photo/detail?photo_id=' + photoId + '&trip_id=' + tripId.value })
	}

	function compressAndUpload(file) {
		return new Promise((resolve) => {
			const cloudPath = 'trips/' + tripId.value + '/photos/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg'
			uni.compressImage({
				src: file.tempFilePath,
				quality: 80,
				success: async (r) => {
					const fileID = await uploadFile(r.tempFilePath, cloudPath)
					resolve(fileID)
				},
				fail: async () => {
					const fileID = await uploadFile(file.tempFilePath, cloudPath)
					resolve(fileID)
				}
			})
		})
	}

	function uploadPhotos() {
		if (!tripId.value) return
		if (isSettled.value) {
			uni.showToast({ title: '旅行已结清，无法再上传照片', icon: 'none' })
			return
		}
		uni.chooseMedia({
			count: 9,
			mediaType: ['image'],
			sourceType: ['album', 'camera'],
			success: async (res) => {
				showLoading('上传中…')
				let uploaded = 0
				try {
					for (const f of res.tempFiles) {
						const fileID = await compressAndUpload(f)
						if (!fileID) continue
						const saved = await callFun('photo', 'add', {
							trip_id: tripId.value,
							file_id: fileID,
							shot_at: Date.now(),
							width: f.width || 0,
							height: f.height || 0
						})
						if (saved) uploaded++
					}
					if (uploaded) {
						activeTab.value = 'feed'
						await loadAll()
						uni.showToast({ title: '已分享', icon: 'success' })
					}
				} finally {
					hideLoading()
				}
			}
		})
	}

	function itineraryType(item) {
		return itineraryTypeByKey(item && item.type)
	}

	function onPlanIconError(key) {
		planIconFailed[key || 'other'] = true
	}

	function goAddBill() {
		if (isSettled.value) {
			uni.showToast({ title: '旅行已结清，无法再记账', icon: 'none' })
			return
		}
		profileGate.guard(() => uni.navigateTo({ url: '/pages/bill/add?trip_id=' + tripId.value }))
	}

	function goBill(expId) {
		uni.navigateTo({ url: '/pages/bill/detail?expense_id=' + expId })
	}

	function goEdit() {
		if (!trip.value) return
		if (!isInitiator.value) {
			uni.showToast({ title: '仅发起人可编辑', icon: 'none' })
			return
		}
		uni.navigateTo({ url: '/pages/trip/edit?trip_id=' + tripId.value })
	}

	function goMembers() {
		uni.navigateTo({ url: '/pages/trip/members?trip_id=' + tripId.value })
	}

	function goSettle() {
		uni.navigateTo({ url: '/pages/trip/settle?trip_id=' + tripId.value })
	}

	function openPlanModal() {
		if (isSettled.value) return
		planEditing.value = null
		showPlanModal.value = true
	}

	// 弹层保存成功：关闭并刷新（计划与天气一起更新）
	async function onPlanSaved() {
		showPlanModal.value = false
		planEditing.value = null
		await loadAll()
	}

	function closePlanModal() {
		showPlanModal.value = false
		planEditing.value = null
	}

	function openPlanActions(item) {
		if (isSettled.value) return
		uni.showActionSheet({
			itemList: ['编辑', '删除'],
			success: ({ tapIndex }) => {
				if (tapIndex === 0) editPlan(item)
				if (tapIndex === 1) confirmRemovePlan(item)
			}
		})
	}

	function editPlan(item) {
		planEditing.value = item
		showPlanModal.value = true
	}

	function confirmRemovePlan(item) {
		uni.showModal({
			title: '删除计划',
			content: `确定删除“${item.title}”吗？`,
			confirmColor: '#FF6B6B',
			success: async ({ confirm }) => {
				if (!confirm) return
				const res = await callFun('itinerary', 'remove', { item_id: item._id })
				if (res) {
					await loadAll()
					uni.showToast({ title: '已删除', icon: 'success' })
				}
			}
		})
	}

</script>

<style lang="scss" scoped>
	/* ===== 首次加载骨架 ===== */
	.detail-skeleton-body {
		padding: 22rpx 40rpx 40rpx;
	}

	.sk-member-row {
		display: flex;
		align-items: center;
		gap: 20rpx;
		padding: 12rpx 0 24rpx;
	}

	.sk-avatars {
		display: flex;
		align-items: center;

		.tm-skeleton + .tm-skeleton {
			margin-left: -14rpx;
			border: 4rpx solid #fff;
			box-sizing: content-box;
		}
	}

	.sk-tab-row {
		display: flex;
		justify-content: space-between;
		padding: 16rpx 60rpx 28rpx;
	}

	.sk-plan-card {
		display: flex;
		flex-direction: column;
		gap: 18rpx;
		padding: 28rpx;
		margin-bottom: 24rpx;
		background: #fff;
		border-radius: 24rpx;
	}

	.sk-plan-head {
		display: flex;
		align-items: center;
		gap: 16rpx;
	}

	/* ===== Hero 封面 ===== */
	.hero {
		position: relative;
		width: 100%;
		height: 282rpx;
		overflow: hidden;
	}

	.hero-cover {
		position: absolute;
		left: 0;
		top: 0;
		width: 100%;
		height: 100%;
		background: $tm-primary-soft;
	}

	.hero-scrim {
		position: absolute;
		left: 0;
		top: 0;
		right: 0;
		bottom: 0;
		background: linear-gradient(180deg, rgba(36, 36, 36, 0) 0%, rgba(36, 36, 36, 0.53) 100%);
	}

	.hero-identity {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 20rpx;
		padding: 40rpx;
	}

	.hero-title-wrap {
		display: flex;
		flex-direction: column;
		gap: 8rpx;
		min-width: 0;
	}

	.hero-title {
		font-size: 46rpx;
		font-weight: 700;
		color: #fff;
		line-height: 1.3;
	}

	.hero-sub {
		font-size: 22rpx;
		color: #fff;
		opacity: 0.92;
	}

	.hero-settings {
		width: 40rpx;
		height: 40rpx;
		flex-shrink: 0;
	}

	.hero-settings-icon {
		width: 100%;
		height: 100%;
	}

	/* ===== 旅伴 ===== */
	.members {
		display: flex;
		align-items: center;
		gap: 20rpx;
		padding: 20rpx 40rpx;
	}

	.members-avatars {
		display: flex;
		align-items: center;
	}

	.member-avatar {
		width: 54rpx;
		height: 54rpx;
		border: 4rpx solid #fff;
		border-radius: 50%;
		box-sizing: border-box;
		overflow: hidden;
		background: #fff;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.members-text {
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.members-chevron {
		width: 28rpx;
		height: 28rpx;
	}

	/* ===== Tab 导航 ===== */
	.tabs {
		display: flex;
		justify-content: space-between;
		align-items: stretch;
		height: 96rpx;
		padding: 0 40rpx;
	}

	.tab {
		width: 120rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 16rpx;
	}

	.tab-label {
		font-size: 28rpx;
		color: $tm-text-2;
		line-height: 1;

		&.active {
			color: $tm-primary;
			font-weight: 700;
		}
	}

	.tab-indicator {
		width: 40rpx;
		height: 6rpx;
		border-radius: 6rpx;
		background: transparent;

		&.active {
			background: $tm-primary;
		}
	}

	/* ===== 通用 tab 内容区 ===== */
	.tab-body {
		padding: 32rpx 40rpx;
	}

	.day-title {
		font-size: 40rpx;
		line-height: 1.25;
		font-weight: 700;
		color: $tm-text;
	}

	.day-group {
		margin-bottom: 36rpx;
	}

	.day-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		margin: 8rpx 0 28rpx;
	}

	.day-weekday {
		margin-top: 6rpx;
		font-size: 26rpx;
		line-height: 1.4;
		color: $tm-text-2;
	}

	.today-pill {
		padding: 8rpx 18rpx;
		border-radius: 100rpx;
		background: $tm-primary-soft;
		color: $tm-primary;
		font-size: 24rpx;
		line-height: 1.3;
	}

	.plan-item {
		display: flex;
		align-items: flex-start;
		gap: 20rpx;
		min-height: 112rpx;
		padding: 0 0 28rpx;
		position: relative;
	}

	.plan-track {
		width: 80rpx;
		align-self: stretch;
		position: relative;
		display: flex;
		justify-content: center;
		flex-shrink: 0;
	}

	.plan-icon {
		width: 80rpx;
		height: 80rpx;
		border-radius: 50%;
		background: $tm-primary-soft;
		color: $tm-primary;
		font-size: 32rpx;
		line-height: 80rpx;
		text-align: center;
		z-index: 1;
	}

	.plan-icon-image {
		width: 44rpx;
		height: 44rpx;
		margin-top: 18rpx;
	}

	.plan-icon-emoji {
		font-size: 34rpx;
		line-height: 80rpx;
	}

	.plan-connector {
		position: absolute;
		top: 80rpx;
		bottom: 0;
		width: 2rpx;
		background: $tm-divider;
	}


	.plan-body {
		flex: 1;
		min-width: 0;
		padding-top: 18rpx;
	}

	.plan-more {
		flex-shrink: 0;
		margin-top: 10rpx;
		padding: 16rpx 0;
		color: $tm-text-2;
		font-size: 28rpx;
		line-height: 1;
		letter-spacing: 4rpx;
	}

	.plan-time {
		width: 82rpx;
		padding-top: 20rpx;
		font-size: 28rpx;
		line-height: 1.35;
		color: $tm-text-2;
		flex-shrink: 0;
		text-align: right;
	}

	.plan-title {
		font-size: 32rpx;
		line-height: 1.4;
		font-weight: 500;
		color: $tm-text;
		white-space: normal;
		word-break: break-word;
		overflow-wrap: anywhere;
	}

	.plan-detail {
		margin-top: 6rpx;
		font-size: 26rpx;
		line-height: 1.4;
		color: $tm-text-2;
		white-space: normal;
		word-break: break-word;
		overflow-wrap: anywhere;
	}

	/* 动态底部：拍照 + 记一笔 */
	.feed-actions {
		align-items: stretch;
	}

	.photo-btn {
		width: 100%;
		flex-shrink: 0;
		height: 96rpx;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10rpx;
		background: #FFFFFF;
		border: 1rpx solid $tm-divider;
		border-radius: 24rpx;
		font-size: 28rpx;
		font-weight: 700;
		color: $tm-text;
	}

	.photo-btn-icon {
		width: 36rpx;
		height: 36rpx;
	}

	/* 账单固定底部操作 */
	.bottom-action {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		padding: 20rpx 40rpx calc(16rpx + env(safe-area-inset-bottom));
		background: #fff;
		z-index: 100;
	}

	.mt12 {
		margin-top: 12rpx;
	}

	.mt20 {
		margin-top: 20rpx;
	}

	.mt8 {
		margin-top: 8rpx;
	}

	.detail-error-state { display: flex; flex-direction: column; align-items: center; padding: 220rpx 40rpx; text-align: center; }
	.detail-error-icon { font-size: 80rpx; margin-bottom: 24rpx; }
	.detail-error-title { color: $tm-text-2; font-size: 28rpx; margin-bottom: 28rpx; }
</style>
