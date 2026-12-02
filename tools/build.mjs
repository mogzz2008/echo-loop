// Copies only the files players need into dist/ (what OpenGame uploads).
import fs from 'node:fs';
import path from 'node:path';
const out = 'dist';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out + '/src', { recursive: true });
fs.mkdirSync(out + '/vendor', { recursive: true });
for (const f of ['index.html', 'style.css']) fs.copyFileSync(f, path.join(out, f));
for (const f of fs.readdirSync('src')) if (f.endsWith('.js')) fs.copyFileSync(path.join('src', f), path.join(out, 'src', f));
fs.copyFileSync('vendor/opengame.js', path.join(out, 'vendor', 'opengame.js'));
fs.copyFileSync('vendor/OPENGAME-SDK-LICENSE.txt', path.join(out, 'vendor', 'OPENGAME-SDK-LICENSE.txt'));
let bytes = 0, files = 0;
const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else { bytes += fs.statSync(p).size; files++; } } };
walk(out);
console.log(`dist/: ${files} files, ${(bytes / 1024).toFixed(1)} KiB`);
