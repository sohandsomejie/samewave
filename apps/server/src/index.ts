import { PASSCODE_MAX_LENGTH } from '@samewave/shared';
import { createAppServer } from './server.js';
import { createIceBundle } from './ice.js';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be an integer between 1 and 65535');
const roomPasscode = process.env.ROOM_PASSCODE?.trim() ?? '';
if (
  roomPasscode.length > PASSCODE_MAX_LENGTH ||
  /[\u0000-\u001f\u007f]/u.test(roomPasscode)
)
  throw new Error(
    `ROOM_PASSCODE must be at most ${PASSCODE_MAX_LENGTH} printable characters`,
  );
const app = createAppServer({
  iceBundle: createIceBundle(process.env),
  roomPasscode: roomPasscode || undefined,
  allowedOrigins: process.env.ALLOWED_ORIGINS?.split(',')
    .map((value) => value.trim())
    .filter(Boolean),
});
app.server.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});
app.server.listen(port, host, () =>
  console.info(`Samewave server listening on http://${host}:${port}`),
);
function shutdown() {
  app.close().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
