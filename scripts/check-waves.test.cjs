const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { check } = require('./check-waves.cjs')

function project(t, manifest, lock) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'waves-check-'))
    t.after(() => fs.rmSync(dir, { recursive: true }))
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest))
    if (typeof lock === 'string') fs.writeFileSync(path.join(dir, 'yarn.lock'), lock)
    else fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ packages: { '': manifest, ...lock } }))
    return dir
}

function release(latest, manifest = {}, tags = {}) {
    return { tags: { latest, ...tags }, manifest }
}

async function run(dirs, lookup = async () => release('2.0.0')) {
    const lines = []
    const code = await check(dirs, lookup, line => lines.push(line))
    return { code, output: lines.join('\n') }
}

test('nested npm versions and hoisted overrides have distinct diagnostics', async t => {
    const dir = project(t, { dependencies: { '@waves/a': '^2' } }, {
        'node_modules/@waves/a': { version: '2.0.0' },
        'node_modules/x': { version: '1.0.0', dependencies: { '@waves/a': '^1' } },
        'node_modules/x/node_modules/@waves/a': { version: '1.2.9-SNAPSHOT' },
        'node_modules/y': { version: '1.0.0', dependencies: { '@waves/a': '^1' } }
    })
    const { code, output } = await run([dir])
    assert.equal(code, 1)
    assert.match(output, /NOT LATEST, MULTIPLE VERSIONS, CONFLICT/)
    assert.match(output, /x@1.0.0 .* -> 1.2.9-SNAPSHOT/)
    assert.match(output, /y@1.0.0 .* -> 2.0.0 OUTSIDE RANGE/)
    assert.match(output, /Snapshots\n  @waves\/a@1.2.9-SNAPSHOT/)
})

test('Yarn combined descriptors resolve direct and transitive requests', async t => {
    const dir = project(t, { devDependencies: { '@waves/a': '^2' } }, `
__metadata:
  version: 10
"@waves/a@npm:2.0.0, @waves/a@npm:^2":
  version: 2.0.0
  resolution: "@waves/a@npm:2.0.0"
"jest-snapshot@npm:1":
  version: 1.0.0
  resolution: "jest-snapshot@npm:1.0.0"
  dependencies:
    "@waves/a": "npm:2.0.0"
`)
    assert.equal((await run([dir])).code, 0)
    const tagged = await run([dir], async () => release('2.0.0', {}, { snapshot: '2.0.0' }))
    assert.equal(tagged.code, 1)
    assert.match(tagged.output, /npm tag snapshot/)
})

test('missing packages and snapshot requests outside the Waves scope fail', async t => {
    const dir = project(t, { dependencies: { '@waves/a': '*', other: 'snapshot' } }, {})
    const { code, output } = await run([dir])
    assert.equal(code, 1)
    assert.match(output, /UNRESOLVED/)
    assert.match(output, /other@snapshot/)
})

test('registry errors take precedence over findings, with one lookup across projects', async t => {
    const dir = project(t, {}, { 'node_modules/@waves/a': { version: '2.0.0-snapshot' } })
    let calls = 0
    const { code, output } = await run([dir, dir], async () => {
        calls++
        throw Error('offline')
    })
    assert.equal(calls, 1)
    assert.equal(code, 2)
    assert.match(output, /ERROR offline/)
    assert.match(output, /Snapshots\n  @waves\/a@2.0.0-snapshot/)
})

test('actions distinguish compatible upgrades, removed dependencies and upstream blockers', async t => {
    const dir = project(t, {
        devDependencies: { '@waves/parent': '1.0.0' },
        overrides: { '@waves/blocked': '2.0.0' }
    }, {
        'node_modules/@waves/parent': {
            version: '1.0.0',
            dependencies: {
                '@waves/old': '1.0.0',
                '@waves/gone': '^1',
                '@waves/blocked': '^1',
                '@waves/allowed': '>=1'
            }
        },
        'node_modules/@waves/old': { version: '1.0.0' },
        'node_modules/@waves/gone': { version: '1.0.0' },
        'node_modules/@waves/blocked': { version: '2.0.0' },
        'node_modules/@waves/allowed': { version: '1.0.0' }
    })
    const { output, code } = await run([dir], async name => release('2.0.0', name === '@waves/parent' ? {
        repository: { url: 'git+https://github.com/wavesplatform/example.git#master' },
        dependencies: { '@waves/old': '^2', '@waves/blocked': '^1' },
        peerDependencies: { '@waves/allowed': '^1' }
    } : {}))
    assert.equal(code, 1)
    assert.match(output, /BUMP DIRECT  package.json devDependencies.@waves\/parent 1.0.0 -> 2.0.0/)
    assert.match(output, /REFRESH LOCKFILE  package-lock.json  @waves\/allowed/)
    assert.match(output, /REVIEW OVERRIDE  package.json overrides.@waves\/blocked/)
    assert.match(output, /UPGRADE PARENT  @waves\/parent 1.0.0 -> 2.0.0\n    allows @waves\/old 2.0.0, drops @waves\/gone/)
    assert.match(output, /Upstream release review — wavesplatform\/example/)
    assert.match(output, /PUBLISH NEW RELEASE  @waves\/parent@2.0.0  dependencies.@waves\/blocked \^1 excludes 2.0.0/)
    assert.match(output, /PUBLISH NEW RELEASE .*peerDependencies.@waves\/allowed .*only if upgrading this parent/)
    assert.doesNotMatch(output, /PUBLISH NEW RELEASE .*@waves\/(old|gone)/)
})

test('an ahead-of-latest snapshot needs review instead of an automatic downgrade', async t => {
    const dir = project(t, { dependencies: { '@waves/a': '3.0.0-snapshot.1' } }, {
        'node_modules/@waves/a': { version: '3.0.0-snapshot.1' }
    })
    const { output } = await run([dir])
    assert.match(output, /REVIEW SNAPSHOT  @waves\/a@3.0.0-snapshot.1/)
    assert.match(output, /REVIEW VERSION .*ahead of latest/)
    assert.doesNotMatch(output, /BUMP DIRECT/)
})

test('version-scoped overrides report upstream pins without masking unexpected conflicts', async t => {
    const manifest = {
        dependencies: { '@waves/a': '2.0.0' },
        overrides: { 'provider@1.2.0-beta.0': { '@waves/a': '$@waves/a' } }
    }
    const graph = version => ({
        'node_modules/@waves/a': { version: '2.0.0' },
        'node_modules/provider': { version, resolved: 'https://registry.npmjs.org/provider/-/provider.tgz',
            peerDependencies: { '@waves/a': '1.0.0' } }
    })
    const lookup = async name => name === 'provider'
        ? release('1.1.0', { peerDependencies: { '@waves/a': '1.0.0' } })
        : release('2.0.0')
    const result = await run([project(t, manifest, graph('1.2.0-beta.0'))], lookup)
    assert.equal(result.code, 0)
    assert.match(result.output, /1.0.0 -> 2.0.0 OVERRIDDEN/)
    assert.match(result.output, /PUBLISH NEW RELEASE/)
    assert.equal((await run([project(t, manifest, graph('1.2.0'))], lookup)).code, 1)
    manifest.overrides['provider@1.2.0-beta.0']['@waves/a'] = '1.0.0'
    const stale = await run([project(t, manifest, graph('1.2.0-beta.0'))], lookup)
    assert.equal(stale.code, 1)
    assert.match(stale.output, /OVERRIDE MISMATCH/)
})
