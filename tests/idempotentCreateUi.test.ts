import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

describe('idempotent create UI non-change', () => {
  test('create form and onCreateCard omit idempotency key', async () => {
    const surface = await readFile('src/ui/surfaceRenderer.ts', 'utf8');
    const ready = await readFile('src/ui/boardReady.ts', 'utf8');
    expect(surface).toContain('board-card-form');
    expect(surface.toLowerCase()).not.toContain('idempotency');
    expect(ready).toContain("type: 'createCard'");
    expect(ready).toContain('input: { title, columnId }');
    expect(ready).not.toContain('idempotencyKey');
  });
});
