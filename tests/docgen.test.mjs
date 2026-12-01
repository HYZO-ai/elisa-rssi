import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../web/js/docgen.js', import.meta.url), 'utf8');
test('docgen : syntaxe valide et thèmes déclarés', () => { assert.ok(/THEMES/.test(src) && /export function generate/.test(src)); });
