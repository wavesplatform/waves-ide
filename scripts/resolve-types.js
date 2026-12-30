const ts = require('typescript');

// Follow the package's declaration entry point, including older releases with flat layouts.
module.exports = function resolveTypes(name) {
    const { resolvedModule } = ts.resolveModuleName(name, __filename, {
        moduleResolution: ts.ModuleResolutionKind.Node16
    }, ts.sys);
    if (!resolvedModule || !resolvedModule.resolvedFileName.endsWith('.d.ts')) {
        throw new Error(`Cannot resolve declarations for ${name}`);
    }
    return resolvedModule.resolvedFileName;
};
