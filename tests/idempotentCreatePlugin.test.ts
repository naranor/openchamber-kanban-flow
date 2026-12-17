import { describe, expect, test } from 'bun:test';
import { loadPluginTools, requireTool } from './pluginTools.ts';

describe('idempotent create plugin', () => {
  test('kanban_create schema accepts optional idempotencyKey', async () => {
    const create = requireTool(await loadPluginTools(), 'kanban_create');
    expect(create.input.properties.idempotencyKey).toEqual({ type: 'string' });
    expect(create.input.required).toEqual(['title', 'columnId', 'boardSlug']);
  });

  test('non-string idempotencyKey is rejected without POST', async () => {
    const create = requireTool(await loadPluginTools(), 'kanban_create');
    const result = await create.execute({
      boardSlug: 'default',
      title: 'A',
      columnId: 'todo',
      idempotencyKey: 1,
    });
    expect(result.content).toContain('Invalid apply wire');
  });
});
