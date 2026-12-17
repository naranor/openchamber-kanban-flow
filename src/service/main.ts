import {
  lstat as fsLstat,
  readdir as fsReaddir,
  readFile as fsReadFile,
  rename as fsRename,
  unlink as fsUnlink,
  writeFile as fsWriteFile,
  mkdir,
} from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { createServiceHost } from '@openchamber/sdk';
import { createServiceApp } from './app.ts';
import {
  createHostSessionControl,
  createHostSessionStarter,
  createHostSessionStatus,
} from './hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from './prCompletionChecks.ts';
import { createWaitingInputPoller, type PollerTimers } from './waitingInputPoller.ts';

export { createServiceApp, type ServiceApp } from './app.ts';

export const HTTP_INVALID_JSON = 'Invalid JSON';
export const HTTP_INTERNAL_ERROR = 'Internal server error';

export interface ServiceHttpExchange {
  readonly method: string | undefined;
  readonly url: string | undefined;
  readonly authorization: string | undefined;
  readonly rawBody: string | undefined;
}

export async function dispatchServiceHttp(
  app: {
    handle(request: {
      readonly method: string;
      readonly path: string;
      readonly query: Record<string, string>;
      readonly headers: { readonly authorization: string | undefined };
      readonly body: unknown;
    }): Promise<{ readonly status: number; readonly body: unknown }>;
  },
  exchange: ServiceHttpExchange,
): Promise<{ readonly status: number; readonly body: unknown }> {
  let body: unknown;
  if (exchange.rawBody !== undefined && exchange.rawBody.length > 0) {
    try {
      body = JSON.parse(exchange.rawBody) as unknown;
    } catch {
      return { status: 400, body: { error: HTTP_INVALID_JSON } };
    }
  }
  try {
    const path = exchange.url?.split('?')[0] ?? '';
    const query = Object.fromEntries(
      new URL(exchange.url ?? '/', 'http://127.0.0.1').searchParams.entries(),
    );
    return await app.handle({
      method: exchange.method ?? '',
      path,
      query,
      headers: { authorization: exchange.authorization },
      body,
    });
  } catch {
    return { status: 500, body: { error: HTTP_INTERNAL_ERROR } };
  }
}

const LISTEN_NAME = 'listen.json';

function isMissingError(reason: unknown): boolean {
  return (
    typeof reason === 'object' && reason !== null && 'code' in reason && reason.code === 'ENOENT'
  );
}

// The only place a real interval is created; the poller and the app get it injected.
const SECOND_MS = 1000;
const realTimers: PollerTimers = {
  every: (seconds, run) => {
    const handle = setInterval(run, seconds * SECOND_MS);
    return () => clearInterval(handle);
  },
};

function raceHostCall<T>(timeoutMs: number | undefined, run: () => Promise<T>): Promise<T> {
  if (timeoutMs === undefined) {
    return run();
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Host call timed out after ${String(timeoutMs)}ms`));
    }, timeoutMs);
    run().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (reason: unknown) => {
        clearTimeout(timer);
        reject(reason instanceof Error ? reason : new Error(String(reason)));
      },
    );
  });
}

function logPollerMessage(message: string): void {
  console.error(message);
}

async function listen(options: {
  readonly port: number;
  readonly token: string;
  readonly dataDir: string;
}): Promise<void> {
  await mkdir(options.dataDir, { recursive: true });
  const host = createServiceHost({ env: process.env });
  const sessionStatus = createHostSessionStatus(host);
  const pollerRef: { current?: ReturnType<typeof createWaitingInputPoller> } = {};
  const app = createServiceApp({
    ...options,
    onCatalogWritten: () => {
      pollerRef.current?.reconcile().catch((reason: unknown) => {
        logPollerMessage(`Waiting-input reconcile failed: ${String(reason)}`);
      });
    },
    nowIso: () => new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    startServiceSession: createHostSessionStarter(host),
    sessionStatus: sessionStatus.status,
    sessionControl: createHostSessionControl(host),
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    emit: async (topic, data) => {
      await host.emit(topic, data);
    },
    readFile: async (path) => {
      try {
        return await fsReadFile(path, 'utf8');
      } catch (reason) {
        if (isMissingError(reason)) {
          return undefined;
        }
        throw reason;
      }
    },
    writeFile: async (filePath, content, exclusive) => {
      await fsWriteFile(filePath, content, { encoding: 'utf8', flag: exclusive ? 'wx' : 'w' });
    },
    renameFile: async (from, to) => {
      await fsRename(from, to);
    },
    raceHostCall,
    readBytes: async (filePath) => {
      try {
        return new Uint8Array(await fsReadFile(filePath));
      } catch (reason) {
        if (isMissingError(reason)) {
          return undefined;
        }
        throw reason;
      }
    },
    writeBytes: async (filePath, data) => {
      await mkdir(path.dirname(filePath), { recursive: true });
      await fsWriteFile(filePath, data);
    },
    unlinkFile: async (filePath) => {
      try {
        await fsUnlink(filePath);
      } catch (reason) {
        if (!isMissingError(reason)) {
          throw reason;
        }
      }
    },
    listAttachmentBasenames: async () => {
      const dir = `${options.dataDir}/attachments`;
      try {
        const entries = await fsReaddir(dir);
        const names: string[] = [];
        for (const name of entries) {
          try {
            const info = await fsLstat(`${dir}/${name}`);
            if (info.isFile() && !info.isSymbolicLink()) {
              names.push(name);
            }
          } catch {
            // skip unreadable entries
          }
        }
        return names;
      } catch (reason) {
        if (isMissingError(reason)) {
          return [];
        }
        throw reason;
      }
    },
  });
  const server = createServer(async (request: IncomingMessage, serverResponse: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk));
    }
    const result = await dispatchServiceHttp(app, {
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization,
      rawBody: chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : undefined,
    });
    serverResponse.statusCode = result.status;
    serverResponse.setHeader('content-type', 'application/json');
    serverResponse.end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(options.port, '127.0.0.1', resolve));
  await fsWriteFile(
    `${options.dataDir}/${LISTEN_NAME}`,
    JSON.stringify({ port: options.port, token: options.token }),
    'utf8',
  );
  const poller = createWaitingInputPoller({
    list: () => app.listWaitingInputTargets(),
    boards: () => app.listPollBoards(),
    resume: (target) => app.resumeWaitingInput(target),
    block: (target) => app.blockWaitingSession(target),
    reviewIdle: (target) => app.reviewIdleSession(target),
    finishReviewTurn: (target) => app.finishReviewAgentIdle(target),
    setIdle: (slug, cardIds) => {
      app.setIdleCardIds(slug, cardIds);
    },
    reclaimGone: (target) => app.reclaimGoneSession(target),
    dispatch: (slug) => {
      app.enqueueClaim(slug);
    },
    status: sessionStatus.status,
    deadline: raceHostCall,
    timers: realTimers,
    log: logPollerMessage,
  });
  pollerRef.current = poller;
  await poller.reconcile();
  await app.scheduleStartupClaims();
}

if (import.meta.main) {
  const portText = process.env.OPENCHAMBER_SERVICE_PORT;
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  const dataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  if (portText === undefined || token === undefined || dataDir === undefined) {
    throw new Error(
      'OPENCHAMBER_SERVICE_PORT, OPENCHAMBER_SERVICE_TOKEN, and OPENCHAMBER_SERVICE_DATA_DIR are required',
    );
  }
  const port = Number(portText);
  if (!Number.isInteger(port)) {
    throw new Error('OPENCHAMBER_SERVICE_PORT must be an integer');
  }
  await listen({ port, token, dataDir });
}
