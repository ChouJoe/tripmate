// 金额解析与校验（R14）：与前端 utils/money.js 保持同一口径。
'use strict'

const MAX_AMOUNT_FEN = 100000000

function parseYuanInput(value, options = {}) {
  const raw = String(value === undefined || value === null ? '' : value).trim()
  if (!raw) return { ok: false, fen: 0, error: '请输入金额' }
  if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{0,2})?$/.test(raw)) {
    return { ok: false, fen: 0, error: '金额格式不正确，最多两位小数' }
  }
  const [intPart, fracRaw = ''] = raw.split('.')
  const fracPart = (fracRaw + '00').slice(0, 2)
  const fen = Number(intPart) * 100 + Number(fracPart)
  if (!Number.isSafeInteger(fen)) return { ok: false, fen: 0, error: '金额格式不正确' }
  if (fen === 0 && options.allowZero) return { ok: true, fen: 0, error: '' }
  if (fen <= 0) return { ok: false, fen: 0, error: '金额必须大于 0' }
  if (fen > MAX_AMOUNT_FEN) return { ok: false, fen: 0, error: '金额不能超过 1,000,000 元' }
  return { ok: true, fen, error: '' }
}

function isValidFen(fen) {
  return Number.isSafeInteger(fen) && fen > 0 && fen <= MAX_AMOUNT_FEN
}

module.exports = { MAX_AMOUNT_FEN, parseYuanInput, isValidFen }
