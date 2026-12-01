<template>
	<view class="plan-editor">
		<view v-if="show" class="sheet-mask" @click="requestClose">
			<view class="sheet" @click.stop>
				<view class="sheet-title">{{ editingId ? '编辑计划' : '添加计划' }}</view>
				<input class="sheet-input" v-model="form.title" maxlength="50" placeholder="例如：抵达机场 喝咖啡 入住酒店" />
				<view class="plan-type-row">
					<text class="text-secondary text-sm">类型</text>
					<view class="plan-type-options">
						<view
							v-for="type in types"
							:key="type.key"
							class="plan-type-option"
							:class="{ active: form.type === type.key }"
							@click="form.type = type.key"
						>
							<view class="plan-type-icon" :class="{ active: form.type === type.key }">
								<text v-if="iconFailed[type.key]" class="plan-type-icon-emoji">{{ type.icon }}</text>
								<image
									v-else
									class="plan-type-icon-image"
									:src="form.type === type.key ? type.activeIconSrc : type.iconSrc"
									mode="aspectFit"
									@error="onIconError(type.key)"
								/>
							</view>
							<text class="plan-type-label" :class="{ active: form.type === type.key }">{{ type.label }}</text>
						</view>
					</view>
				</view>
				<view class="flex-between sheet-row" @click="datePickerVisible = true">
					<text class="text-secondary text-sm">日期</text>
					<text class="text-primary">{{ form.date }}</text>
				</view>
				<view class="flex-between sheet-row">
					<text class="text-secondary text-sm">时间</text>
					<picker mode="time" :value="form.time" @change="onTimeChange">
						<text class="text-primary">{{ form.time }}</text>
					</picker>
				</view>
				<view class="flex-between sheet-row">
					<text class="text-secondary text-sm">地点</text>
					<input class="sheet-input-inline" v-model="form.location" maxlength="40" placeholder="可选" />
				</view>
				<view class="flex-between sheet-row">
					<text class="text-secondary text-sm">备注</text>
					<input class="sheet-input-inline" v-model="form.note" maxlength="100" placeholder="可选" />
				</view>
				<tm-button
					variant="primary"
					class="mt20"
					:loading="saving"
					loading-text="保存中…"
					:disabled="saving"
					:text="editingId ? '保存修改' : '保存计划'"
					@click="save"
				/>
			</view>
		</view>

		<tm-date-picker
			:show="datePickerVisible"
			:start="form.date"
			@update:show="datePickerVisible = $event"
			@confirm="onDateConfirm"
		/>
	</view>
</template>

<script setup>
	import { ref, reactive, watch } from 'vue'
	import { callFun } from '@/utils/api.js'
	import { ITINERARY_TYPES, itineraryTypeByKey } from '@/utils/util.js'
	import { dateInputValue, defaultPlanDate, planTimestamp, planTimeOf } from '@/utils/plan.js'

	const props = defineProps({
		show: { type: Boolean, default: false },
		tripId: { type: String, default: '' },
		trip: { type: Object, default: null },
		// 传入待编辑的计划；为空表示新增
		editing: { type: Object, default: null },
		// 已结清的旅行不允许新增/编辑
		locked: { type: Boolean, default: false }
	})
	const emit = defineEmits(['close', 'saved'])

	const types = ITINERARY_TYPES
	const saving = ref(false)
	const editingId = ref('')
	const datePickerVisible = ref(false)
	const iconFailed = reactive({})
	const form = reactive({ title: '', type: 'other', location: '', note: '', date: '', time: '12:00' })

	function onIconError(key) {
		iconFailed[key] = true
	}

	function initForm() {
		saving.value = false
		datePickerVisible.value = false
		const item = props.editing
		if (item) {
			editingId.value = item._id || ''
			form.title = item.title || ''
			form.type = itineraryTypeByKey(item.type).key
			form.location = item.location || ''
			form.note = item.note || ''
			form.date = dateInputValue(item.plan_time)
			form.time = planTimeOf(item.plan_time) || '12:00'
			return
		}
		editingId.value = ''
		form.title = ''
		form.type = 'other'
		form.location = ''
		form.note = ''
		form.date = defaultPlanDate(props.trip)
		form.time = '12:00'
	}

	watch(() => props.show, (visible) => {
		if (visible) initForm()
	})

	function onTimeChange(e) {
		form.time = e.detail.value
	}

	function onDateConfirm({ start }) {
		form.date = start
	}

	function requestClose() {
		if (saving.value) return
		emit('close')
	}

	async function save() {
		if (props.locked || saving.value) return
		if (!form.title.trim()) {
			uni.showToast({ title: '请填写计划', icon: 'none' })
			return
		}
		saving.value = true
		const isEditing = !!editingId.value
		const planTime = planTimestamp(form.date, form.time)
		const payload = isEditing
			? { item_id: editingId.value, title: form.title, type: form.type, plan_time: planTime, location: form.location, note: form.note }
			: { trip_id: props.tripId, title: form.title, type: form.type, plan_time: planTime, location: form.location, note: form.note }
		try {
			const res = await callFun('itinerary', isEditing ? 'update' : 'add', payload)
			if (res) {
				uni.showToast({ title: isEditing ? '已保存' : '已添加', icon: 'success' })
				emit('saved')
			}
		} finally {
			saving.value = false
		}
	}
</script>

<style lang="scss" scoped>
	/* ===== 计划编辑弹层 ===== */
	.sheet-mask {
		position: fixed;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		background: rgba(0, 0, 0, 0.4);
		z-index: 200;
		display: flex;
		align-items: flex-end;
	}

	.sheet {
		width: 100%;
		background: #fff;
		border-radius: 32rpx 32rpx 0 0;
		padding: 40rpx 32rpx calc(40rpx + env(safe-area-inset-bottom));

		.sheet-title {
			font-size: 34rpx;
			font-weight: 700;
			text-align: center;
			margin-bottom: 32rpx;
		}

		.sheet-input {
			background: $tm-bg;
			border-radius: $tm-radius;
			padding: 20rpx 24rpx;
			font-size: 30rpx;
			margin-bottom: 24rpx;
		}

		.sheet-input-inline {
			background: $tm-bg;
			border-radius: $tm-radius;
			padding: 10rpx 20rpx;
			width: 360rpx;
			text-align: right;
		}

		.sheet-row {
			margin-bottom: 24rpx;
		}

		.plan-type-row {
			margin-bottom: 24rpx;
		}

		.plan-type-options {
			display: flex;
			flex-wrap: wrap;
			gap: 20rpx 24rpx;
			margin-top: 14rpx;
		}

		.plan-type-option {
			display: flex;
			flex-direction: column;
			align-items: center;
			width: 96rpx;
		}

		.plan-type-icon {
			width: 80rpx;
			height: 80rpx;
			border-radius: 50%;
			background: $tm-bg;
			text-align: center;
			line-height: 80rpx;
		}

		.plan-type-icon.active {
			background: $tm-primary-soft;
		}

		.plan-type-icon-image {
			width: 44rpx;
			height: 44rpx;
			margin-top: 18rpx;
		}

		.plan-type-icon-emoji {
			font-size: 34rpx;
			line-height: 80rpx;
		}

		.plan-type-label {
			margin-top: 10rpx;
			font-size: 24rpx;
			color: $tm-text-2;
			white-space: nowrap;

			&.active {
				color: $tm-primary;
				font-weight: 600;
			}
		}
	}

	.mt20 {
		margin-top: 20rpx;
	}
</style>