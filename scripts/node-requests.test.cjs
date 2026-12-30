const test = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: nextTurn } = require('node:timers/promises')
require('ts-node/register/transpile-only')
const { broadcastBatch, pollAccounts } = require('../src/utils/nodeRequests')
const { transactionExplorerUrl } = require('../src/utils')
const { NETWORKS } = require('../src/constants')
const url = 'https://node.invalid'
const options = { credentials: 'same-origin' }

test('batch broadcasts distinguish node rejections and network failures from successes', async t => {
    const txs = ['one', 'rejected', 'offline', 'two'].map(id => ({ id, type: 4 }))
    t.mock.method(global, 'fetch', async (endpoint, request) => {
        assert.equal(endpoint, url + '/transactions/broadcast')
        assert.equal(request.method, 'POST')
        assert.equal(request.credentials, options.credentials)
        const tx = JSON.parse(request.body)
        if (tx.id === 'offline') throw new TypeError('Failed to fetch')
        if (tx.id === 'rejected') return Response.json({ error: 1, message: 'Invalid', tx }, { status: 400 })
        return Response.json(tx)
    })
    const { ids, errors } = await broadcastBatch(url, txs, options)
    assert.deepEqual(ids, ['one', 'two'])
    assert.deepEqual(errors, ['rejected: {"error":1,"message":"Invalid"}', 'offline: Failed to fetch'])
})

test('polling continues past a failed account, retries and stops on disposal', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const logged = t.mock.method(console, 'error', () => {})
    let offline = true
    const fetch = t.mock.method(global, 'fetch', async (endpoint, request) => {
        assert.equal(request.credentials, options.credentials)
        if (offline && endpoint.endsWith('/balance/a')) throw new Error('offline')
        if (endpoint.includes('/balance/')) return Response.json({ balance: '42' })
        return Response.json({ extraFee: '0', script: endpoint.endsWith('/a') ? 'base64:CgEG/q1qpw==' : null })
    })
    const updates = []
    const stop = pollAccounts([{ address: 'a' }, { address: 'b' }], url, options,
        (account, balance, scripted) => updates.push([account.address, balance, scripted]))
    await nextTurn()
    assert.equal(logged.mock.callCount(), 1)
    assert.deepEqual(updates, [['b', 42, false]])
    offline = false
    t.mock.timers.tick(20000)
    await nextTurn()
    assert.deepEqual(updates.slice(1), [['a', 42, true], ['b', 42, false]])
    stop()
    t.mock.timers.tick(20000)
    assert.equal(fetch.mock.callCount(), 8)
})

test('changing nodes cancels both in-flight requests and ignores late results', async t => {
    const signals = []
    t.mock.method(global, 'fetch', async (_, { signal }) => {
        signals.push(signal)
        return Response.json({ balance: 12, extraFee: 1 })
    })
    const update = t.mock.fn()
    const stop = pollAccounts([{ address: 'a' }], url, options, update)
    await Promise.resolve()
    stop()
    await nextTurn()
    assert.equal(signals.length, 2)
    assert.ok(signals.every(signal => signal.aborted))
    assert.equal(update.mock.callCount(), 0)
})

test('built-in node URLs resolve locally with or without a trailing slash', async () => {
    for (const { url, explorer } of Object.values(NETWORKS)) {
        for (const suffix of ['', '/']) {
            assert.equal(await transactionExplorerUrl(url + suffix, 'a/b'), explorer + '/tx/a%2Fb')
        }
    }
})
