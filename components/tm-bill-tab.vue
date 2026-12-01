<template>
	<view class="bill">
		<!-- 首屏骨架 -->
		<template v-if="showSkeleton">
			<view class="bill-summary">
				<view class="bs-head">
					<tm-skeleton width="160rpx" height="24rpx" radius="6rpx" />
					<tm-skeleton width="120rpx" height="22rpx" radius="6rpx" />
				</view>
				<tm-skeleton width="300rpx" height="68rpx" radius="12rpx" />
				<view class="bs-balance">
					<tm-skeleton width="240rpx" height="22rpx" radius="6rpx" />
					<tm-skeleton width="140rpx" height="24rpx" radius="6rpx" />
				</view>
			</view>
			<view class="expense-card" v-for="i in 3" :key="i">
				<tm-skeleton width="68rpx" height="68rpx" circle />
				<view class="skeleton-expense-info">
					<tm-skeleton width="200rpx" height="28rpx" radius="8rpx" />
					<tm-skeleton width="280rpx" height="22rpx" radius="6rpx" />
				</view>
				<tm-skeleton width="120rpx" height="32rpx" radius="8rpx" />
			</view>
		</template>

		<template v-else>
			<!-- 旅行总支出 -->
			<view class="bill-summary">
				<view class="bs-head">
					<text class="bs-label">旅行总支出</text>
					<text class="bs-count">{{ billTotal }} 笔账单</text>
				</view>
				<text class="bs-total">¥{{ fenToYuanText(totalFen) }}</text>
				<view class="bs-balance">
					<view class="bs-figures">
						<text class="bs-per">我的支出 ¥{{ fenToYuanText(mySpendFen) }}</text>
						<text class="bs-per">实际支付 ¥{{ fenToYuanText(myPaidFen) }}</text>
					</view>
					<text class="bs-mine" :class="myBalanceFen >= 0 ? 'is-green' : 'is-coral'">{{ myBalanceLabel }}</text>
				</view>
			</view>

			<!-- 去结算 -->
			<view class="settle-entry" @click="$emit('settle')">
				<text class="settle-hint">{{ isSettled ? '账目已结清，随时回看' : '账目清楚，玩得更轻松' }}</text>
				<view class="settle-btn">
					<text class="settle-text">{{ isSettled ? '查看结算记录' : '去结算' }}</text>
					<image class="settle-icon" src="/static/icons/ui/arrow-up-right.png" mode="aspectFit" />
				</view>
			</view>

			<!-- 筛选 -->
			<view class="filters">
				<view
					v-for="c in filters"
					:key="c.key"
					class="filter-chip"
					:class="{ active: filter === c.key }"
					@click="filter = c.key"
				>{{ c.label }}</view>
			</view>

			<!-- 账单列表 -->
			<view v-if="billList.length" class="expense-list">
				<view class="expense-card" v-for="b in billList" :key="b._id" @click="$emit('openBill', b._id)">
					<view class="expense-icon">
						<text v-if="iconFailed[effCategory(b)]" class="expense-icon-emoji">{{ categoryEmoji(effCategory(b)) }}</text>
						<image
							v-else
							class="expense-icon-img"
							:src="categoryActiveIcon(effCategory(b))"
							mode="aspectFit"
							@error="onIconError(effCategory(b))"
						/>
					</view>
					<view class="expense-info">
						<view class="expense-top">
							<text class="expense-name">{{ b.name }}</text>
							<text class="expense-amount">¥{{ fenToYuanText(b.amount_fen) }}</text>
						</view>
						<text class="expense-sub">{{ b.payer_nickname }}支付 · {{ b.split_count }}人分摊</text>
						<text class="expense-time">{{ fmtDateCN(b.bill_time) }} {{ fmtTime(b.bill_time) }}</text>
					</view>
				</view>
				<view class="expense-more" @click="loadMore">
					<text class="expense-more-text">
						{{ loadingMore ? '加载中…' : (hasMore ? `加载更多（已加载 ${billList.length} / 共 ${billTotal} 笔）` : `共 ${billTotal} 笔`) }}
					</text>
				</view>
			</view>
			<tm-empty
				v-else
				icon="🧾"
				:title="isSettled ? '这次旅行没有账单' : '还没有账单'"
				:desc="isSettled ? '账目已结清，回看其他记录吧' : '点下方记一笔，10 秒完成'"
			/>
		</template>
	</view>
</template>

<script setup>
	import { ref, reactive, computed, watch, onMounted } from 'vue'
	import { callFun } from '@/utils/api.js'
	import { fenToYuanText, fmtDateCN, fmtTime, categoryByKey, guessCategory, CATEGORIES } from '@/utils/util.js'

	const props = defineProps({
		tripId: { type: String, default: '' },
		trip: { type: Object, default: null },
		// 页面在数据刷新后自增，用作重新拉取账单的信号
		revision: { type: [String, Number], default: 0 }
	})
	defineEmits(['openBill', 'settle'])

	const PAGE_SIZE = 30
	const filters = [
		{ key: 'all', label: '全部' },
		{ key: 'mine', label: '我支付的' },
		{ key: 'joined', label: '我参与的' }
	]
	const filter = ref('all')
	const billList = ref([])
	const billTotal = ref(0)
	const hasMore = ref(false)
	const cursor = ref(null)
	const loading = ref(true)
	const loadingMore = ref(false)
	const iconFailed = reactive({})

	const isSettled = computed(() => !!(props.trip && props.trip.isSettled))
	const totalFen = computed(() => (props.trip && props.trip.totalFen) || 0)
	const mySpendFen = computed(() => (props.trip && props.trip.mySpendFen) || 0)
	const myPaidFen = computed(() => (props.trip && props.trip.myPaidFen) || 0)
	const myBalanceFen = computed(() => (props.trip && props.trip.myBalanceFen) || 0)
	const myBalanceLabel = computed(() => {
		const v = myBalanceFen.value
		return v >= 0 ? '你应收 ¥' + fenToYuanText(v) : '你应付 ¥' + fenToYuanText(-v)
	})
	const showSkeleton = computed(() => loading.value && !billList.value.length)

	function effCategory(b) {
		const k = b && b.category
		if (k && CATEGORIES.some((c) => c.key === k)) return k
		return guessCategory(b && b.name)
	}

	function categoryActiveIcon(key) {
		return categoryByKey(key).activeIconSrc
	}

	function categoryEmoji(key) {
		return categoryByKey(key).icon
	}

	function onIconError(key) {
		iconFailed[key || 'other'] = true
	}

	// 同一时刻只允许一个请求，避免切筛选/刷新时并发打接口
	const busy = ref(false)

	async function load(reset = true) {
		if (!props.tripId) return
		if (busy.value) return
		if (!reset && (!hasMore.value || loadingMore.value)) return
		busy.value = true
		if (reset) loading.value = true
		else loadingMore.value = true
		const res = await callFun('expense', 'list', {
			trip_id: props.tripId,
			filter: filter.value,
			page_size: PAGE_SIZE,
			cursor: reset ? null : cursor.value
		})
		if (reset) loading.value = false
		loadingMore.value = false
		busy.value = false
		if (!res) return
		const list = res.list || []
		billList.value = reset ? list : billList.value.concat(list)
		hasMore.value = !!res.has_more
		cursor.value = res.next_cursor || null
		billTotal.value = Number(res.total) || billList.value.length
	}

	function loadMore() {
		if (loadingMore.value || !hasMore.value) return
		load(false)
	}

	onMounted(() => load(true))
	watch(() => props.revision, () => load(true))
	watch(filter, () => load(true))
</script>

<style lang="scss" scoped>
	/* ===== 账单 Tab ===== */
	.bill {
		display: flex;
		flex-direction: column;
		gap: 24rpx;
		padding: 32rpx 40rpx;
	}

	.bill-summary {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
		padding: 32rpx;
		background: $tm-primary-soft;
		border-radius: 32rpx;
	}

	.bs-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.bs-label {
		font-size: 26rpx;
		color: $tm-text-2;
	}

	.bs-count {
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.bs-total {
		font-size: 64rpx;
		font-weight: $tm-font-amount;
		color: $tm-primary;
		line-height: 1.1;
	}

	.bs-balance {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.bs-figures {
		display: flex;
		flex-direction: column;
		gap: 4rpx;
	}

	.bs-per {
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.bs-mine {
		font-size: 26rpx;
		font-weight: 600;
	}

	.bs-mine.is-green {
		color: $tm-green;
	}

	.bs-mine.is-coral {
		color: $tm-coral;
	}

	.settle-entry {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 24rpx 28rpx;
		background: #fff;
		border-radius: 24rpx;
	}

	.settle-hint {
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.settle-btn {
		display: flex;
		align-items: center;
		gap: 8rpx;
	}

	.settle-text {
		font-size: 26rpx;
		font-weight: 600;
		color: $tm-primary;
	}

	.settle-icon {
		width: 26rpx;
		height: 26rpx;
	}

	.filters {
		display: flex;
		gap: 16rpx;
	}

	.filter-chip {
		padding: 10rpx 24rpx;
		border-radius: 100rpx;
		background: #fff;
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.filter-chip.active {
		background: $tm-primary-soft;
		color: $tm-primary;
		font-weight: 600;
	}

	.expense-list {
		display: flex;
		flex-direction: column;
		gap: 20rpx;
	}

	.expense-card {
		display: flex;
		align-items: center;
		gap: 20rpx;
		padding: 24rpx 28rpx;
		background: #fff;
		border-radius: 24rpx;
	}

	.expense-icon {
		width: 68rpx;
		height: 68rpx;
		border-radius: 50%;
		background: $tm-primary-soft;
		display: flex;
		align-items: center;
		justify-content: center;
		flex: none;
	}

	.expense-icon-img {
		width: 40rpx;
		height: 40rpx;
	}

	.expense-icon-emoji {
		font-size: 32rpx;
		line-height: 1;
	}

	.expense-info {
		flex: 1;
		min-width: 0;
	}

	.expense-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16rpx;
	}

	.expense-name {
		font-size: 28rpx;
		font-weight: 600;
		color: $tm-text;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.expense-amount {
		font-size: 28rpx;
		font-weight: 700;
		color: $tm-text;
		flex: none;
	}

	.expense-sub,
	.expense-time {
		margin-top: 6rpx;
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.skeleton-expense-info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 12rpx;
	}

	.expense-more {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 72rpx;
		padding: 0 20rpx;
		border-radius: 20rpx;
		background: $tm-primary-soft;
		text-align: center;
	}

	.expense-more-text {
		font-size: 24rpx;
		font-weight: 600;
		color: $tm-primary;
	}
</style>
