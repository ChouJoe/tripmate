<template>
	<tm-sheet
		v-if="show"
		:show="show"
		title="分摊方式"
		subtitle="按实际花销分配，每个人都明明白白。"
		@close="$emit('close')"
	>
		<view class="split-selector">
			<view class="split-tabs">
				<view class="split-tab" :class="{ active: draftMode === 'average' }" @click="setMode('average')">平均分摊</view>
				<view class="split-tab" :class="{ active: draftMode === 'shares' }" @click="setMode('shares')">按份额分摊</view>
				<view class="split-tab" :class="{ active: draftMode === 'custom' }" @click="setMode('custom')">自定义金额</view>
			</view>

			<view class="split-row" v-for="m in members" :key="m.openid">
				<tm-avatar :src="m.avatar" :name="m.nickname" :size="64" soft :bg-color="softColorFor(m.openid)" />
				<view class="split-main">
					<text class="split-name">{{ m.nickname }}</text>
					<text v-if="draftMode === 'shares'" class="split-preview">
						{{ draftCounts[m.openid] || 0 }} 份 · 约 ¥{{ fenToYuanText(sharePreview[m.openid] || 0) }}
					</text>
				</view>
				<view v-if="draftMode === 'average'" class="split-amount">¥{{ fenToYuanText(averageShares[m.openid] || 0) }}</view>
				<view v-else-if="draftMode === 'custom'" class="split-input">
					<text class="split-yen">¥</text>
					<input
						class="split-input-inner"
						type="digit"
						:value="draftValues[m.openid] !== undefined ? draftValues[m.openid] : ''"
						placeholder="0.00"
						placeholder-class="split-ph"
						@input="onInput(m.openid, $event)"
					/>
				</view>
				<view v-else class="share-stepper">
					<view class="step-btn" :class="{ disabled: (draftCounts[m.openid] || 0) <= 0 }" @click="stepCount(m.openid, -1)">−</view>
					<text class="step-count">{{ draftCounts[m.openid] || 0 }}</text>
					<view class="step-btn" :class="{ disabled: (draftCounts[m.openid] || 0) >= MAX_SHARE_COUNT }" @click="stepCount(m.openid, 1)">+</view>
				</view>
			</view>

			<view class="split-total" v-if="draftMode === 'shares'">
				<text>共 {{ totalShareCount }} 份 · 合计 ¥{{ fenToYuanText(totalShareCount > 0 ? totalFen : 0) }}</text>
				<text :class="totalShareCount > 0 ? 'split-ok' : 'split-warn'">
					{{ totalShareCount > 0 ? '按份额分配 ✓' : '请分配份额' }}
				</text>
			</view>
			<view class="split-total" v-else>
				<text>已分配 ¥{{ fenToYuanText(allocatedFen) }} / ¥{{ fenToYuanText(totalFen) }}</text>
				<text :class="allocatedFen === totalFen ? 'split-ok' : 'split-warn'">
					{{ allocatedFen === totalFen ? '金额一致 ✓' : '待补齐 ¥' + fenToYuanText(Math.abs(totalFen - allocatedFen)) }}
				</text>
			</view>
		</view>

		<tm-button text="确认分摊" @click="confirm" />
	</tm-sheet>
</template>

<script setup>
	import { ref, computed, watch } from 'vue'
	import { fenToYuanText, fenToYuanPlain, AVATAR_SOFT_COLORS } from '@/utils/util.js'
	import { parseYuanInput } from '@/utils/money.js'
	import { allocateAverage, allocateShares, MAX_SHARE_COUNT } from '@/utils/split.js'

	const props = defineProps({
		show: { type: Boolean, default: false },
		// 参与分摊的成员 [{ openid, nickname, avatar }]
		members: { type: Array, default: () => [] },
		// 消费总额（分）
		totalFen: { type: Number, default: 0 },
		// 付款人（平均分摊的尾差归属）
		payer: { type: String, default: '' },
		// 已确认的分摊方式与自定义金额（元字符串）
		mode: { type: String, default: 'average' },
		customValues: { type: Object, default: () => ({}) },
		// 按份额分摊：{ openid: 份数 }
		shareCounts: { type: Object, default: () => ({}) }
	})
	const emit = defineEmits(['close', 'confirm'])

	const draftMode = ref('average')
	const draftValues = ref({})
	const draftCounts = ref({})
	const draftError = ref('')

	const averageShares = computed(() => {
		const map = {}
		for (const share of allocateAverage(props.totalFen, props.members.map((m) => m.openid), props.payer)) {
			map[share.openid] = share.amount_fen
		}
		return map
	})

	const totalShareCount = computed(() => {
		let sum = 0
		for (const m of props.members) sum += Number(draftCounts.value[m.openid]) || 0
		return sum
	})

	const sharePreview = computed(() => {
		const map = {}
		const result = allocateShares({
			amountFen: props.totalFen,
			payer: props.payer,
			splitMode: 'shares',
			shareOpenids: props.members.map((m) => m.openid),
			countsMap: draftCounts.value
		})
		if (result.ok) {
			for (const share of result.shares) map[share.openid] = share.amount_fen
		}
		return map
	})

	const allocatedFen = computed(() => {
		if (draftMode.value === 'average') return props.totalFen
		let sum = 0
		for (const k in draftValues.value) {
			const parsed = parseYuanInput(draftValues.value[k], { allowZero: true })
			if (parsed.ok) sum += parsed.fen
		}
		return sum
	})

	function softColorFor(openid) {
		const idx = props.members.findIndex((m) => m.openid === openid)
		return idx > -1 ? AVATAR_SOFT_COLORS[idx % AVATAR_SOFT_COLORS.length] : ''
	}

	function prefillFromAverage() {
		const next = {}
		for (const m of props.members) next[m.openid] = fenToYuanPlain(averageShares.value[m.openid] || 0)
		draftValues.value = next
	}

	function prefillCounts() {
		const next = {}
		for (const m of props.members) next[m.openid] = 1
		draftCounts.value = next
	}

	function hydrate() {
		draftMode.value = ['average', 'custom', 'shares'].includes(props.mode) ? props.mode : 'average'
		draftError.value = ''
		// 已填过自定义金额就沿用，否则先用平均分摊预填
		let hasValue = false
		const next = {}
		for (const m of props.members) {
			if (props.customValues && props.customValues[m.openid] !== undefined) {
				next[m.openid] = props.customValues[m.openid]
				hasValue = true
			}
		}
		draftValues.value = next
		if (draftMode.value === 'custom' && !hasValue) prefillFromAverage()

		// 份额：沿用已保存份数，否则默认每人 1 份
		let hasCount = false
		const counts = {}
		for (const m of props.members) {
			const raw = props.shareCounts ? Number(props.shareCounts[m.openid]) : NaN
			if (Number.isSafeInteger(raw) && raw >= 0 && raw <= MAX_SHARE_COUNT) {
				counts[m.openid] = raw
				if (raw > 0) hasCount = true
			} else {
				counts[m.openid] = 0
			}
		}
		draftCounts.value = counts
		if (draftMode.value === 'shares' && !hasCount) prefillCounts()
	}

	watch(() => props.show, (visible) => {
		if (visible) hydrate()
	})

	function setMode(mode) {
		draftMode.value = mode
		if (mode !== 'custom') draftError.value = ''
		if (mode === 'custom' && Object.keys(draftValues.value).length === 0) prefillFromAverage()
		if (mode === 'shares' && totalShareCount.value === 0) prefillCounts()
	}

	function stepCount(openid, delta) {
		const current = Number(draftCounts.value[openid]) || 0
		const next = Math.min(MAX_SHARE_COUNT, Math.max(0, current + delta))
		draftCounts.value = { ...draftCounts.value, [openid]: next }
	}

	function onInput(openid, e) {
		const v = e.detail.value
		draftValues.value = { ...draftValues.value, [openid]: v }
		const parsed = parseYuanInput(v, { allowZero: true })
		draftError.value = v && !parsed.ok ? parsed.error : ''
	}

	function confirm() {
		if (draftError.value) return
		if (draftMode.value === 'shares' && totalShareCount.value === 0) {
			uni.showToast({ title: '请至少给一位成员分配份额', icon: 'none' })
			return
		}
		if (draftMode.value === 'custom' && allocatedFen.value !== props.totalFen) {
			uni.showToast({ title: '分摊总和必须等于消费总额', icon: 'none' })
			return
		}
		emit('confirm', {
			mode: draftMode.value,
			customValues: draftMode.value === 'custom' ? { ...draftValues.value } : {},
			shareCounts: draftMode.value === 'shares' ? { ...draftCounts.value } : {}
		})
	}
</script>

<style lang="scss" scoped>
	/* ---- 分摊方式弹层 ---- */
	.split-selector {
		display: flex;
		flex-direction: column;
		gap: 30rpx;
	}

	.split-tabs {
		display: flex;
		padding: 8rpx;
		background: $tm-bg;
		border-radius: 20rpx;
	}

	.split-tab {
		flex: 1;
		height: 76rpx;
		line-height: 76rpx;
		text-align: center;
		font-size: 24rpx;
		color: $tm-text-2;
		border-radius: 16rpx;

		&.active {
			background: $tm-card;
			color: $tm-primary;
		}
	}

	.split-row {
		display: flex;
		align-items: center;
		gap: 20rpx;
	}

	.split-main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2rpx;
	}

	.split-name {
		font-size: 24rpx;
		color: $tm-text;
	}

	.split-preview {
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.split-amount,
	.split-input {
		width: 182rpx;
		height: 68rpx;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		padding: 0 20rpx;
		background: $tm-bg;
		border: 1rpx solid $tm-divider;
		border-radius: 16rpx;
		box-sizing: border-box;
		font-size: 26rpx;
		color: $tm-text;
	}

	.split-input {
		gap: 4rpx;
	}

	.split-yen {
		color: $tm-text-2;
	}

	.split-input-inner {
		flex: 1;
		min-width: 0;
		height: 68rpx;
		font-size: 26rpx;
		text-align: right;
		color: $tm-text;
	}

	.split-ph {
		color: #b7b3ad;
	}

	.share-stepper {
		width: 182rpx;
		height: 68rpx;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 10rpx;
		background: $tm-bg;
		border: 1rpx solid $tm-divider;
		border-radius: 16rpx;
		box-sizing: border-box;
	}

	.step-btn {
		width: 48rpx;
		height: 48rpx;
		line-height: 46rpx;
		text-align: center;
		font-size: 30rpx;
		color: $tm-primary;
		background: $tm-card;
		border-radius: 12rpx;

		&.disabled {
			color: #c9c5bf;
		}
	}

	.step-count {
		min-width: 48rpx;
		text-align: center;
		font-size: 26rpx;
		color: $tm-text;
	}

	.split-total {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 20rpx;
		color: $tm-text-2;
	}

	.split-ok {
		color: $tm-green;
	}

	.split-warn {
		color: $tm-coral;
	}
</style>