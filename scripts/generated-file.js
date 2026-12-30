const fs = require('node:fs');

module.exports = function generatedFile(path, contents) {
    if (!process.argv.includes('--check')) {
        fs.writeFileSync(path, contents);
    } else if (!fs.existsSync(path) || fs.readFileSync(path, 'utf8') !== contents) {
        throw new Error(`${path} is stale. Run npm run generate.`);
    }
};
