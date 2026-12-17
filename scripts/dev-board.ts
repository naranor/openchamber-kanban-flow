import index from '../dev/index.html';

/** Dev board port; 3000/3001 are often forwarded by VirtualBox on this host. */
const DEFAULT_PORT = 59234;

function parsePort(): number {
  const fromFlag = process.argv.find((arg) => arg.startsWith('--port='));
  if (fromFlag !== undefined) {
    const parsed = Number.parseInt(fromFlag.slice('--port='.length), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  const fromEnv = process.env.KANBAN_DEV_BOARD_PORT;
  if (fromEnv !== undefined && fromEnv.length > 0) {
    const parsed = Number.parseInt(fromEnv, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return DEFAULT_PORT;
}

const port = parsePort();

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  routes: {
    '/': index,
  },
  // HMR in Bun 1.4.2 panics on Windows (index out of bounds); rebundle per request without websocket.
  development: {
    hmr: false,
    console: false,
  },
});

console.log(`Kanban dev board: ${server.url}`);
