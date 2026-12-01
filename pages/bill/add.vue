<template>
	<view class="page">
		<tm-nav :title="isEdit ? '编辑账单' : '记一笔'" back align="left" />

		<view v-if="tripSettled" class="readonly-state">
			<text class="readonly-title">本次旅行已结清</text>
			<text class="readonly-desc">如需修改账单，请先在结算页取消结清</text>
			<tm-button variant="primary" text="返回旅行详情" @click="goBack" />
		</view>

		<view v-else-if="editLoadError" class="readonly-state">
			<text class="readonly-title">账单加载失败</text>
			<text class="readonly-desc">请返回后重试，避免在空表单上误操作。</text>
			<tm-button variant="primary" text="返回" @click="goBack" />
		</view>

		<view v-else class="content">
			<!-- 金额 -->
			<view class="amount-block">
				<text class="amount-label">消费金额 · 人民币</text>
				<view class="amount-entry">
					<text class="amount-symbol">¥</text>
					<input
						class="amount-input"
						v-model="amountText"
						type="digit"
						placeholder="0.00"
						placeholder-class="amount-ph"
						@input="onAmountInput"
					/>
				</view>
				<view class="amount-error" v-if="amountError">{{ amountError }}</view>
			</view>

			<!-- 消费类别 -->
			<view class="cat-row">
				<view
					v-for="c in categories"
					:key="c.key"
					class="cat-item"
					:class="{ active: form.category === c.key }"
					@click="form.category = c.key"
				>
					<view class="cat-icon">
						<image
							class="cat-img"
							:src="form.category === c.key ? c.activeIconSrc : c.iconSrc"
							mode="aspectFit"
						/>
					</view>
					<text class="cat-label">{{ c.label }}</text>
				</view>
			</view>

			<!-- 表单 -->
			<view class="form-card">
				<view class="form-row">
					<text class="form-label">消费名称</text>
					<input class="form-input" v-model="form.name" placeholder="晚餐" maxlength="40" placeholder-class="form-ph" />
				</view>

				<view class="divider"></view>

				<view class="form-row" @click="payerSheet = true">
					<text class="form-label">付款人</text>
					<view class="payer-value">
						<tm-avatar :src="payerAvatar" :name="payerName" :size="48" soft :bg-color="softColorFor(form.payer)" />
						<text class="form-value">{{ payerName }}</text>
						<image class="chev" src="/static/icons/ui/chevron-right.png" mode="aspectFit" />
					</view>
				</view>

				<view class="divider"></view>

				<view class="form-row" @click="openMemberSheet">
					<text class="form-label">分摊成员</text>
					<view class="form-value-wrap">
						<text class="form-value">{{ splitSummary }}</text>
						<image class="chev" src="/static/icons/ui/chevron-right.png" mode="aspectFit" />
					</view>
				</view>

				<view class="divider"></view>

				<view class="form-row" @click="openSplitSheet">
					<text class="form-label">分摊方式</text>
					<view class="form-value-wrap">
						<text class="form-value">{{ splitModeSummary }}</text>
						<image class="chev" src="/static/icons/ui/chevron-right.png" mode="aspectFit" />
					</view>
				</view>

				<view class="divider"></view>

				<view class="form-row">
					<text class="form-label">日期时间</text>
					<view class="datetime-value">
						<text class="form-value" @click="showDatePicker = true">{{ billDateDot }}</text>
						<picker mode="time" :value="billTime" @change="e => billTime = e.detail.value">
							<text class="form-value">{{ billTime }}</text>
						</picker>
						<image class="chev" src="/static/icons/ui/calendar.png" mode="aspectFit" @click="showDatePicker = true" />
					</view>
				</view>

				<view class="divider"></view>

				<view class="form-row">
					<text class="form-label">备注（选填）</text>
					<input class="form-input" v-model="form.note" placeholder="海边的第一顿晚餐" maxlength="200" placeholder-class="form-ph" />
				</view>
			</view>

			<!-- 照片凭证 -->
			<tm-photo-picker v-model="photos" :trip-id="tripId" :max="9" :disabled="tripSettled" />

			<text class="footer-hint">{{ isEdit ? '修改后会重新计算分摊，已有结算清单将作废。' : '默认全员平均分摊，也可按份额或自定义金额。' }}</text>
		</view>

		<tm-date-picker
			v-if="!tripSettled"
			:show="showDatePicker"
			@update:show="showDatePicker = $event"
			:start="billDate"
			title="选择日期"
			start-label="记账日期"
			@confirm="onDateConfirm"
		/>

		<view v-if="!tripSettled" class="fixed-actions">
			<tm-button
				variant="primary"
				:loading="saving"
				loading-text="保存中…"
				:text="isEdit ? '保存修改' : '保存账单'"
				@click="save"
			/>
		</view>

		<!-- 选择付款人（单选） -->
		<tm-member-picker
			v-if="!tripSettled"
			:show="payerSheet"
			title="选择付款人"
			:members="members"
			:model-value="form.payer"
			:multiple="false"
			empty-message="请选择付款人"
			@confirm="onPayerConfirm"
			@close="payerSheet = false"
		/>

		<!-- 选择分摊成员（多选） -->
		<tm-member-picker
			v-if="!tripSettled"
			:show="memberSheet"
			title="选择分摊成员"
			:members="members"
			:model-value="splitOpenids"
			multiple
			:locked-openid="form.payer"
			locked-message="付款人必须在分摊成员中"
			empty-message="至少选择一名分摊成员"
			@confirm="onMembersConfirm"
			@close="memberSheet = false"
		/>

		<!-- 分摊方式 -->
		<tm-split-sheet
			v-if="!tripSettled"
			:show="splitSheet"
			:members="splitMembers"
			:total-fen="fenValue"
			:payer="form.payer"
			:mode="form.split_mode"
			:custom-values="customValues"
			:share-counts="shareCounts"
			@close="splitSheet = false"
			@confirm="onSplitConfirm"
		/>
	</view>
</template>

<script setup>
	import { ref, reactive, computed } from 'vue'
	import { onLoad } from '@dcloudio/uni-app'
	import { callFun, showLoading, hideLoading } from '@/utils/api.js'
	import { getMembersCache, setMembersCache } from '@/utils/tripCache.js'
	import { fenToYuanText, fenToYuanPlain, uuid, CATEGORIES, AVATAR_SOFT_COLORS, fmtDate, fmtTime } from '@/utils/util.js'
	import { parseYuanInput } from '@/utils/money.js'
	import { normalizeParticipants, MAX_SHARE_COUNT } from '@/utils/split.js'

	const tripId = ref('')
	const expenseId = ref('')
	// 新增账单的稳定 ID：整个填写过程只生成一次，失败重试复用，配合服务端幂等避免重复记账
	const draftExpenseId = ref('')
	const members = ref([])
	const categories = CATEGORIES
	const amountText = ref('')
	const amountError = ref('')
	const customError = ref('')
	const tripSettled = ref(false)
	const editLoadError = ref(false)
	const form = reactive({
		category: 'food',
		name: '',
		payer: '',
		split_mode: 'average',
		note: ''
	})
	const splitOpenids = ref([])
	const photos = ref([])

	// 编辑态：账单已关联的照片记录（用于增量增删关联）
	const existingPhotos = ref([])
	const billDate = ref('')
	const billTime = ref('')
	const showDatePicker = ref(false)

	function onDateConfirm({ start }) {
		if (start) billDate.value = start
	}
	const saving = ref(false)
	const customValues = reactive({})
	const shareCounts = reactive({})

	const isEdit = computed(() => !!expenseId.value)

	// 成员选择弹层
	const memberSheet = ref(false)
	const payerSheet = ref(false)

	// 分摊方式弹层
	const splitSheet = ref(false)

	onLoad(async (options) => {
		expenseId.value = options.expense_id || ''
		draftExpenseId.value = uuid()
		tripId.value = options.trip_id || ''

		// 编辑态：先读账单详情，用现值预填表单
		if (isEdit.value) {
			const d = await callFun('expense', 'detail', { expense_id: expenseId.value })
			if (!d) {
				editLoadError.value = true
				return
			}
			tripSettled.value = !!d.trip_is_settled
			if (tripSettled.value) return
			await hydrate(d)
			if (!tripId.value) tripId.value = d.trip_id || ''
		}

		if (!billDate.value || !billTime.value) {
			const now = new Date()
			billDate.value = billDate.value || fmtDate(now)
			billTime.value = billTime.value || fmtTime(now)
		}

		// 优先复用首页/详情已取到的成员信息，避免每次进入都请求
		const cached = getMembersCache(tripId.value)
		if (cached && cached.list && cached.list.length) {
			applyMembers(cached.list)
		}

		const res = await callFun('trip', 'members', { trip_id: tripId.value })
		const rawList = Array.isArray(res) ? res : ((res && res.list) || [])
		const list = rawList.filter(m => m.openid !== undefined)
		tripSettled.value = !!(res && res.trip_is_settled)
		if (list.length) {
			setMembersCache(tripId.value, {
				list,
				trip_name: (res && res.trip_name) || '',
				trip_destination: (res && res.trip_destination) || '',
				code: (res && res.code) || ''
			})
			applyMembers(list)
		}
	})

	function applyMembers(list) {
		members.value = list
		// 新建态默认「我付款 + 全员平均」；编辑态沿用账单现值，不覆盖
		if (!isEdit.value) {
			const mine = list.find(m => m.is_me) || list[0]
			form.payer = mine ? mine.openid : ''
			splitOpenids.value = list.map(m => m.openid)
		}
	}

	// 用详情数据回填表单（编辑态）
	async function hydrate(d) {
		form.category = d.category || 'other'
		form.name = d.name || ''
		form.payer = d.payer || ''
		form.split_mode = ['custom', 'shares'].includes(d.split_mode) ? d.split_mode : 'average'
		form.note = d.note || ''
		amountText.value = d.amount_fen ? fenToYuanPlain(d.amount_fen) : ''

		const ids = (d.split_openids && d.split_openids.length)
			? d.split_openids
			: (d.shares || []).map(s => s.openid)
		splitOpenids.value = [...new Set([form.payer, ...ids].filter(Boolean))]

		const dt = new Date(Number(d.bill_time) || Date.now())
		billDate.value = fmtDate(dt)
		billTime.value = fmtTime(dt)

		for (const k in customValues) delete customValues[k]
		if (form.split_mode === 'custom') {
			for (const s of d.shares || []) customValues[s.openid] = fenToYuanPlain(s.amount_fen)
		}

		for (const k in shareCounts) delete shareCounts[k]
		if (form.split_mode === 'shares') {
			const saved = d.share_counts && typeof d.share_counts === 'object' ? d.share_counts : {}
			for (const openid of normalizeParticipants(form.payer, ids)) {
				const raw = Number(saved[openid])
				const valid = saved[openid] !== undefined && Number.isSafeInteger(raw) && raw >= 0 && raw <= MAX_SHARE_COUNT
				shareCounts[openid] = valid ? raw : 1
			}
		}

		existingPhotos.value = (d.photos || []).map(p => ({ id: p._id, file_id: p.file_id }))
		photos.value = existingPhotos.value.map(p => p.file_id)
	}

	const payerMember = computed(() => members.value.find(x => x.openid === form.payer))
	const payerName = computed(() => {
		const m = payerMember.value
		if (!m) return '请选择'
		return m.nickname + (m.is_me ? '（我）' : '')
	})
	const payerAvatar = computed(() => payerMember.value ? payerMember.value.avatar : '')

	function softColorFor(openid) {
		const idx = members.value.findIndex(m => m.openid === openid)
		return idx > -1 ? AVATAR_SOFT_COLORS[idx % AVATAR_SOFT_COLORS.length] : ''
	}

	const fenValue = computed(() => parseYuanInput(amountText.value).fen)
	const splitMembers = computed(() => {
		const selected = new Set(normalizeParticipants(form.payer, splitOpenids.value))
		return members.value.filter((m) => selected.has(m.openid))
	})
	const billDateDot = computed(() => billDate.value.replace(/-/g, '.'))

	const splitSummary = computed(() => {
		const n = splitMembers.value.length
		if (!n) return '请选择'
		if (members.value.length && n === members.value.length) return `全员 · ${n} 人`
		return `${n} 人参与`
	})

	const splitModeSummary = computed(() => {
		if (form.split_mode === 'custom') return '自定义金额'
		if (form.split_mode === 'shares') {
			const total = totalShareCount.value
			return total > 0 ? `按份额 · 共 ${total} 份` : '按份额分摊'
		}
		const n = splitMembers.value.length
		if (!n || !fenValue.value) return '平均分摊'
		const base = Math.floor(fenValue.value / n)
		const suffix = fenValue.value % n ? '，尾差归付款人' : ''
		return `平均分摊 · 每人约 ¥${fenToYuanText(base)}${suffix}`
	})

	// 平均分摊（分），余数依次补给前几位，保证总和一致
	const customSum = computed(() => {
		let sum = 0
		for (const k in customValues) {
			if (normalizeParticipants(form.payer, splitOpenids.value).includes(k)) {
				const parsed = parseYuanInput(customValues[k], { allowZero: true })
				if (parsed.ok) sum += parsed.fen
			}
		}
		return sum
	})

	// 传云端前统一转成分（R14 金额整数存储）
	const customFenMap = computed(() => {
		const map = {}
		for (const k in customValues) {
			if (!normalizeParticipants(form.payer, splitOpenids.value).includes(k)) continue
			const parsed = parseYuanInput(customValues[k], { allowZero: true })
			if (parsed.ok && parsed.fen > 0) map[k] = parsed.fen
		}
		return map
	})

	// 按份额分摊：{ openid: 份数 }，仅保留当前参与分摊的成员
	const shareCountsMap = computed(() => {
		const map = {}
		for (const openid of normalizeParticipants(form.payer, splitOpenids.value)) {
			const raw = Number(shareCounts[openid])
			map[openid] = Number.isSafeInteger(raw) && raw >= 0 ? Math.min(MAX_SHARE_COUNT, raw) : 0
		}
		return map
	})

	const totalShareCount = computed(() => {
		let sum = 0
		for (const k in shareCountsMap.value) sum += shareCountsMap.value[k]
		return sum
	})

	// ---- 分摊方式草稿 ----
	function openMemberSheet() {
		memberSheet.value = true
	}

	function onPayerConfirm(openid) {
		form.payer = openid
		if (!splitOpenids.value.includes(openid)) splitOpenids.value.push(openid)
		payerSheet.value = false
	}

	function onMembersConfirm(openids) {
		splitOpenids.value = normalizeParticipants(form.payer, openids)
		memberSheet.value = false
	}

	function openSplitSheet() {
		if (!splitOpenids.value.length) {
			uni.showToast({ title: '请先选择分摊成员', icon: 'none' })
			return
		}
		splitSheet.value = true
	}

	// 弹层确认：写回分摊方式与自定义金额（金额校验已在弹层内完成）
	function onSplitConfirm({ mode, customValues: values, shareCounts: counts }) {
		form.split_mode = mode
		customError.value = ''
		for (const k in customValues) delete customValues[k]
		if (mode === 'custom') {
			for (const k in values) customValues[k] = values[k]
		}
		for (const k in shareCounts) delete shareCounts[k]
		if (mode === 'shares') {
			for (const k in counts) shareCounts[k] = counts[k]
		}
		splitSheet.value = false
	}

	// ---- 基础表单 ----
	function onAmountInput(e) {
		const v = e.detail.value
		const parsed = parseYuanInput(v)
		amountError.value = parsed.ok ? '' : parsed.error
	}

	async function save() {
		if (tripSettled.value) return
		if (saving.value) return
		const parsedAmount = parseYuanInput(amountText.value)
		if (!parsedAmount.ok) {
			amountError.value = parsedAmount.error
			return
		}
		const fen = parsedAmount.fen
		if (!form.name.trim()) {
			uni.showToast({ title: '请输入消费名称', icon: 'none' })
			return
		}
		if (splitOpenids.value.length === 0) {
			uni.showToast({ title: '至少选择一名分摊成员', icon: 'none' })
			return
		}
		if (customError.value) {
			uni.showToast({ title: customError.value, icon: 'none' })
			return
		}
		if (form.split_mode === 'custom' && customSum.value !== fen) {
			uni.showToast({ title: '分摊总和必须等于消费总额', icon: 'none' })
			return
		}
		if (form.split_mode === 'shares' && totalShareCount.value === 0) {
			uni.showToast({ title: '请至少给一位成员分配份额', icon: 'none' })
			return
		}

		saving.value = true
		showLoading('保存中…')
		const [year, month, day] = billDate.value.split('-').map(Number)
		const [hour, minute] = billTime.value.split(':').map(Number)
		const bill_time = new Date(year, month - 1, day, hour, minute, 0, 0).getTime()

		const payload = {
			category: form.category,
			name: form.name,
			amount_fen: fen,
			payer: form.payer,
			split_mode: form.split_mode,
			share_openids: splitOpenids.value.filter(o => o !== form.payer),
			shares_map: form.split_mode === 'custom' ? customFenMap.value : undefined,
			share_counts_map: form.split_mode === 'shares' ? shareCountsMap.value : undefined,
			bill_time,
			note: form.note
		}

		// 编辑态：更新账单（分摊由云端按同一口径重算）
		if (isEdit.value) {
			const res = await callFun('expense', 'update', { expense_id: expenseId.value, ...payload })
			if (!res) {
				hideLoading()
				saving.value = false
				return
			}
			await syncPhotos()
			hideLoading()
			saving.value = false
			uni.showToast({ title: '已保存', icon: 'success' })
			setTimeout(() => uni.navigateBack(), 500)
			return
		}

		if (!draftExpenseId.value) draftExpenseId.value = uuid()
		const expense_id = draftExpenseId.value

		const res = await callFun('expense', 'add', {
			expense_id,
			trip_id: tripId.value,
			...payload
		})
		if (res) {
			// 上传照片并关联账单
			for (const fileID of photos.value) {
				await callFun('photo', 'add', {
					trip_id: tripId.value,
					file_id: fileID,
					bill_id: expense_id
				})
			}
			hideLoading()
			saving.value = false
			uni.showToast({ title: '已保存', icon: 'success' })
			setTimeout(() => uni.navigateBack(), 500)
		} else {
			hideLoading()
			saving.value = false
		}
	}

	// 编辑态照片增量同步：被移除的解除关联，新增的关联到本账单（R11）
	async function syncPhotos() {
		const keep = new Set(photos.value)
		for (const p of existingPhotos.value) {
			if (!keep.has(p.file_id)) {
				await callFun('photo', 'unlink', { photo_id: p.id })
			}
		}
		for (const fileID of photos.value) {
			if (existingPhotos.value.some(p => p.file_id === fileID)) continue
			await callFun('photo', 'add', {
				trip_id: tripId.value,
				file_id: fileID,
				bill_id: expenseId.value
			})
		}
	}

	function goBack() {
		uni.navigateBack()
	}
</script>

<style lang="scss" scoped>
	.readonly-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 220rpx 48rpx;
		text-align: center;

		.readonly-title {
			font-size: 34rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.readonly-desc {
			margin: 16rpx 0 36rpx;
			font-size: 26rpx;
			color: $tm-text-2;
		}
	}

	.page {
		min-height: 100vh;
		background: $tm-bg;
		padding-bottom: calc(180rpx + env(safe-area-inset-bottom));
		box-sizing: border-box;
	}

	.content {
		display: flex;
		flex-direction: column;
		gap: 26rpx;
		padding: 32rpx 40rpx 0;
	}

	/* ---- 金额 ---- */
	.amount-block {
		display: flex;
		flex-direction: column;
		gap: 6rpx;
		padding: 12rpx 0;
		box-sizing: border-box;
	}

	.amount-label {
		font-size: 22rpx;
		line-height: 1.45;
		color: $tm-text-2;
	}

	.amount-entry {
		display: flex;
		align-items: center;
		gap: 18rpx;
	}

	.amount-symbol {
		font-size: 52rpx;
		line-height: 1.2;
		color: $tm-primary;
	}

	.amount-input {
		flex: 1;
		height: 118rpx;
		font-size: 96rpx;
		font-weight: 600;
		line-height: 118rpx;
		color: $tm-primary;
	}

	.amount-ph {
		color: #F3B69C;
	}

	.amount-error {
		font-size: 22rpx;
		color: $tm-coral;
	}

	/* ---- 消费类别 ---- */
	.cat-row {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
	}

	.cat-item {
		width: 90rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10rpx;
	}

	.cat-icon {
		width: 80rpx;
		height: 80rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		background: $tm-card;
		border: 1rpx solid $tm-divider;
		border-radius: 24rpx;
		box-sizing: border-box;
		transition: background-color 0.15s;
	}

	.cat-img {
		width: 40rpx;
		height: 40rpx;
	}

	.cat-label {
		font-size: 20rpx;
		line-height: 1.45;
		color: $tm-text-2;
	}

	.cat-item.active {
		.cat-icon {
			background: #FFF0E8;
			border-color: $tm-primary;
		}

		.cat-label {
			color: $tm-primary;
		}
	}

	/* ---- 表单 ---- */
	.form-card {
		background: $tm-card;
		border: 1rpx solid $tm-divider;
		border-radius: 32rpx;
		padding: 0 28rpx;
		box-sizing: border-box;
	}

	.form-row {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 92rpx;
		gap: 20rpx;
	}

	.form-label {
		width: 168rpx;
		flex-shrink: 0;
		font-size: 26rpx;
		line-height: 1.45;
		color: $tm-text-2;
	}

	.form-input {
		flex: 1;
		min-width: 0;
		font-size: 26rpx;
		line-height: 1.45;
		color: $tm-text;
	}

	.form-ph {
		color: #B7B3AD;
	}

	.form-value {
		font-size: 26rpx;
		line-height: 1.45;
		color: $tm-text;
	}

	.form-value-wrap {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16rpx;

		.form-value {
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}
	}

	.payer-value {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12rpx;
	}

	.payer-value .chev {
		margin-left: auto;
	}

	.chev {
		width: 30rpx;
		height: 30rpx;
		flex-shrink: 0;
	}

	.datetime-value {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 8rpx;

		.chev {
			margin-left: auto;
		}
	}

	.divider {
		height: 1rpx;
		margin: 0;
		background: $tm-divider;
	}

	.footer-hint {
		text-align: center;
		font-size: 20rpx;
		line-height: 1.45;
		color: $tm-text-2;
	}

	/* ---- 底部操作 ---- */
	.fixed-actions {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 100;
		padding: 20rpx 40rpx calc(16rpx + env(safe-area-inset-bottom));
		background: $tm-bg;
		box-sizing: border-box;
	}

</style>
