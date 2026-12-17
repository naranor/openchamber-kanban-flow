import { describe, expect, test } from 'bun:test';
import {
  dispatchServiceHttp,
  HTTP_INTERNAL_ERROR,
  HTTP_INVALID_JSON,
} from '../src/service/main.ts';

describe('HTTP JSON and handle errors', () => {
  test('invalid JSON returns 400 and does not call handle', async () => {
    let called = false;
    const result = await dispatchServiceHttp(
      {
        handle: async () => {
          called = true;
          return { status: 200, body: { ok: true } };
        },
      },
      {
        method: 'POST',
        url: '/v1/apply',
        authorization: 'Bearer secret',
        rawBody: '{',
      },
    );
    expect(called).toBe(false);
    expect(result).toEqual({ status: 400, body: { error: HTTP_INVALID_JSON } });
  });

  test('handler throw returns 500 without the thrown stack', async () => {
    const result = await dispatchServiceHttp(
      {
        handle: async () => {
          throw new Error('secret stack\n    at hidden (app.ts:1:1)');
        },
      },
      {
        method: 'POST',
        url: '/v1/apply',
        authorization: 'Bearer secret',
        rawBody: '{}',
      },
    );
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ error: HTTP_INTERNAL_ERROR });
    expect(JSON.stringify(result.body)).not.toContain('secret stack');
    expect(JSON.stringify(result.body)).not.toContain('app.ts');
  });

  test('valid JSON is passed to handle', async () => {
    const result = await dispatchServiceHttp(
      {
        handle: async (request) => ({
          status: 200,
          body: { echoed: request.body },
        }),
      },
      {
        method: 'POST',
        url: '/v1/apply?boardSlug=default',
        authorization: 'Bearer secret',
        rawBody: '{"ok":true}',
      },
    );
    expect(result).toEqual({
      status: 200,
      body: { echoed: { ok: true } },
    });
  });
});
