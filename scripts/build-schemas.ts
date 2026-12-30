import * as ts from 'typescript';
import resolveTypes = require('./resolve-types');
import * as fs from 'fs';
import { TType, TUnion } from '@waves/ride-js';
import { schemas } from '@waves/tx-json-schemas';
import generatedFile = require('./generated-file');

export type TArgument = {
    name: string
    type: TType
    typeName?: string
    optional?: boolean
    doc?: string
};

export type TSchemaType = {
    name: string
    resultType: string
    args: TArgument[]
    doc?: string
};

export type TStructField = { name: string, type: TType, doc?: string, optional?: boolean };

const replFuncs: TSchemaType[] = [
    {
        name: 'help',
        resultType: '',
        args: [{
            typeName: 'string',
            name: 'func',
            type: 'string',
            optional: true,
            doc: 'You can use help(functionName) to get info for the specified function.'
        }],
        doc: 'Help for the available API functions\n\nYou can use help() to get list of available functions ' +
            'or help(functionName) to get info for the specified function.',
    },
    {
        name: 'clear',
        resultType: '',
        args: [],
        doc: 'clear console'
    },
    {
        name: 'deploy',
        resultType: '',
        args: [
            {
                name: 'params',
                optional: true,
                typeName: 'TDeployParams',
                type: ({
                    typeName: 'TDeployParams',
                    fields: [
                        {name: 'fee', type: 'number'},
                        {name: 'senderPublicKey', type: 'string'},
                        {name: 'script', type: 'string'},
                    ]
                }),
            },
            {
                name: 'seed',
                optional: true,
                type: 'TSeedTypes',
                typeName: 'TSeedTypes',
            },
        ],
        doc: 'Compile currently selected contract and deploy it to default account'
    }
];

const buildSchemas = () => {

    const out = [...replFuncs];

    const path = resolveTypes('@waves/js-test-env');
    const sourceFile = ts.createSourceFile(path, fs.readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);

    function inspect(node: ts.Node) {
        if (ts.isFunctionDeclaration(node)) {
            out.push({
                name: node.name ? node.name.escapedText.toString() : 'Unknown',
                args: node.parameters.map((p: ts.ParameterDeclaration) => (
                    {
                        name: ts.isIdentifier(p.name) ? p.name.escapedText.toString() : 'Unknown',
                        type: getArgumentType(p),
                        typeName: p.type && p.type.getText(),
                        optional: !!p.questionToken,
                        doc: ts.getJSDocType(p) !== undefined ? ts.getJSDocType(p)!.toString() : ''
                    }
                )),
                resultType: node.type?.getText().replace(/\s+/g, ' ') || 'Unknown',
                doc: ((node as any).jsDoc || []).map(({comment}: any) => comment).join('\n')
            });
        } else {
            ts.forEachChild(node, n => inspect(n));
        }
    }
    inspect(sourceFile);

    return out;
};


const getArgumentType = (p: ts.ParameterDeclaration): TType => {

    if (!p.type) return 'Unknown';
    if (ts.isUnionTypeNode(p.type)) return p.type.types.map(type => getTypeByName(type.getText())) as TUnion;
    return getTypeByName(p.type.getText());
};

const getTypeByName = (name: string): TType => {
    const schema = (schemas as any)[name];

    function defineType(typeObject: any, name?: string): TType {
        //array
        if (typeObject.type === 'array') return {'listOf': defineType(typeObject.items)};


        //union
        if (Array.isArray(typeObject.type)) return typeObject.type.map((item: any) => defineType(item));

        if (Array.isArray(typeObject.anyOf)) return typeObject.anyOf.map((item: any) => defineType(item));


        // Transaction parameters combine transaction-specific and shared fields.
        if (Array.isArray(typeObject.allOf)) {
            const properties = Object.assign({}, ...typeObject.allOf.map((part: any) => part.properties));
            const required = typeObject.allOf.flatMap((part: any) => part.required || []);
            return defineType({type: 'object', properties, required}, name);
        }

        //structure
        if (typeObject.type === 'object') {
            if (typeObject.patternProperties) {
                return {
                    typeName: typeObject.type,
                    fields: [{name: '[key:number]', type: defineType(typeObject.patternProperties['^[0-9]+$'])}]
                };
            } else {
                return {
                    typeName: name || typeObject.type,
                    fields: Object.keys(typeObject.properties).map((prop): TStructField => ({
                            name: prop,
                            type: defineType(typeObject.properties[prop], name),
                            optional: !(typeObject.required && typeObject.required.includes(prop))
                        })
                    )
                };
            }
        }

        //reference
        if (typeObject.$ref) {
            const split = decodeURIComponent(typeObject.$ref.split('/').pop());
            return defineType(schema.definitions[split], split);
        }

        //enum
        if (typeObject.enum) return typeObject.enum.join('|');

        //primitive
        if (typeof typeObject === 'string') return typeObject;

        //else
        return typeObject.type;
    }


    return schema ? defineType(schema, name) : name;
};


const filePath = './src/json-data/envFunctions.json';


generatedFile(filePath, JSON.stringify(buildSchemas(), null, 4));
