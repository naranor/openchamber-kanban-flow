import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { generateText } from '../src/host/generate.ts';
import { fakeHost } from './support/host.ts';

describe('host generate adapter', () => {
  test('generateText forwards prompt and system without maxOutputTokens', async () => {
    const fake = fakeHost();
    fake.nextGenerate(async (request) => {
      expect(request).toEqual({ prompt: 'p', system: 'sys' });
      expect('maxOutputTokens' in request).toBe(false);
      return { text: '{"title":"T","description":""}' };
    });
    const result = await generateText(fake.host, { prompt: 'p', system: 'sys' });
    expect(result.text).toContain('title');
  });

  test('only src/host/generate.ts calls host.generate in product src', () => {
    const files = [
      'src/host/generate.ts',
      'src/ui/boardReady.ts',
      'src/service/app.ts',
      'src/plugin/index.ts',
    ];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      if (file === 'src/host/generate.ts') {
        expect(src).toContain('host.generate');
      } else {
        expect(src).not.toMatch(/host\.generate/);
      }
    }
  });

  test('package manifest includes model capability', async () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      openchamber: { contributes: { capabilities: string[] } };
    };
    expect(pkg.openchamber.contributes.capabilities).toEqual(['sessions', 'prompt', 'model']);
  });
});
