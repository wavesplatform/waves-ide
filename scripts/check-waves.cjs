#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const yaml = require('js-yaml')
const semver = require('semver')

const waves = name => name.startsWith('@waves/')
const snapshot = value => /(?:^|[^a-z])snapshot(?:[^a-z]|$)/i.test(value)
const stripProtocol = spec => spec.replace(/^npm:/, '')

function npmGraph(lock) {
    if (!lock.packages?.['']) throw Error('Expected npm lockfile v2 or v3')
    const packages = []
    for (const [location, pkg] of Object.entries(lock.packages)) {
        if (!location) continue
        const name = pkg.name || location.split('node_modules/').pop()
        packages.push({ ...pkg, name, location: location + '/' })
    }

    // Follow npm's nested node_modules lookup, including hoisted dependencies.
    function resolve(parent, name) {
        let dir = parent.location
        while (true) {
            const target = lock.packages[dir + 'node_modules/' + name]
            if (target) return target.version
            if (!dir) return
            dir = dir.slice(0, Math.max(0, dir.lastIndexOf('node_modules/')))
        }
    }
    return { packages, resolve }
}

function yarnGraph(lock) {
    if (!lock.__metadata) throw Error('Expected a modern Yarn lockfile')
    const packages = []
    const versions = new Map()
    for (const [key, pkg] of Object.entries(lock)) {
        if (key === '__metadata' || pkg.resolution.includes('@workspace:')) continue
        const name = pkg.resolution.slice(0, pkg.resolution.indexOf('@', 1))
        packages.push({ ...pkg, name })
        for (const descriptor of key.split(', ')) versions.set(descriptor, pkg.version)
    }
    function resolve(parent, name, spec) {
        return versions.get(name + '@npm:' + spec)
    }
    return { packages, resolve, yarn: true }
}

function readProject(dir) {
    const read = file => fs.readFileSync(path.join(dir, file), 'utf8')
    const manifest = JSON.parse(read('package.json'))
    const graph = fs.existsSync(path.join(dir, 'package-lock.json'))
        ? npmGraph(JSON.parse(read('package-lock.json')))
        : yarnGraph(yaml.load(read('yarn.lock'), { schema: yaml.FAILSAFE_SCHEMA }))
    return { manifest, ...graph }
}

// Only accept overrides for the installed parent. Root requests must still match.
function scopedOverride(manifest, parent, name) {
    const override = manifest.overrides?.[parent]?.[name]
    if (typeof override !== 'string') return
    if (!override.startsWith('$')) return override
    const direct = override.slice(1)
    return manifest.dependencies?.[direct] ?? manifest.devDependencies?.[direct]
}

function inspect({ manifest, packages, resolve, yarn }) {
    const entries = new Map()
    const snapshots = new Set()
    function entry(name) {
        if (!entries.has(name)) entries.set(name, { versions: new Set(), requests: new Map() })
        return entries.get(name)
    }

    for (const { name, version } of packages) {
        if (snapshot(version)) snapshots.add(name + '@' + version)
        if (!waves(name)) continue
        if (!semver.valid(version)) throw Error('Missing or invalid locked version for ' + name)
        entry(name).versions.add(version)
    }

    const root = { ...manifest, location: '' }
    for (const pkg of [root, ...packages]) {
        const parent = pkg === root ? 'root' : pkg.name + '@' + pkg.version
        for (const field of [...fields, 'devDependencies']) {
            if (field === 'devDependencies' && pkg !== root) continue
            for (const [name, raw] of Object.entries(pkg[field] || {})) {
                const spec = stripProtocol(raw)
                if (snapshot(spec) && !snapshots.has(name + '@' + spec)) {
                    snapshots.add(parent + ' requests ' + name + '@' + spec)
                }
                if (!waves(name)) continue
                const peer = field === 'peerDependencies'
                const optional = field === 'optionalDependencies' || (peer && pkg.peerDependenciesMeta?.[name]?.optional)
                if (optional && !entries.get(name)?.versions.size) continue
                const item = entry(name)
                // Yarn records peer constraints separately from its resolved descriptors.
                const version = peer && yarn
                    ? [...item.versions].find(v => semver.satisfies(v, spec))
                    : resolve(pkg, name, spec)
                const mismatch = version && semver.validRange(spec) && !semver.satisfies(version, spec)
                const override = !yarn && pkg !== root && scopedOverride(manifest, parent, name)
                const overridden = override && version && semver.satisfies(version, override)
                const reason = !version ? 'UNRESOLVED' : override && !overridden ? 'OVERRIDE MISMATCH'
                    : mismatch ? overridden ? 'OVERRIDDEN' : 'OUTSIDE RANGE' : ''
                if (reason === 'OVERRIDDEN') item.overridden = true
                else if (reason) item.conflict = true
                if (pkg === root) item.direct = true
                const label = `${parent} (${field}) ${spec} -> ${version || '?'} ${reason}`.trim()
                item.requests.set(label, { pkg: pkg === root ? null : pkg, parent, field, spec, version, reason })
            }
        }
    }
    return { entries, snapshots, manifest, yarn }
}

const fields = ['dependencies', 'optionalDependencies', 'peerDependencies']
const accepts = (spec, version) => spec === 'latest' || semver.satisfies(version, stripProtocol(spec))

function actionReport({ entries, snapshots, manifest, yarn }, registry, print) {
    const groups = new Map()
    const actions = new Set()
    const lock = yarn ? 'yarn.lock' : 'package-lock.json'
    const overrides = yarn ? 'resolutions' : 'overrides'
    const parents = new Set()
    const upgrades = new Map()

    for (const [name, item] of entries) {
        const latest = registry.get(name)?.tags.latest
        if (!latest) continue
        const override = manifest[overrides]?.[name]
        if (override && (item.conflict || [...item.versions].some(v => v !== latest))) {
            actions.add(`REVIEW OVERRIDE  package.json ${overrides}.${name} = ${JSON.stringify(override)}`)
        }
        for (const { pkg, parent, field, spec, version, reason } of item.requests.values()) {
            if (version === latest && !reason) continue
            if (pkg && !accepts(spec, latest)) parents.add(pkg.name)
            if (!pkg && version !== latest) parents.add(name)
            const target = `${name} ${version || '?'} -> ${latest}`
            if (version && semver.gt(version, latest)) {
                actions.add(`REVIEW VERSION  ${parent} resolves ${name} ${version} ahead of latest ${latest}`)
            } else if (accepts(spec, latest)) {
                actions.add(`REFRESH LOCKFILE  ${lock}  ${target} (${parent} allows ${spec})`)
            } else if (!semver.validRange(spec)) {
                actions.add(`REVIEW VERSION  ${parent} ${field}.${name} ${spec}, latest ${latest}`)
            } else if (!pkg) {
                actions.add(`BUMP DIRECT  package.json ${field}.${name} ${spec} -> ${latest}`)
            } else {
                const release = registry.get(pkg.name)
                if (!release) {
                    actions.add(`REVIEW VERSION  ${parent} requires ${name} ${spec}, parent metadata unavailable`)
                    continue
                }
                const next = release.tags.latest
                const specs = fields.map(key => release.manifest[key]?.[name]).filter(Boolean)
                if (semver.valid(pkg.version) && semver.gt(next, pkg.version) && specs.every(s => accepts(s, latest))) {
                    const why = specs.length ? `allows ${name} ${latest}` : `drops ${name}`
                    if (!upgrades.has(pkg.name)) upgrades.set(pkg.name, { versions: new Set(), reasons: new Set() })
                    const upgrade = upgrades.get(pkg.name)
                    upgrade.versions.add(pkg.version)
                    upgrade.reasons.add(why)
                }
            }
        }
    }

    for (const [name, { versions, reasons }] of upgrades) {
        const current = [...versions].sort(semver.compare).join(', ')
        const next = registry.get(name).tags.latest
        actions.add(`UPGRADE PARENT  ${name} ${current} -> ${next}
    ${[...reasons].sort().join(', ')}`)
    }

    // A newer parent can introduce a blocker that is absent from the current lock.
    for (const parent of parents) {
        const release = registry.get(parent)
        if (!release) continue
        const pkg = release.manifest
        const url = pkg.repository?.url || pkg.repository || ''
        const repo = String(url).match(/github\.com[/:]([^/#]+\/[^/#]+)/)?.[1].replace(/\.git$/, '') || parent
        for (const field of fields) {
            for (const [name, spec] of Object.entries(pkg[field] || {})) {
                if (!entries.has(name)) continue
                const latest = registry.get(name)?.tags.latest
                if (!latest || accepts(spec, latest)) continue
                if (!groups.has(repo)) groups.set(repo, new Set())
                const action = semver.validRange(spec) ? 'PUBLISH NEW RELEASE' : 'REVIEW VERSION'
                const blocked = [...entries.get(name).requests.values()].some(request =>
                    request.pkg?.name === parent && !accepts(request.spec, latest))
                const context = blocked ? '' : ' (only if upgrading this parent)'
                const constraint = semver.validRange(spec) ? 'excludes' : 'check against'
                groups.get(repo).add(`${action}  ${parent}@${release.tags.latest}  ${field}.${name} ${spec} ${constraint} ${latest}${context}`)
            }
        }
    }
    for (const value of snapshots) actions.add('REVIEW SNAPSHOT  ' + value)
    if (actions.size) print('Local actions\n  ' + [...actions].sort().join('\n  '))
    for (const [repo, lines] of groups) print('Upstream release review — ' + repo + '\n  ' + [...lines].sort().join('\n  '))
}

async function registryRelease(name) {
    const response = await fetch('https://registry.npmjs.org/' + name.replace('/', '%2f'), {
        signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) throw Error('npm HTTP ' + response.status)
    const metadata = await response.json()
    const tags = metadata['dist-tags']
    if (!semver.valid(tags?.latest)) throw Error('Missing npm latest tag')
    const manifest = metadata.versions?.[tags.latest]
    if (!manifest) throw Error('Missing latest manifest')
    return { tags, manifest }
}

async function check(dirs, lookup = registryRelease, print = console.log) {
    let status = 0
    const cache = new Map()
    for (const dir of dirs) {
        print('\n' + path.resolve(dir))
        let report
        try {
            report = inspect(readProject(dir))
        } catch (error) {
            print('ERROR ' + error.message)
            status = 2
            continue
        }
        const { entries, snapshots } = report
        const names = [...entries.keys()].sort()
        const lookups = new Set(names)
        for (const item of entries.values()) {
            for (const { pkg } of item.requests.values()) {
                if (pkg && (pkg.resolution?.includes('@npm:') || pkg.resolved?.startsWith('https://registry.npmjs.org/'))) lookups.add(pkg.name)
            }
        }
        const registry = new Map()
        const errors = new Map()
        await Promise.all([...lookups].map(async name => {
            if (!cache.has(name)) cache.set(name, Promise.resolve().then(() => lookup(name)))
            try {
                registry.set(name, await cache.get(name))
            } catch (error) {
                errors.set(name, error.message)
                status = 2
            }
        }))
        for (const [name, error] of errors) print(`ERROR ${error} (${name})`)
        let issues = 0
        for (const name of names) {
            const item = entries.get(name)
            const versions = [...item.versions].sort(semver.compare)
            const tags = registry.get(name)?.tags
            const flags = []
            if (!tags) {
                flags.push('LOOKUP FAILED')
            } else {
                if (versions.some(v => v !== tags.latest)) flags.push('NOT LATEST')
                for (const [tag, version] of Object.entries(tags)) {
                    if (snapshot(tag) && item.versions.has(version)) {
                        snapshots.delete(name + '@' + version)
                        snapshots.add(name + '@' + version + ' (npm tag ' + tag + ')')
                    }
                }
            }
            if (versions.length > 1) flags.push('MULTIPLE VERSIONS')
            if (item.conflict) flags.push('CONFLICT')
            if (flags.length) issues++
            if (item.overridden) flags.push('OVERRIDDEN')
            const kind = item.direct ? 'direct' : 'transitive'
            const locked = versions.join(', ') || '?'
            print(`${name} [${kind}] ${locked} | latest ${tags?.latest || '?'} | ${flags.join(', ') || 'OK'}`)
            if (flags.length) for (const request of item.requests.keys()) print('  ' + request)
        }
        print(`${names.length} Waves packages, ${issues} with version or lookup issues`)
        print(snapshots.size ? 'Snapshots\n  ' + [...snapshots].sort().join('\n  ') : 'No snapshots')
        actionReport(report, registry, print)
        if (issues || snapshots.size) status = Math.max(status, 1)
    }
    return status
}

module.exports = { check }
if (require.main === module) {
    const dirs = process.argv.slice(2)
    check(dirs.length ? dirs : ['.']).then(code => { process.exitCode = code }).catch(error => {
        console.error(error)
        process.exitCode = 2
    })
}
