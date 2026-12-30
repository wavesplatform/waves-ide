const fs = require('fs');
const path = require('path');

const output = path.resolve(__dirname, '../build');
fs.mkdirSync(output, {recursive: true});
fs.copyFileSync(require.resolve('mocha/mocha.js'), path.join(output, 'mocha.js'));
