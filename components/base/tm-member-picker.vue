<template>
	<tm-sheet :show="show" :title="title" @close="emit('close')">
		<view class="member-selector">
			<view class="member-summary">
				<text>{{ summaryText }}</text>
				<text v-if="multiple" class="member-all" @click="selectAll">全选</text>
			</view>

			<scroll-view scroll-y class="member-list">
				<view
					v-for="(m, index) in members"
					:key="m.openid"
					class="member-row"
					@click="selectMember(m.openid)"
				>
					<tm-avatar :src="m.avatar" :name="m.nickname" :size="76" soft :bg-color="softColorByIndex(index)" />
					<text class="member-name">{{ m.nickname }}<text v-if="m.is_me">（我）</text></text>

					<view v-if="multiple" class="checkbox" :class="{ 'is-checked': draftList.includes(m.openid) }">
						<image
							v-if="draftList.includes(m.openid)"
							class="checkbox-icon"
							src="/static/icons/ui/check.png"
							mode="aspectFit"
						/>
					</view>

					<view v-else class="radio" :class="{ 'is-checked': draftSingle === m.openid }">
						<view v-if="draftSingle === m.openid" class="radio-dot"></view>
					</view>
				</view>
			</scroll-view>
		</view>

		<tm-button :text="confirmText" @click="confirm" />
	</tm-sheet>
</template>

<script setup>
	import { ref, computed, watch } from 'vue'
	import { AVATAR_SOFT_COLORS } from '@/utils/util.js'

	const props = defineProps({
		show: { type: Boolean, default: false },
		title: { type: String, default: '选择成员' },
		members: { type: Array, default: () => [] },
		// 多选传 Array，单选传 String
		modelValue: { type: [Array, String], default: () => [] },
		multiple: { type: Boolean, default: true },
		lockedOpenid: { type: String, default: '' },
		lockedMessage: { type: String, default: '' },
		emptyMessage: { type: String, default: '请选择成员' }
	})
	const emit = defineEmits(['close', 'confirm', 'update:modelValue'])

	const draftList = ref([])
	const draftSingle = ref('')

	watch(
		() => props.show,
		(visible) => {
			if (visible) resetDraft()
		},
		{ immediate: true }
	)

	function resetDraft() {
		if (props.multiple) {
			draftList.value = Array.isArray(props.modelValue) ? [...props.modelValue] : []
		} else {
			draftSingle.value = typeof props.modelValue === 'string' ? props.modelValue : ''
		}
	}

	const selectedName = computed(() => {
		const member = props.members.find(m => m.openid === draftSingle.value)
		if (!member) return ''
		return member.nickname + (member.is_me ? '（我）' : '')
	})

	const summaryText = computed(() => {
		if (props.multiple) return `已选择 ${draftList.value.length} 位旅伴`
		return selectedName.value ? `当前选择：${selectedName.value}` : '请选择一位旅伴'
	})

	const confirmText = computed(() => {
		if (props.multiple) return `确定 · ${draftList.value.length} 人参与`
		return selectedName.value ? `确定 · ${selectedName.value}` : '确定'
	})

	function softColorByIndex(index) {
		return AVATAR_SOFT_COLORS[index % AVATAR_SOFT_COLORS.length]
	}

	function selectMember(openid) {
		if (!props.multiple) {
			draftSingle.value = openid
			return
		}

		const index = draftList.value.indexOf(openid)
		if (index > -1 && openid === props.lockedOpenid) {
			if (props.lockedMessage) uni.showToast({ title: props.lockedMessage, icon: 'none' })
			return
		}
		if (index > -1) draftList.value.splice(index, 1)
		else draftList.value.push(openid)
	}

	function selectAll() {
		draftList.value = props.members.map(m => m.openid)
	}

	function confirm() {
		if (props.multiple) {
			if (!draftList.value.length) {
				uni.showToast({ title: props.emptyMessage, icon: 'none' })
				return
			}
			const value = [...draftList.value]
			emit('update:modelValue', value)
			emit('confirm', value)
		} else {
			if (!draftSingle.value) {
				uni.showToast({ title: props.emptyMessage, icon: 'none' })
				return
			}
			emit('update:modelValue', draftSingle.value)
			emit('confirm', draftSingle.value)
		}
	}
</script>

<style lang="scss" scoped>
	.member-selector {
		display: flex;
		flex-direction: column;
		gap: 28rpx;
	}

	.member-summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 24rpx;
		color: $tm-text-2;
	}

	.member-all {
		color: $tm-primary;
	}

	.member-list {
		max-height: 48vh;
	}

	.member-row {
		display: flex;
		align-items: center;
		gap: 20rpx;
		padding: 8rpx 0;

		& + .member-row {
			margin-top: 28rpx;
		}
	}

	.member-name {
		flex: 1;
		min-width: 0;
		font-size: 26rpx;
		color: $tm-text;
	}

	.checkbox {
		width: 42rpx;
		height: 42rpx;
		border-radius: 14rpx;
		border: 2rpx solid #D9D5CF;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;

		&.is-checked {
			background: $tm-primary;
			border-color: $tm-primary;
		}
	}

	.checkbox-icon {
		width: 28rpx;
		height: 28rpx;
	}

	.radio {
		width: 42rpx;
		height: 42rpx;
		border-radius: 50%;
		border: 2rpx solid #D9D5CF;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;

		&.is-checked {
			border-color: $tm-primary;
		}
	}

	.radio-dot {
		width: 22rpx;
		height: 22rpx;
		border-radius: 50%;
		background: $tm-primary;
	}
</style>