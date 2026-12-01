import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { parseYuanInput, isValidFen } from '../utils/money.js'
import { allocateAverage, allocateShares, participantCount } from '../utils/split.js'

const require = createRequire(import.meta.url)
const backendMoney = require('../uniCloud-alipay/cloudfunctions/expense/money.js')
const backendSplit = require('../uniCloud-alipay/cloudfunctions/expense/split.js')

function amounts(shares) {
	return shares.map((s) => s.amount_fen)
}

// ---- money ----
for (const [input, expected] of [
	['0.01', 1],
	['1', 100],
	['1.9', 190],
	['1.99', 199],
	['999999.99', 99999999],
	['1000000', 100000000]
]) {
	const r = parseYuanInput(input)
	assert.equal(r.ok, true, input)
	assert.equal(r.fen, expected, input)
	assert.equal(backendMoney.parseYuanInput(input).fen, expected, 'backend ' + input)
}

for (const input of ['', '0', '-1', '1.999', '1,000', 'Infinity', 'NaN', '1e3', '1000000.01', '00.5']) {
	assert.equal(parseYuanInput(input).ok, false, input)
	assert.equal(backendMoney.parseYuanInput(input).ok, false, 'backend ' + input)
}
assert.equal(isValidFen(0), false)
assert.equal(isValidFen(1), true)
assert.equal(isValidFen(1.5), false)
assert.equal(isValidFen(100000001), false)
assert.equal(parseYuanInput('0', { allowZero: true }).ok, true)
assert.equal(backendMoney.parseYuanInput('0', { allowZero: true }).ok, true)

// ---- average split: remainder belongs to payer ----
const cases = [
	{ payer: 'a', expected: [34, 33, 33] },
	{ payer: 'b', expected: [33, 34, 33] },
	{ payer: 'c', expected: [33, 33, 34] }
]
for (const c of cases) {
	const shares = allocateAverage(100, ['a', 'b', 'c'], c.payer)
	assert.deepEqual(amounts(shares), c.expected, 'payer ' + c.payer)
	assert.deepEqual(
		backendSplit.allocateAverage(100, ['a', 'b', 'c'], c.payer).map((s) => s.amount_fen),
		c.expected,
		'backend payer ' + c.payer
	)
}

assert.deepEqual(amounts(allocateAverage(1, ['a', 'b', 'c'], 'b')), [0, 1, 0])
assert.deepEqual(amounts(allocateAverage(10000, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'd')), [1428, 1428, 1428, 1432, 1428, 1428, 1428])

// ---- custom split ----
const customOk = allocateShares({
	amountFen: 10000,
	payer: 'a',
	splitMode: 'custom',
	shareOpenids: ['a', 'b', 'c'],
	sharesMap: { a: 3333, b: 3333, c: 3334 }
})
assert.equal(customOk.ok, true)
assert.equal(customOk.shares.reduce((s, x) => s + x.amount_fen, 0), 10000)
assert.equal(customOk.participantOpenids.length, 3)
assert.equal(participantCount(customOk.shares), 3)

const customZeroPayer = allocateShares({
	amountFen: 10000,
	payer: 'a',
	splitMode: 'custom',
	shareOpenids: ['a', 'b', 'c'],
	sharesMap: { a: 0, b: 5000, c: 5000 }
})
assert.equal(customZeroPayer.ok, true)
assert.deepEqual(customZeroPayer.participantOpenids, ['b', 'c'])
assert.equal(participantCount(customZeroPayer.shares), 2)

const customBad = allocateShares({
	amountFen: 10000,
	payer: 'a',
	splitMode: 'custom',
	shareOpenids: ['a', 'b', 'c'],
	sharesMap: { a: 3333, b: 3333, c: 3333 }
})
assert.equal(customBad.ok, false)

// ---- shares split（按份额分摊）----
const sharesOk = allocateShares({
	amountFen: 300,
	payer: 'a',
	splitMode: 'shares',
	shareOpenids: ['a', 'b'],
	countsMap: { a: 2, b: 1 }
})
assert.equal(sharesOk.ok, true)
assert.deepEqual(amounts(sharesOk.shares), [200, 100])
assert.deepEqual(sharesOk.participantOpenids, ['a', 'b'])
assert.equal(participantCount(sharesOk.shares), 2)

// 尾差用最大余数法，平分时按成员顺序
assert.deepEqual(
	amounts(allocateShares({
		amountFen: 100,
		payer: 'a',
		splitMode: 'shares',
		shareOpenids: ['a', 'b', 'c'],
		countsMap: { a: 1, b: 1, c: 1 }
	}).shares),
	[34, 33, 33]
)

// 2:1 时余数给份数多的一方
assert.deepEqual(
	amounts(allocateShares({
		amountFen: 100,
		payer: 'a',
		splitMode: 'shares',
		shareOpenids: ['a', 'b'],
		countsMap: { a: 2, b: 1 }
	}).shares),
	[67, 33]
)

// 0 份成员不参与分摊
const sharesZeroPayer = allocateShares({
	amountFen: 100,
	payer: 'a',
	splitMode: 'shares',
	shareOpenids: ['a', 'b', 'c'],
	countsMap: { a: 0, b: 1, c: 1 }
})
assert.equal(sharesZeroPayer.ok, true)
assert.deepEqual(sharesZeroPayer.participantOpenids, ['b', 'c'])
assert.deepEqual(amounts(sharesZeroPayer.shares), [50, 50])

// 总份数为 0 / 非法份数
assert.equal(allocateShares({
	amountFen: 100, payer: 'a', splitMode: 'shares', shareOpenids: ['a', 'b'], countsMap: { a: 0, b: 0 }
}).ok, false)
assert.equal(allocateShares({
	amountFen: 100, payer: 'a', splitMode: 'shares', shareOpenids: ['a', 'b'], countsMap: { a: 1, b: 1.5 }
}).ok, false)

// ---- parity: frontend vs backend ----
const parityCases = [
	{ amountFen: 1, payer: 'a', splitMode: 'average', shareOpenids: ['a', 'b', 'c'], sharesMap: {} },
	{ amountFen: 100, payer: 'b', splitMode: 'average', shareOpenids: ['a', 'b', 'c'], sharesMap: {} },
	{ amountFen: 10000, payer: 'c', splitMode: 'custom', shareOpenids: ['a', 'b', 'c'], sharesMap: { a: 1000, b: 4000, c: 5000 } },
	{ amountFen: 100, payer: 'a', splitMode: 'shares', shareOpenids: ['a', 'b', 'c'], countsMap: { a: 2, b: 1, c: 1 } },
	{ amountFen: 1, payer: 'b', splitMode: 'shares', shareOpenids: ['a', 'b', 'c'], countsMap: { a: 0, b: 1, c: 1 } },
	{ amountFen: 9999, payer: 'c', splitMode: 'shares', shareOpenids: ['a', 'b', 'c'], countsMap: { a: 5, b: 3, c: 2 } }
]
for (const c of parityCases) {
	const f = allocateShares(c)
	const b = backendSplit.allocateShares(c)
	assert.deepEqual(f, b, JSON.stringify(c))
}

console.log('money & split tests passed')
