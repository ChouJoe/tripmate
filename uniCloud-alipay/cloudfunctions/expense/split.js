// 分摊算法（R7）：与前端 utils/split.js 保持完全一致。
// 平均分摊：尾差归付款人；自定义分摊：总和必须等于总额；按份额分摊：按份数占比，尾差用最大余数法。
'use strict'

const MAX_SHARE_COUNT = 99

function normalizeParticipants(payer, shareOpenids) {
  const list = [...(Array.isArray(shareOpenids) ? shareOpenids : []), payer].filter(Boolean)
  return [...new Set(list.map((o) => String(o)))]
}

function allocateAverage(amountFen, participantOpenids, payerOpenid) {
  const unique = normalizeParticipants(payerOpenid, participantOpenids)
  if (!unique.length) return []
  const n = unique.length
  const base = Math.floor(amountFen / n)
  const remainder = amountFen - base * n
  return unique.map((openid) => ({
    openid,
    amount_fen: base + (openid === payerOpenid ? remainder : 0)
  }))
}

function validateCustomShares(amountFen, unique, sharesMap) {
  const shares = []
  let sum = 0
  for (const openid of unique) {
    const raw = sharesMap && sharesMap[openid] !== undefined ? sharesMap[openid] : 0
    const value = Number(raw)
    if (!Number.isSafeInteger(value) || value < 0) {
      return { ok: false, shares: [], sum: 0, error: '分摊金额必须是非负整数分' }
    }
    shares.push({ openid, amount_fen: value })
    sum += value
  }
  if (sum !== amountFen) {
    return { ok: false, shares: [], sum, error: '分摊金额总和必须等于消费总额' }
  }
  return { ok: true, shares, sum, error: '' }
}

function normalizeShareCounts(participantOpenids, countsMap) {
  const counts = {}
  let totalWeight = 0
  for (const openid of participantOpenids) {
    const raw = countsMap && countsMap[openid] !== undefined ? countsMap[openid] : 0
    const value = Number(raw)
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SHARE_COUNT) {
      return { ok: false, counts: {}, totalWeight: 0, error: `份额必须是 0-${MAX_SHARE_COUNT} 的整数` }
    }
    counts[openid] = value
    totalWeight += value
  }
  if (totalWeight <= 0) {
    return { ok: false, counts: {}, totalWeight: 0, error: '请至少给一位成员分配份额' }
  }
  return { ok: true, counts, totalWeight, error: '' }
}

function allocateWeighted(amountFen, participantOpenids, counts, totalWeight) {
  const rows = participantOpenids.map((openid, idx) => {
    const weight = counts[openid] || 0
    const numerator = amountFen * weight
    const base = Math.floor(numerator / totalWeight)
    return {
      openid,
      amount_fen: base,
      weight,
      rem: numerator - base * totalWeight,
      idx
    }
  })
  let remainder = amountFen - rows.reduce((s, r) => s + r.amount_fen, 0)
  const order = rows
    .filter((r) => r.weight > 0)
    .sort((a, b) => b.rem - a.rem || a.idx - b.idx)
  let i = 0
  while (remainder > 0 && order.length) {
    order[i % order.length].amount_fen += 1
    remainder -= 1
    i += 1
  }
  return rows.map(({ openid, amount_fen }) => ({ openid, amount_fen }))
}

function allocateShares({ amountFen, payer, splitMode, shareOpenids, sharesMap, countsMap }) {
  const unique = normalizeParticipants(payer, shareOpenids)
  if (!unique.length) return { ok: false, shares: [], participantOpenids: [], counts: {}, error: '至少选择一名分摊成员' }

  if (splitMode === 'custom') {
    const result = validateCustomShares(amountFen, unique, sharesMap)
    if (!result.ok) return { ok: false, shares: [], participantOpenids: [], counts: {}, error: result.error }
    const positive = result.shares.filter((s) => s.amount_fen > 0)
    return {
      ok: true,
      shares: positive,
      participantOpenids: positive.map((s) => s.openid),
      counts: {},
      error: ''
    }
  }

  if (splitMode === 'shares') {
    const result = normalizeShareCounts(unique, countsMap)
    if (!result.ok) return { ok: false, shares: [], participantOpenids: [], counts: {}, error: result.error }
    const shares = allocateWeighted(amountFen, unique, result.counts, result.totalWeight)
    const positive = shares.filter((s) => s.amount_fen > 0)
    return {
      ok: true,
      shares: positive,
      participantOpenids: positive.map((s) => s.openid),
      counts: result.counts,
      error: ''
    }
  }

  const shares = allocateAverage(amountFen, unique, payer)
  const positive = shares.filter((s) => s.amount_fen > 0)
  return {
    ok: true,
    shares: positive,
    participantOpenids: positive.map((s) => s.openid),
    counts: {},
    error: ''
  }
}

function participantCount(shares) {
  return (shares || []).filter((s) => Number(s.amount_fen) > 0).length
}

module.exports = {
  MAX_SHARE_COUNT,
  normalizeParticipants,
  allocateAverage,
  validateCustomShares,
  normalizeShareCounts,
  allocateWeighted,
  allocateShares,
  participantCount
}