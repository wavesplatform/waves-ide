const fs = require('node:fs');
const ts = require('typescript');
const generatedFile = require('./generated-file');
const resolveTypes = require('./resolve-types');

// Monaco 0.18 uses TypeScript 3.5 and a single global declaration file.
// Follow the ts-types barrel exports, including their private helper types.
const types = ts.createProgram([resolveTypes('@waves/ts-types')], { noLib: true, types: [] });

function declarations(source, include = () => true) {
    function flatten(statements) {
        return statements.map(statement => {
            if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) return '';
            if (ts.isModuleDeclaration(statement) && (statement.flags & ts.NodeFlags.GlobalAugmentation)) {
                return flatten(statement.body.statements);
            }
            if (!include(statement.name?.text)) return '';
            return statement.getFullText(source)
                .replace(/^(\s*)export (?=var |function |namespace )/m, '$1declare ')
                .replace(/^(\s*)export\s+/m, '$1');
        }).join('\n');
    }
    return flatten(source.statements);
}

function read(path) {
    return fs.readFileSync(path, 'utf8');
}

function moduleTypes(path, include) {
    return declarations(ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true), include);
}

const out = [
    ...types.getSourceFiles().map(source => declarations(source, name => name !== 'Omit')),
    moduleTypes(require.resolve('@waves/waves-transactions/dist/types.d.ts')),
    // WithId and WithProofs are already supplied by ts-types.
    moduleTypes(require.resolve('@waves/waves-transactions/dist/transactions.d.ts'),
        name => !['WithId', 'WithProofs'].includes(name)),
    moduleTypes(resolveTypes('@waves/node-api-js/cjs/nodeInteraction'),
        name => ['INodeRequestOptions', 'TxStatus'].includes(name)),
    moduleTypes(resolveTypes('@waves/js-test-env'), name => !['expect', 'chai'].includes(name)),
    read(resolveTypes('@types/mocha')),
    // Assertion signatures were introduced in TypeScript 3.7.
    read(resolveTypes('@types/chai')).replace(/: asserts [^;]+;/g, ': void;'),
    read(resolveTypes('@types/chai-as-promised')),
    read(resolveTypes('@waves/waveskeeper-types')),
    'declare const expect: Chai.ExpectStatic;'
];

generatedFile('src/json-data/test-typings.json', JSON.stringify(out.join('\n')));
