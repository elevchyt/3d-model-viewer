// Copies the parts of three.js the viewer needs into lib/three (served to the page).
// electron-builder drops any folder called "examples", so the addons are renamed.
// Also wraps jpeg-js (CommonJS) as an ES module for decoding JPEG-type .blp textures.
const fs = require('fs');
const path = require('path');
const nm = path.join(__dirname, '..', 'node_modules');
const src = path.join(nm, 'three');
const out = path.join(__dirname, '..', 'lib', 'three');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(src, 'build', 'three.module.js'), path.join(out, 'three.module.js'));
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(out, 'LICENSE'));
fs.cpSync(path.join(src, 'examples', 'jsm'), path.join(out, 'addons'), { recursive: true });
console.log('three.js copied to lib/three');

const jpgOut = path.join(__dirname, '..', 'lib', 'jpeg-js');
fs.rmSync(jpgOut, { recursive: true, force: true });
fs.mkdirSync(jpgOut, { recursive: true });
const dec = fs.readFileSync(path.join(nm, 'jpeg-js', 'lib', 'decoder.js'), 'utf8');
fs.writeFileSync(path.join(jpgOut, 'decoder.js'),
  'const module = { exports: {} };\n' + dec + '\nexport { JpegImage };\nexport default decode;\n');
fs.copyFileSync(path.join(nm, 'jpeg-js', 'LICENSE'), path.join(jpgOut, 'LICENSE'));
console.log('jpeg-js copied to lib/jpeg-js');
