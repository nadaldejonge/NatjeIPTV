import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'natje-settings-test-'));
try {
  const source = (await fs.readFile('src/main/storage.ts', 'utf8')).replace('import { app } from "electron";', `const app = { getPath: () => ${JSON.stringify(directory)} };`);
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  const { updateSettings, readSettings } = await import('data:text/javascript;base64,' + Buffer.from(output).toString('base64'));
  const saved = { xtream: { username: 'synthetic', password: 'synthetic' }, recentWatched: [{ id: 'existing' }], hiddenCountries: ['ASIA'] };
  await updateSettings(saved);
  await Promise.all(Array.from({ length: 30 }, (_, index) => updateSettings({ ['setting' + index]: index })));
  const result = await readSettings();
  for (let index = 0; index < 30; index++) assert.equal(result['setting' + index], index);
  for (const [key, value] of Object.entries(saved)) assert.deepEqual(result[key], value);
  assert.equal((await fs.readdir(directory)).includes('settings.json.tmp'), false);
  console.log('PASS Concurrent settings saves preserve existing login/history/filters and all 30 updates');
} finally {
  // Only remove this test's newly created directory.
  assert(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
  await fs.rm(directory, { recursive: true, force: true });
}
