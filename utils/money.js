// 金额解析与校验（R14）：所有金额以「分」整数参与计算。
export const MAX_AMOUNT_FEN = 100000000 // 1,000,000.00 元

/**
 * 严格解析用户输入的元金额。
 * 只接受非负、最多 7 位整数、最多 2 位小数，禁止逗号/科学计数法/负号。
 * @param {string|number} value
 * @returns {{ ok: boolean, fen: number, error: string }}
 */
export function parseYuanInput(value, { allowZero = false } = {}) {
	const raw = String(value === undefined || value === null ? '' : value).trim()
	if (!raw) return { ok: false, fen: 0, error: '请输入金额' }
	if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{0,2})?$/.test(raw)) {
		return { ok: false, fen: 0, error: '金额格式不正确，最多两位小数' }
	}
	const [intPart, fracRaw = ''] = raw.split('.')
	const fracPart = (fracRaw + '00').slice(0, 2)
	const fen = Number(intPart) * 100 + Number(fracPart)
	if (!Number.isSafeInteger(fen)) return { ok: false, fen: 0, error: '金额格式不正确' }
	if (fen === 0 && allowZero) return { ok: true, fen: 0, error: '' }
	if (fen <= 0) return { ok: false, fen: 0, error: '金额必须大于 0' }
	if (fen > MAX_AMOUNT_FEN) return { ok: false, fen: 0, error: '金额不能超过 1,000,000 元' }
	return { ok: true, fen, error: '' }
}

export function isValidFen(fen) {
	return Number.isSafeInteger(fen) && fen > 0 && fen <= MAX_AMOUNT_FEN
}

export function fenToYuanInput(fen) {
	const n = Number(fen)
	if (!Number.isFinite(n) || n < 0) return ''
	return (Math.round(n) / 100).toFixed(2)
}
