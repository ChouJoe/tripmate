<template>
	<view class="page">
		<tm-nav title="AA 结算" back align="left" />

		<!-- 加载态 -->
		<view v-if="loading" class="container skeleton-settle">
			<view class="hero">
				<tm-skeleton width="360rpx" height="46rpx" radius="10rpx" />
				<tm-skeleton width="300rpx" height="24rpx" radius="6rpx" />
			</view>

			<view class="total-card">
				<tm-skeleton width="160rpx" height="24rpx" radius="6rpx" />
				<tm-skeleton width="300rpx" height="78rpx" radius="12rpx" />
				<tm-skeleton width="360rpx" height="24rpx" radius="6rpx" />
			</view>

			<tm-transfer-list loading />
		</view>

		<!-- 失败态 -->
		<view v-else-if="errorMsg" class="state-box">
			<view class="state-icon">⚠️</view>
			<view class="state-title">{{ errorMsg }}</view>
			<tm-button variant="danger" class="retry-btn" :block="false" text="重试" @click="load" />
		</view>

		<view class="container" v-else-if="settle">
			<view class="hero">
				<text class="hero-title">钱算清，回忆留下。</text>
				<text class="hero-sub" v-if="heroSub">{{ heroSub }}</text>
			</view>

			<!-- 总支出卡 -->
			<view class="total-card">
				<text class="total-label">旅行总支出</text>
				<text class="total-amount">¥{{ fenToYuanText(settle.total_fen) }}</text>
				<view class="total-sub">
					<text class="sub-muted">我的支出 ¥{{ fenToYuanText(settle.my_spend_fen) }} · 实际支付 ¥{{ fenToYuanText(settle.my_paid_fen) }} · </text>
					<text :class="balanceClass">{{ balanceText }}</text>
				</view>
			</view>

			<!-- 已结清态 -->
			<view v-if="settle.is_settled" class="settled-card">
				<text class="settled-title">本次旅行已结清</text>
				<text class="settled-sub">钱算清了，回忆留下了</text>
			</view>

			<!-- 无转账 -->
			<view v-if="!hasTransfers && !settle.is_settled" class="balanced-card">
				<text class="balanced-title">大家已经打平</text>
				<text class="balanced-sub">无需转账，开心收尾吧</text>
			</view>

			<!-- AA 转账明细：结清后继续保留，方便回看 -->
			<tm-transfer-list
				:transfers="settle.transfers || []"
				:is-settled="!!settle.is_settled"
				:pending-count="pendingTransferCount"
				:cleared-count="clearedTransferCount"
				@mark-cleared="markTransferCleared"
			/>

			<view class="info-row">
				<view class="info-icon">i</view>
				<text class="info-text">仅生成结算清单，不提供支付或转账服务。</text>
			</view>
		</view>

		<view class="bottom-bar" v-if="settle">
			<template v-if="settle.is_settled">
				<view class="bottom-link" @click="openHistory">结算记录</view>
				<view class="bottom-link" @click="copyText">复制结算清单</view>
				<view class="bottom-link danger-link" @click="reopen">取消结清</view>
				<tm-button variant="primary" text="查看旅行总结" @click="goSummary" />
			</template>
			<template v-else>
				<text class="bottom-hint">请在线下确认收款后，再手动标记</text>
				<view class="bottom-link" @click="copyText">复制结算清单</view>
				<tm-button
					variant="primary"
					:loading="clearing"
					loading-text="处理中…"
					text="全部标记为已结清"
					:text-size="31"
					@click="markAllCleared"
				/>
			</template>
		</view>

		<tm-settle-history :show="historySheet" :list="historyList" @close="historySheet = false" />
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onLoad, onShareAppMessage } from '@dcloudio/uni-app'
	import { callFun, ensureLogin } from '@/utils/api.js'
	import { fenToYuanText } from '@/utils/util.js'

	const settle = ref(null)
	const clearing = ref(false)
	const loading = ref(true)
	const errorMsg = ref('')
	const historySheet = ref(false)
	const historyList = ref([])
	let trip_id = ''

	const hasTransfers = computed(() => !!(settle.value && settle.value.transfers && settle.value.transfers.length))
	const clearedTransferCount = computed(() => (settle.value && settle.value.transfers || []).filter((t) => t.cleared).length)
	const pendingTransferCount = computed(() => (settle.value && settle.value.transfers || []).filter((t) => !t.cleared).length)

	const heroSub = computed(() => {
		const s = settle.value
		if (!s) return ''
		const parts = []
		const place = [s.trip_name, s.trip_destination].filter(Boolean).join(' · ')
		if (place) parts.push(place)
		if (s.member_count) parts.push(s.member_count + ' 位旅伴')
		return parts.join(' / ')
	})

	const balanceText = computed(() => {
		const b = (settle.value && settle.value.my_balance_fen) || 0
		if (!b) return '已打平'
		return b > 0 ? '你应收 ¥' + fenToYuanText(b) : '你应付 ¥' + fenToYuanText(-b)
	})

	const balanceClass = computed(() => {
		const b = (settle.value && settle.value.my_balance_fen) || 0
		if (b > 0) return 'sub-green'
		if (b < 0) return 'sub-coral'
		return 'sub-muted'
	})

	onLoad(async (options) => {
		trip_id = options.trip_id || ''
		await ensureLogin()
		await load()
	})

	async function load() {
		loading.value = true
		errorMsg.value = ''
		const res = await callFun('settle', 'compute', { trip_id })
		loading.value = false
		if (res) {
			settle.value = res
		} else {
			errorMsg.value = '结算加载失败，请检查网络或稍后重试'
		}
	}

	async function markAllCleared() {
		if (clearing.value) return
		const pending = settle.value && settle.value.transfers ? settle.value.transfers.filter((t) => !t.cleared) : []
		const modal = await new Promise((resolve) => {
			uni.showModal({
				title: '确认全部结清',
				content: `将把 ${pending.length} 笔转账标记为已结清，行程将变为已结束。请确认已在线下收款。`,
				confirmText: '确认结清',
				confirmColor: '#FF6B6B',
				success: resolve
			})
		})
		if (!modal.confirm) return
		clearing.value = true
		const res = await callFun('settle', 'markAllCleared', { trip_id })
		clearing.value = false
		if (res) {
			const r = await callFun('settle', 'compute', { trip_id })
			if (r) settle.value = r
		}
	}

	async function markTransferCleared(transfer) {
		if (clearing.value || !transfer || transfer.cleared) return
		const modal = await new Promise((resolve) => {
			uni.showModal({
				title: '确认转账已完成',
				content: `确认已收到 ${transfer.from_nickname} 转来的 ¥${fenToYuanText(transfer.amount_fen)}？`,
				confirmText: '确认',
				confirmColor: '#FF6B6B',
				success: resolve
			})
		})
		if (!modal.confirm) return
		clearing.value = true
		const res = await callFun('settle', 'markTransferCleared', {
			trip_id,
			item_id: transfer.id,
			from: transfer.from,
			to: transfer.to,
			amount_fen: transfer.amount_fen
		})
		clearing.value = false
		if (res) await load()
	}

	async function reopen() {
		const modal = await new Promise((resolve) => {
			uni.showModal({
				title: '取消结清？',
				content: '取消后可以继续修改账单，修改完成后需要重新结算。',
				confirmText: '取消结清',
				confirmColor: '#FF6B6B',
				success: resolve
			})
		})
		if (!modal.confirm) return
		const res = await callFun('settle', 'reopen', { trip_id })
		if (res) {
			uni.showToast({ title: '已取消结清', icon: 'success' })
			await load()
		}
	}

	async function openHistory() {
		const res = await callFun('settle', 'history', { trip_id })
		if (res) {
			historyList.value = res.settlements || []
			historySheet.value = true
		}
	}

	async function copyText() {
		const res = await callFun('settle', 'copyText', { trip_id })
		if (res && res.text) {
			uni.setClipboardData({ data: res.text })
		}
	}

	onShareAppMessage(() => {
		return {
			title: '旅行 AA 结算清单',
			path: '/pages/index/index'
		}
	})

	function goSummary() {
		uni.navigateTo({ url: '/pages/trip/summary?trip_id=' + trip_id })
	}
</script>

<style lang="scss" scoped>
	.skeleton-settle {
		.hero {
			display: flex;
			flex-direction: column;
			gap: 16rpx;
		}

		.total-card {
			display: flex;
			flex-direction: column;
			gap: 18rpx;
		}

	}

	.state-box {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 160rpx 48rpx;
		text-align: center;

		.state-icon {
			font-size: 90rpx;
			margin-bottom: 24rpx;
		}

		.state-title {
			font-size: 30rpx;
			color: $tm-text-2;
		}

		.retry-btn {
			margin-top: 40rpx;
			width: auto;
			padding: 0 80rpx;
		}
	}

	.container {
		padding: 0 40rpx 220rpx;
	}

	/* Hero */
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
			margin-top: 17rpx;
			font-size: 24rpx;
			line-height: 1.4;
			color: $tm-text-2;
		}
	}

	/* 总支出卡 */
	.total-card {
		margin-top: 28rpx;
		padding: 32rpx 32rpx 39rpx;
		background: #fff0e8;
		border-radius: $tm-radius;

		.total-label {
			display: block;
			font-size: 22rpx;
			color: $tm-text-2;
		}

		.total-amount {
			display: block;
			margin-top: 16rpx;
			font-size: 66rpx;
			font-weight: 500;
			line-height: 1.2;
			color: $tm-primary;
		}

		.total-sub {
			margin-top: 24rpx;
			font-size: 22rpx;
			line-height: 1.2;
			color: $tm-text-2;
		}

		.sub-green {
			color: $tm-green;
		}

		.sub-coral {
			color: $tm-coral;
		}
	}

	/* 已结清 */
	.settled-card {
		margin-top: 24rpx;
		padding: 48rpx 32rpx;
		text-align: center;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;

		.settled-title {
			display: block;
			font-size: 32rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.settled-sub {
			display: block;
			margin-top: 12rpx;
			font-size: 24rpx;
			color: $tm-text-2;
		}
	}

	/* 打平 */
	.balanced-card {
		margin-top: 24rpx;
		padding: 48rpx 32rpx;
		text-align: center;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;

		.balanced-title {
			display: block;
			font-size: 32rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.balanced-sub {
			display: block;
			margin-top: 12rpx;
			font-size: 24rpx;
			color: $tm-text-2;
		}
	}

	/* 区块标题 */
	/* 说明行 */
	.info-row {
		display: flex;
		align-items: center;
		gap: 14rpx;
		margin-top: 28rpx;

		.info-icon {
			display: flex;
			align-items: center;
			justify-content: center;
			width: 26rpx;
			height: 26rpx;
			flex-shrink: 0;
			box-sizing: border-box;
			border: 2rpx solid $tm-text-2;
			border-radius: 50%;
			font-size: 18rpx;
			line-height: 1;
			color: $tm-text-2;
		}

		.info-text {
			font-size: 21rpx;
			line-height: 1.4;
			color: $tm-text-2;
		}
	}

	/* 复制 / 分享（设计稿未含，降级为小字入口） */
	.link-row {
		display: flex;
		justify-content: flex-end;
		margin-top: 24rpx;

		.link {
			padding-left: 40rpx;
			font-size: 21rpx;
			color: $tm-text-2;
		}
	}

	/* 底部固定区：提示 + 主按钮 */
	.bottom-bar {
		flex-direction: column;
		gap: 0;
		padding: 16rpx 40rpx calc(16rpx + env(safe-area-inset-bottom));
		background: $tm-bg;
		box-shadow: none;

		.bottom-hint {
			display: block;
			margin-bottom: 16rpx;
			font-size: 21rpx;
			line-height: 1.4;
			color: $tm-text-2;
			text-align: center;
		}

		.bottom-link {
			margin: 4rpx 0 12rpx;
			font-size: 22rpx;
			line-height: 1.4;
			color: $tm-text-2;
			text-align: center;
		}

		.danger-link {
			color: $tm-coral;
		}
	}

</style>
