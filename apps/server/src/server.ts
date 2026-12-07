import { createServer } from 'node:http';
import type { HealthResponse } from '@samewave/shared';
import { attachSignaling, type SignalingOptions } from './signaling.js';

export function createAppServer(options: SignalingOptions = {}) {
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'GET' && request.url === '/api/health') {
      const body: HealthResponse = { status: 'ok', service: 'samewave-server' };
      response.writeHead(200).end(JSON.stringify(body));
      return;
    }
    response.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
  });
  const signaling = attachSignaling(server, options);
  return {
    server,
    snapshot: signaling.snapshot,
    async close() {
      await signaling.close();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
