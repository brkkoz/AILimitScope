// Builds the Chrome Web Store edition from extension/ into dist/store/.
// Leaves out the desktop badge helper, its permissions, and the Cloudflare helper.
//   // store:cut … // store:end        removed from the store edition
//   //store+ code   <!--store+ html --> added only in the store edition
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'extension');
const FILES = ['background.js','engine.js','intelligence.js','context-planner.js','usage-reader.js','auto-reader.js',
  'conversation-extract.js','content.js','panel.html','panel.css','panel.js','mini.html','mini.css','mini.js'];

export function strip(text, name) {
  const cuts = (text.match(/store:cut/g) || []).length, ends = (text.match(/store:end/g) || []).length;
  if (cuts !== ends) throw new Error(`${name}: unbalanced store markers`);
  return text
    .replace(/^[ \t]*\/\/ store:cut\n[\s\S]*?^[ \t]*\/\/ store:end\n/gm, '')
    .replace(/^[ \t]*<!-- store:cut -->\n[\s\S]*?^[ \t]*<!-- store:end -->\n/gm, '')
    .replace(/^\/\/store\+ /gm, '')
    .replace(/^<!--store\+ ([\s\S]*?) -->$/gm, '$1');
}
export function storeManifest(m) {
  const drop = new Set(['nativeMessaging', 'downloads', 'downloads.open']);
  return {...m, permissions: m.permissions.filter(p => !drop.has(p)), optional_host_permissions: ['https://api.telegram.org/*']};
}
export function build(out = path.join(root, 'dist', 'store')) {
  fs.rmSync(out, {recursive: true, force: true});
  fs.mkdirSync(path.join(out, 'icons'), {recursive: true});
  for (const f of FILES) fs.writeFileSync(path.join(out, f), strip(fs.readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n'), f));
  const m = storeManifest(JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8')));
  if (m.description.length > 132) throw new Error('description is over the 132 character store limit');
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
  for (const i of Object.values(m.icons)) fs.copyFileSync(path.join(src, i), path.join(out, i));
  return out;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log('built', path.relative(root, build()));
