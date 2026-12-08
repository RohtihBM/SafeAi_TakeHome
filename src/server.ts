import { readFile } from 'node:fs/promises';
import { createApp } from './app.js';
import { parsePort } from './port.js';

const input: unknown = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
if (!Array.isArray(input)) throw new Error('Usage data must be an array.');
const port = parsePort(process.env.PORT);
createApp(input).listen(port, () => console.log(`Usage API running at http://localhost:${port}`));
