const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('monaco-editor/esm/vs/language/typescript/lib/typescriptServices.js')
const { lib_es6_dts } = require('monaco-editor/esm/vs/language/typescript/lib/lib.js')

test('Monaco resolves test environment declarations and transaction completions', () => {
    const files = {
        'lib.d.ts': lib_es6_dts,
        'env.d.ts': require('../src/json-data/test-typings.json'),
        'test.js': 'const tx = transfer({recipient: "address", amount: 1}); tx.amount'
    }
    const service = ts.createLanguageService({
        getCompilationSettings: () => ({ target: ts.ScriptTarget.ES2015, allowJs: true, checkJs: true, types: [] }),
        getScriptFileNames: () => Object.keys(files),
        getCurrentDirectory: () => '',
        getDefaultLibFileName: () => 'lib.d.ts',
        getScriptVersion: () => '1',
        getScriptSnapshot: name => files[name] && ({
            getText: (start, end) => files[name].slice(start, end),
            getLength: () => files[name].length,
            getChangeRange: () => undefined
        })
    })
    for (const name of ['env.d.ts', 'test.js']) {
        const diagnostics = [...service.getSyntacticDiagnostics(name), ...service.getSemanticDiagnostics(name)]
        assert.deepEqual(diagnostics.map(d => d.messageText), [])
    }
    const completions = service.getCompletionsAtPosition('test.js', files['test.js'].indexOf('.amount') + 1, {})
    const names = completions.entries.map(entry => entry.name)
    for (const name of ['recipient', 'amount', 'id']) assert.ok(names.includes(name), name)
})
