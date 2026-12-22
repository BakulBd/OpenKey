/** Writes the keyboard drawings of the demo picker (pnpm demo:outlines). */
import { writeFile } from 'node:fs/promises';
import { demoOutlines } from './outlines.js';

const file = new URL('../../../apps/web/src/features/connect/demo-outlines.json', import.meta.url);
const o = await demoOutlines();
await writeFile(file, JSON.stringify(o) + '\n');
console.log(`${Object.keys(o.demos).length} demos, ${o.shapes.length} different boards`);
