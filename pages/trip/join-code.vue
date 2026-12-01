<template>
	<view class="page">
		<tm-nav title="加入旅行" back align="left" />
		<view class="container">
			<view class="hero">
				<text class="title">输入邀请码</text>
				<text class="subtitle">输入旅伴分享的 8 位邀请码，加入这次旅行。</text>
			</view>

			<view class="code-card">
				<input
					class="code-input"
					:value="code"
					maxlength="8"
					placeholder="请输入邀请码"
					placeholder-class="placeholder"
					confirm-type="done"
					@input="onInput"
					@confirm="submit"
				/>
				<text class="hint">邀请码不区分大小写</text>
			</view>

			<tm-button
				class="submit-button"
				variant="primary"
				block
				:loading="loading"
				loading-text="加入中…"
				text="加入旅行"
				@click="submit"
			/>
		</view>

		<tm-profile-sheet :show="profileGate.show.value" @saved="profileGate.pass" @skip="profileGate.skip" @close="profileGate.close" />
	</view>
</template>

<script setup>
	import { ref } from 'vue'
	import { callFun } from '@/utils/api.js'
	import { invalidateMembersCache } from '@/utils/tripCache.js'
	import { useProfileGate } from '@/utils/profile.js'

	const code = ref('')
	const loading = ref(false)
	const profileGate = useProfileGate()

	function normalizeCode(value) {
		return String(value || '').trim().toUpperCase().slice(0, 8)
	}

	function onInput(event) {
		code.value = normalizeCode(event.detail.value)
	}

	function submit() {
		profileGate.guard(performJoin)
	}

	async function performJoin() {
		if (loading.value) return
		const normalized = normalizeCode(code.value)
		if (!normalized) {
			uni.showToast({ title: '请输入邀请码', icon: 'none' })
			return
		}
		loading.value = true
		const res = await callFun('trip', 'joinByCode', { code: normalized })
		loading.value = false
		if (res && res.joined && res._id) {
			invalidateMembersCache(res._id)
			uni.redirectTo({ url: '/pages/trip/detail?trip_id=' + res._id })
		}
	}
</script>

<style lang="scss" scoped>
	.container {
		padding: 60rpx 40rpx;
	}

	.hero {
		.title {
			display: block;
			font-size: 52rpx;
			font-weight: 700;
			color: $tm-text;
		}

		.subtitle {
			display: block;
			margin-top: 18rpx;
			font-size: 26rpx;
			line-height: 1.5;
			color: $tm-text-2;
		}
	}

	.code-card {
		margin-top: 56rpx;
		padding: 34rpx 30rpx 26rpx;
		background: $tm-card;
		border: 2rpx solid $tm-divider;
		border-radius: $tm-radius;
	}

	.code-input {
		width: 100%;
		height: 92rpx;
		box-sizing: border-box;
		font-size: 48rpx;
		font-weight: 700;
		letter-spacing: 8rpx;
		text-align: center;
		color: $tm-text;
	}

	.placeholder {
		font-size: 30rpx;
		font-weight: 400;
		letter-spacing: 0;
		color: $tm-text-2;
	}

	.hint {
		display: block;
		margin-top: 18rpx;
		font-size: 22rpx;
		text-align: center;
		color: $tm-text-2;
	}

	.submit-button {
		margin-top: 44rpx;
	}
</style>
