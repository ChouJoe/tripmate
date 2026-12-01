<template>
	<tm-sheet
			:show="show"
			title="完善资料"
			subtitle="设置头像和昵称，方便旅伴认出你"
			@close="emit('close')"
		>
			<view class="profile-body">
				<view class="avatar-block">
					<button class="avatar-btn" open-type="chooseAvatar" @chooseavatar="onChooseAvatar">
						<image v-if="displayAvatar" class="avatar-img" :src="displayAvatar" mode="aspectFill" />
						<view v-else class="avatar-empty">
							<uni-icons type="camera-filled" size="26" color="#FF8A5B" />
						</view>
					</button>
					<view class="avatar-badge">
						<uni-icons type="plus" size="12" color="#ffffff" />
					</view>
					<text class="avatar-tip">点击选择头像</text>
				</view>

				<view class="nick-field">
					<input
						class="nick-input"
						type="nickname"
						:value="nickname"
						placeholder="请输入昵称"
						maxlength="20"
						placeholder-class="nick-ph"
						@input="onNickInput"
						@blur="onNickBlur"
					/>
				</view>

				<view class="sheet-actions">
					<tm-button
						variant="primary"
						text="保存资料"
						:disabled="!nickname.trim()"
						:loading="saving"
						loading-text="保存中…"
						@click="save"
					/>
					<text class="skip-link" @click="emit('skip')">暂时跳过</text>
				</view>
			</view>
	</tm-sheet>
</template>

<script setup>
	import { ref, watch, computed } from 'vue'
	import { callFun, uploadFile, resolveFileURL, showLoading, hideLoading } from '@/utils/api.js'
	import { userStore } from '@/store/index.js'
	import { isDefaultNickname } from '@/utils/profile.js'
	import { clearMembersCache } from '@/utils/tripCache.js'

	const props = defineProps({
		show: { type: Boolean, default: false }
	})
	const emit = defineEmits(['close', 'saved', 'skip'])

	const avatar = ref('')
	const nickname = ref('')
	const saving = ref(false)
	const displayAvatar = computed(() => avatar.value)
	let avatarResolveVersion = 0

	watch(
		() => props.show,
		async (v) => {
			if (!v) return
			const version = ++avatarResolveVersion
			const u = userStore.user || {}
		const resolvedAvatar = await resolveFileURL(u.avatar || '')
			if (version === avatarResolveVersion) avatar.value = resolvedAvatar
			nickname.value = isDefaultNickname(u.nickname) ? '' : (u.nickname || '')
		},
		{ immediate: true }
	)

	function onNickInput(e) {
		nickname.value = e.detail.value || ''
	}

	function onNickBlur(e) {
		nickname.value = (e.detail.value || '').trim()
	}

	function onChooseAvatar(e) {
		const temp = e.detail.avatarUrl
		if (!temp) return
		showLoading('上传头像…')
		uni.compressImage({
			src: temp,
			quality: 80,
			success: async (r) => {
				const fileID = await uploadFile(r.tempFilePath, 'avatars/' + (userStore.user ? userStore.user.openid : 'u') + '_' + Date.now() + '.jpg')
				await finalizeAvatar(fileID)
			},
			fail: async () => {
				const fileID = await uploadFile(temp, 'avatars/' + (userStore.user ? userStore.user.openid : 'u') + '_' + Date.now() + '.jpg')
				await finalizeAvatar(fileID)
			}
		})
	}

	async function finalizeAvatar(fileID) {
		hideLoading()
		if (!fileID) return
		avatar.value = await resolveFileURL(fileID)
		const res = await callFun('user', 'updateProfile', { avatar: fileID })
		if (res) {
			avatar.value = await resolveFileURL(res.avatar || fileID)
			userStore.set(res)
			clearMembersCache()
		}
	}

	async function save() {
		const name = nickname.value.trim()
		if (!name || saving.value) return
		saving.value = true
		showLoading('保存中…')
		const res = await callFun('user', 'updateProfile', { nickname: name })
		hideLoading()
		saving.value = false
		if (res) {
			userStore.set(res)
			clearMembersCache()
			uni.showToast({ title: '已保存', icon: 'success' })
			emit('saved')
		}
	}
</script>

<style lang="scss" scoped>
	.profile-body {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.avatar-block {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.avatar-btn {
		width: 144rpx;
		height: 144rpx;
		padding: 0;
		border-radius: 50%;
		overflow: hidden;
		background: #fff0e8;
		border: none;
		flex-shrink: 0;

		&::after {
			border: none;
		}
	}

	.avatar-img {
		width: 100%;
		height: 100%;
	}

	.avatar-empty {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		background: #fff0e8;
	}

	.avatar-badge {
		position: absolute;
		right: 6rpx;
		top: 104rpx;
		width: 40rpx;
		height: 40rpx;
		border-radius: 50%;
		background: $tm-primary;
		border: 4rpx solid #fff;
		display: flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
	}

	.avatar-tip {
		margin-top: 16rpx;
		font-size: 22rpx;
		color: $tm-text-2;
	}

	.nick-field {
		width: 100%;
		margin-top: 36rpx;
		padding: 0 28rpx;
		height: 96rpx;
		box-sizing: border-box;
		background: $tm-bg;
		border-radius: $tm-radius;
	}

	.nick-input {
		width: 100%;
		height: 96rpx;
		font-size: 30rpx;
		color: $tm-text;
	}

	.nick-ph {
		color: #b8b6b2;
	}

	.sheet-actions {
		width: 100%;
		margin-top: 40rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 24rpx;
	}

	.skip-link {
		font-size: 26rpx;
		color: $tm-text-2;
		padding: 8rpx 24rpx;
	}
</style>
