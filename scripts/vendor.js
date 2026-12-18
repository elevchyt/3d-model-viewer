// Copies the parts of three.js the viewer needs into lib/three (served to the page).
// electron-builder drops any folder called "examples", so the addons are renamed.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'node_modules', 'three');
const out = path.join(__dirname, '..', 'lib', 'three');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(src, 'build', 'three.module.js'), path.join(out, 'three.module.js'));
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(out, 'LICENSE'));
fs.cpSync(path.join(src, 'examples', 'jsm'), path.join(out, 'addons'), { recursive: true });
console.log('three.js copied to lib/three');
