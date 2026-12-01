<template>
	<view class="page">
		<tm-nav title="加入旅行" back />

		<view class="container" v-if="trip">
			<view class="card trip-card">
				<image class="trip-cover" :src="trip.cover || DEFAULT_COVER" mode="aspectFill" />
				<view class="trip-name">{{ trip.name }}</view>
				<view class="trip-meta text-secondary text-sm">
					<text>{{ trip.destination || '未填目的地' }}</text>
					<text v-if="trip.start_date"> · {{ trip.start_date }} ~ {{ trip.end_date }}</text>
				</view>
				<view class="trip-owner text-secondary text-sm">发起人：{{ ownerName }}</view>

				<view class="divider" />

				<view class="members-label text-secondary text-sm">已加入成员（{{ member_list.length }}）</view>
				<view class="avatars">
					<view v-for="m in member_list" :key="m.openid" class="avatar-col">
						<tm-avatar :src="m.avatar" :name="m.nickname" :size="72" />
						<text class="avatar-name text-xs">{{ m.nickname }}</text>
					</view>
				</view>
			</view>
		</view>

		<view v-else-if="loading" class="container skeleton-join">
			<view class="card trip-card">
				<tm-skeleton height="260rpx" radius="24rpx" />
				<tm-skeleton width="300rpx" height="38rpx" radius="10rpx" />
				<tm-skeleton width="380rpx" height="24rpx" radius="6rpx" />
				<tm-skeleton width="240rpx" height="24rpx" radius="6rpx" />
				<view class="divider"></view>
				<tm-skeleton width="220rpx" height="24rpx" radius="6rpx" />
				<view class="avatars">
					<view class="avatar-col" v-for="i in 4" :key="i">
						<tm-skeleton width="72rpx" height="72rpx" circle />
						<tm-skeleton width="72rpx" height="18rpx" radius="4rpx" />
					</view>
				</view>
			</view>
		</view>

		<view v-else class="empty-tip tm-empty-holder">
			<tm-empty icon="🔍" title="找不到该旅行" desc="邀请链接可能已失效，请让发起人重新分享" />
		</view>

		<view class="bottom-bar" v-if="trip">
			<tm-button
				variant="primary"
				:loading="joining"
				loading-text="加入中…"
				text="加入这次旅行"
				@click="join"
			/>
		</view>

		<tm-profile-sheet :show="profileGate.show.value" @saved="profileGate.pass" @skip="profileGate.skip" @close="profileGate.close" />
	</view>
</template>

<script setup>
	import { ref, computed } from 'vue'
	import { onLoad } from '@dcloudio/uni-app'
	import { callFun, ensureLogin } from '@/utils/api.js'
	import { invalidateMembersCache } from '@/utils/tripCache.js'
	import { useProfileGate } from '@/utils/profile.js'

	const DEFAULT_COVER = '/static/defaultView.png'
	const trip = ref(null)
	const loading = ref(true)
	const joining = ref(false)
	const profileGate = useProfileGate()
	const ownerName = computed(() => {
		if (!trip.value) return ''
		const m = trip.value.member_list.find(x => x.role === 'initiator')
		return m ? m.nickname : ''
	})

	const member_list = computed(() => trip.value ? trip.value.member_list : [])

	onLoad(async (options) => {
		await ensureLogin()
		const trip_id = options.trip_id
		if (!trip_id) {
			loading.value = false
			return
		}
		loading.value = true
		const res = await callFun('trip', 'detail', { trip_id })
		if (res) trip.value = res
		loading.value = false
	})

	async function join() {
		profileGate.guard(performJoin)
	}

	async function performJoin() {
		if (joining.value) return
		joining.value = true
		// R3 幂等：已加入 → 直接进入详情
		const res = await callFun('trip', 'join', { trip_id: trip.value._id })
		joining.value = false
		if (res && res.joined) {
			invalidateMembersCache(trip.value._id)
			uni.redirectTo({ url: '/pages/trip/detail?trip_id=' + trip.value._id })
		}
	}
</script>

<style lang="scss" scoped>
	.skeleton-join {
		.trip-card {
			display: flex;
			flex-direction: column;
			gap: 18rpx;
		}

		.divider {
			width: 100%;
		}

		.avatars {
			margin-top: 4rpx;
		}
	}

	.trip-card {
		.trip-cover {
			width: 100%;
			height: 260rpx;
			border-radius: $tm-radius;
			background: $tm-primary-soft;
		}

		.trip-name {
			margin-top: 24rpx;
			font-size: 38rpx;
			font-weight: 800;
		}

		.trip-meta {
			margin-top: 8rpx;
		}

		.trip-owner {
			margin-top: 8rpx;
		}
	}

	.avatars {
		display: flex;
		flex-wrap: wrap;
		gap: 24rpx;
		margin-top: 20rpx;
	}

	.avatar-col {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8rpx;
	}

	.avatar-name {
		max-width: 100rpx;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.empty-tip {
		padding-top: 120rpx;
	}
</style>
