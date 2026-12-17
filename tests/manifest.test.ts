import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { requestedGuestCapabilities, toPublicSessionEvents } from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';

describe('openchamber manifest', () => {
  test('package.json contains a valid OpenChamber v1 manifest', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.apiVersion).toBe(1);
      expect(result.manifest.contributes.panel.id).toBe('kanban-flow');
      expect(result.manifest.contributes.panel.entry).toBe('panel/index.html');
      expect(result.manifest.contributes.capabilities).toEqual(['sessions', 'prompt', 'model']);
      expect(result.manifest.contributes.service).toEqual({
        entry: 'service/main.js',
        runtime: 'host',
        keepRunning: true,
      });
      expect(result.manifest.contributes.sessionControl).toEqual({
        content: true,
        answers: true,
      });
      expect(result.manifest.contributes.opencodePlugin).toBe('plugin');
      expect(result.manifest.contributes.service).not.toHaveProperty('provides');
      expect(result.manifest.contributes.service).not.toHaveProperty('sockets');
      expect(result.manifest.contributes.service).not.toHaveProperty('exec');
      expect(result.manifest.contributes.service).not.toHaveProperty('surface');
      expect(result.manifest.contributes.service).not.toHaveProperty('schedule');
    }
  });

  test('declares sessionEvents for turn and ask events with content', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { contributes } = result.manifest;
    const { sessionEvents } = contributes;
    expect(sessionEvents).toEqual({
      events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'],
      content: true,
    });
    if (sessionEvents === undefined) return;
    expect(toPublicSessionEvents(sessionEvents)).toEqual({
      events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'],
      content: true,
    });
  });

  test('sessionControl content grants transcript and capabilities stay unchanged', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { contributes } = result.manifest;
    expect(contributes.sessionControl).toEqual({ content: true, answers: true });
    const requested = requestedGuestCapabilities(contributes);
    expect(requested).toContain('sessionControl');
    expect(requested).toContain('sessionAnswers');
    expect(requested).toContain('transcript');
    expect(contributes.capabilities).toEqual(['sessions', 'prompt', 'model']);
  });

  test('engines floor is pinned', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.engines?.openchamber).toBe('>=2.8.0');
  });
});
