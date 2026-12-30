const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')
const augment = require('@waves/js-test-env/augment').default
const { fetchScriptInfo } = require('@waves/node-api-js/cjs/api-node/addresses')
require('ts-node/register/transpile-only')
const { broadcastBatch, pollAccounts } = require('../src/utils/nodeRequests')
const { getNetworkByte } = require('../src/utils')

const image = 'wavesplatform/waves-private-node:v1.7.1'
// Public genesis fixture for the disposable private chain.
const seed = 'waves private node seed with waves tokens'
const options = { credentials: 'same-origin' }

function docker(...args) {
    return execFileSync('docker', args, { encoding: 'utf8' }).trim()
}

async function waitForNode(base) {
    const deadline = Date.now() + 90000
    while (Date.now() < deadline) {
        const response = await fetch(base + '/node/version', { signal: AbortSignal.timeout(2000) }).catch(() => null)
        if (response?.ok) return (await response.json()).version
        await delay(500)
    }
    throw new Error('Private node did not start within 90 seconds')
}

async function readAccount(base, address) {
    const { promise, resolve, reject } = Promise.withResolvers()
    const timeout = setTimeout(() => reject(new Error('Account poll timed out')), 15000)
    const stop = pollAccounts([{ address }], base, options, (_, balance, scripted) => resolve({ balance, scripted }))
    try {
        return await promise
    } finally {
        clearTimeout(timeout)
        stop()
    }
}

test('IDE node requests and Ride deployment on ' + image, async t => {
    const id = docker('run', '--rm', '-d', '-p', '127.0.0.1::6869', image)
    t.after(() => { docker('stop', '-t', '3', id) })
    const base = 'http://' + docker('port', id, '6869/tcp')
    const version = await waitForNode(base)
    assert.equal(version, 'Waves v1.7.1')
    assert.equal(await getNetworkByte(base), 'R')
    t.diagnostic(version + ' on chain R')

    const repl = { env: { API_BASE: base, CHAIN_ID: 'R', SEED: seed, timeout: 90000, requestOptions: options } }
    augment(repl)
    const recipientSeed = 'waves ide private node recipient'
    const recipient = repl.wavesCrypto.address(recipientSeed, 'R')
    const valid = repl.transfer({ recipient, amount: 100000000 })
    const invalid = repl.transfer({ recipient, amount: 1, fee: 1 })
    const { ids, errors } = await broadcastBatch(base, [valid, invalid], options)
    assert.deepEqual(ids, [valid.id])
    assert.equal(errors.length, 1)
    assert.ok(errors[0].startsWith(invalid.id + ': '), errors[0])
    assert.match(errors[0], /fee/i)
    await repl.waitForTx(valid.id)
    assert.deepEqual(await readAccount(base, recipient), { balance: valid.amount, scripted: false })
    t.diagnostic('Confirmed transfer and rejected low-fee transaction')

    const script = repl.compile('{-# STDLIB_VERSION 10 #-}\n{-# CONTENT_TYPE EXPRESSION #-}\n{-# SCRIPT_TYPE ACCOUNT #-}\ntrue')
    const tx = repl.setScript({ script, fee: 1000000 }, recipientSeed)
    const sent = await repl.broadcast(tx)
    assert.equal(sent.id, tx.id)
    await repl.waitForTx(tx.id)
    const info = await fetchScriptInfo(base, recipient)
    assert.equal(info.script, tx.script)
    assert.equal(Number(info.extraFee), 0)
    t.diagnostic('Confirmed Ride v10 script, extra fee ' + info.extraFee)
    assert.deepEqual(await readAccount(base, recipient), { balance: valid.amount - tx.fee, scripted: true })

    const remove = repl.setScript({ script: null, fee: 1000000 }, recipientSeed)
    await repl.broadcast(remove)
    await repl.waitForTx(remove.id)
    assert.deepEqual(await readAccount(base, recipient), { balance: valid.amount - tx.fee - remove.fee, scripted: false })
    t.diagnostic('Confirmed script removal and final balance')
})
