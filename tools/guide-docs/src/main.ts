/** Writes the documents generated from the device data (pnpm docs:guide). */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readmeMarkdown } from './readme.js';
import { modelGuideMarkdown, researchInventoryMarkdown, viaProfilesMarkdown } from './render.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const docs = path.join(root, 'docs');
const readme = path.join(root, 'README.md');
const profiles = path.join(docs, 'protocol/via-profiles.md');
await writeFile(path.join(docs, 'MODEL_GUIDE.md'), modelGuideMarkdown());
await writeFile(path.join(docs, 'RESEARCH_INVENTORY.md'), researchInventoryMarkdown());
await writeFile(profiles, viaProfilesMarkdown(await readFile(profiles, 'utf8')));
await writeFile(readme, readmeMarkdown(await readFile(readme, 'utf8')));
console.log('Generated documents written; run prettier on them.');
