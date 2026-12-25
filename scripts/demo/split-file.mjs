// Cuts a large file into parts of 45 MB for a file host with a size limit, with a small list beside them.
//   node scripts/demo/split-file.mjs <file> <output folder>
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [file, out] = process.argv.slice(2);
if (!file || !out) throw new Error('Give a file and an output folder');
const partSize = 45 * 1024 * 1024;
const name = path.basename(file);
const size = fs.statSync(file).size;
const input = fs.openSync(file, 'r');
const sha256 = createHash('sha256');
fs.mkdirSync(out, { recursive: true });
let parts = 0;
for (let at = 0; at < size; at += partSize) {
  const bytes = Buffer.alloc(Math.min(partSize, size - at));
  fs.readSync(input, bytes, 0, bytes.length, at);
  sha256.update(bytes);
  fs.writeFileSync(path.join(out, `${name}.${parts++}`), bytes);
}
const list = { name, size, partSize, parts, sha256: sha256.digest('hex') };
fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(list));
console.log(list);
