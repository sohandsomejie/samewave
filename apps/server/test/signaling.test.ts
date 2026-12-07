import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createHmac } from 'node:crypto';
import { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '@samewave/shared';
import { createAppServer } from '../src/server.js';
import { createIceBundle, createIceConfig } from '../src/ice.js';
import type { SignalingOptions } from '../src/signaling.js';

class TestClient {
  readonly messages: ServerMessage[] = [];
  private waiters: Array<{
    match: (message: ServerMessage) => boolean;
    resolve: (message: ServerMessage) => void;
  }> = [];
  constructor(readonly socket: WebSocket) {
    socket.on('error', () => {});
    socket.on('message', (data) => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      const index = this.waiters.findIndex((waiter) => waiter.match(message));
      if (index >= 0) this.waiters.splice(index, 1)[0]!.resolve(message);
      else this.messages.push(message);
    });
  }
  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message));
  }
  take(match: (message: ServerMessage) => boolean): Promise<ServerMessage> {
    const index = this.messages.findIndex(match);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]!);
    return new Promise((resolve, reject) => {
      const waiter = {
        match,
        resolve: (message: ServerMessage) => {
          clearTimeout(timer);
          resolve(message);
        },
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((item) => item !== waiter);
        reject(new Error('Timed out waiting for signaling message'));
      }, 3000);
      this.waiters.push(waiter);
    });
  }
}

async function fixture(options: SignalingOptions = {}) {
  const app = createAppServer(options);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const address = app.server.address();
  assert(address && typeof address !== 'string');
  const url = `ws://127.0.0.1:${address.port}/api/room`;
  const clients: TestClient[] = [];
  async function client() {
    const result = new TestClient(new WebSocket(url));
    clients.push(result);
    const welcome = await result.take((message) => message.type === 'welcome');
    assert.equal(welcome.type, 'welcome');
    return Object.assign(result, { welcome });
  }
  return {
    app,
    url,
    client,
    async close() {
      for (const client of clients) client.socket.terminate();
      await app.close();
    },
  };
}

async function join(client: TestClient, nickname: string, passcode?: string) {
  client.send({
    type: 'join',
    nickname,
    muted: false,
    ...(passcode !== undefined ? { passcode } : {}),
  });
  const message = await client.take((message) => message.type === 'joined');
  assert.equal(message.type, 'joined');
  if (message.type !== 'joined') throw new Error('Missing join reply');
  return message;
}

test('服务端最多接纳五人，离开与断线释放名额，重复加入不占用名额', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const clients: TestClient[] = [];
  for (let index = 0; index < 5; index++) {
    const client = await f.client();
    await join(client, `玩家${index}`);
    clients.push(client);
  }
  assert.equal(f.app.snapshot().members.length, 5);
  clients[0]!.send({ type: 'join', nickname: '重复', muted: false });
  assert.equal(
    (await clients[0]!.take((message) => message.type === 'error')).type,
    'error',
  );
  assert.equal(f.app.snapshot().members.length, 5);
  const sixth = await f.client();
  sixth.send({ type: 'join', nickname: '第六人', muted: false });
  const full = await sixth.take((message) => message.type === 'error');
  assert(full.type === 'error' && full.code === 'ROOM_FULL');
  clients[0]!.send({ type: 'leave' });
  await sixth.take(
    (message) => message.type === 'room' && message.room.members.length === 4,
  );
  await join(sixth, '新朋友');
  assert.equal(f.app.snapshot().members.length, 5);
  clients[1]!.socket.terminate();
  await sixth.take(
    (message) => message.type === 'room' && message.room.members.length === 4,
  );
  assert.equal(f.app.snapshot().members.length, 4);
});

test('双人 offer/answer 和 ICE 仅定向转发，发送者身份由服务端生成', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const a = await f.client();
  const b = await f.client();
  const observer = await f.client();
  const alice = await join(a, 'Alice');
  const bob = await join(b, 'Bob');
  const offer = {
    kind: 'description',
    description: { type: 'offer', sdp: 'v=0\r\n' },
  } as const;
  a.socket.send(
    JSON.stringify({ type: 'signal', to: bob.id, from: 'forged', data: offer }),
  );
  const received = await b.take((message) => message.type === 'signal');
  assert.deepEqual(received, { type: 'signal', from: alice.id, data: offer });
  b.send({
    type: 'signal',
    to: alice.id,
    data: {
      kind: 'description',
      description: { type: 'answer', sdp: 'v=0\r\nanswer' },
    },
  });
  assert.equal(
    (await a.take((message) => message.type === 'signal')).type,
    'signal',
  );
  a.send({
    type: 'signal',
    to: bob.id,
    data: {
      kind: 'candidate',
      candidate: {
        candidate: 'candidate:1 1 UDP 1 127.0.0.1 9000 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      },
    },
  });
  assert.equal(
    (await b.take((message) => message.type === 'signal')).type,
    'signal',
  );
  assert.equal(
    observer.messages.some((message) => message.type === 'signal'),
    false,
  );
  observer.send({ type: 'signal', to: bob.id, data: offer });
  const denied = await observer.take((message) => message.type === 'error');
  assert(denied.type === 'error' && denied.code === 'NOT_JOINED');
  a.send({ type: 'leave' });
  await observer.take(
    (message) => message.type === 'room' && message.room.members.length === 1,
  );
  const rejoined = await join(a, 'Alice');
  assert.notEqual(rejoined.id, alice.id);
  b.send({ type: 'signal', to: alice.id, data: offer });
  const stale = await b.take((message) => message.type === 'error');
  assert(stale.type === 'error' && stale.code === 'PEER_UNAVAILABLE');
});

test('昵称校验、静音和说话状态同步，非法数据不会修改成员', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const a = await f.client();
  const b = await f.client();
  a.send({ type: 'join', nickname: ' ', muted: false });
  await a.take((message) => message.type === 'error');
  assert.equal(f.app.snapshot().members.length, 0);
  a.send({ type: 'join', nickname: '名字太长'.repeat(10), muted: false });
  await a.take((message) => message.type === 'error');
  assert.equal(f.app.snapshot().members.length, 0);
  const joined = await join(a, '  玩家  ');
  assert.equal(joined.room.members[0]?.nickname, '玩家');
  a.send({ type: 'state', muted: false, speaking: true });
  const speaking = await b.take(
    (message) =>
      message.type === 'room' && message.room.members[0]?.speaking === true,
  );
  assert.equal(speaking.type, 'room');
  a.send({ type: 'state', muted: true, speaking: true });
  const muted = await b.take(
    (message) =>
      message.type === 'room' && message.room.members[0]?.muted === true,
  );
  assert(muted.type === 'room' && muted.room.members[0]?.speaking === false);
  a.socket.send('not-json');
  await a.take((message) => message.type === 'error');
  a.socket.send(
    JSON.stringify({ type: 'state', muted: 'false', speaking: true }),
  );
  await a.take((message) => message.type === 'error');
  assert.equal(f.app.snapshot().members[0]?.muted, true);
});

test('拒绝跨源浏览器 WebSocket 连接', async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  await assert.rejects(
    new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(f.url, {
        origin: 'https://unrelated.example',
      });
      socket.once('error', reject);
      socket.once('open', () => {
        socket.terminate();
        resolve();
      });
    }),
    /403/u,
  );
});

test('TURN 使用有期限的 HMAC 凭证，未配置时不提供伪造中继配置', () => {
  assert.deepEqual(createIceConfig({})('member'), []);
  assert.throws(
    () => createIceConfig({ TURN_URLS: 'turn:example.com' }),
    /TURN_SECRET/u,
  );
  const secret = 'a-real-secret-for-the-server-only-123';
  const servers = createIceConfig({
    STUN_URLS: 'stun:example.com:3478',
    TURN_URLS: 'turn:example.com:3478?transport=udp',
    TURN_SECRET: secret,
  })('member');
  assert.equal(servers.length, 2);
  const turn = servers[1]!;
  assert(turn.username);
  assert(Number(turn.username.split(':')[0]) > Date.now() / 1000);
  assert.equal(
    turn.credential,
    createHmac('sha1', secret).update(turn.username).digest('base64'),
  );
  assert(!JSON.stringify(servers).includes(secret));
  const emptyBundle = createIceBundle({})('member');
  assert.equal(emptyBundle.expiresAt, undefined);
  const turnBundle = createIceBundle({
    TURN_URLS: 'turn:example.com:3478?transport=udp',
    TURN_SECRET: secret,
    TURN_CREDENTIAL_TTL: '1800',
  })('member');
  assert(
    typeof turnBundle.expiresAt === 'number' &&
      turnBundle.expiresAt > Date.now() + 1700_000,
  );
});

test('开启房间口令时隐藏未验证访客的成员列表，并拦截错误与暴力猜测', async (t) => {
  const f = await fixture({ roomPasscode: 'open-sesame-2026' });
  t.after(() => f.close());

  const host = await f.client();
  assert(host.welcome.type === 'welcome' && host.welcome.passcodeRequired);
  assert.equal(host.welcome.room.members.length, 0);
  await join(host, '房主', 'open-sesame-2026');

  const guest = await f.client();
  assert(guest.welcome.type === 'welcome' && guest.welcome.passcodeRequired);
  assert.equal(guest.welcome.room.members.length, 0);

  for (let attempt = 1; attempt <= 4; attempt++) {
    guest.send({
      type: 'join',
      nickname: '陌生人',
      muted: false,
      passcode: `wrong-${attempt}`,
    });
    const denied = await guest.take((message) => message.type === 'error');
    assert(denied.type === 'error' && denied.code === 'INVALID_PASSCODE');
  }
  const closed = once(guest.socket, 'close');
  guest.send({
    type: 'join',
    nickname: '陌生人',
    muted: false,
    passcode: 'wrong-5',
  });
  const limited = await guest.take((message) => message.type === 'error');
  assert(limited.type === 'error' && limited.code === 'RATE_LIMITED');
  await closed;

  const friend = await f.client();
  const joined = await join(friend, '朋友', 'open-sesame-2026');
  assert.equal(joined.room.members.length, 2);
});

test('已加入成员可通过 refresh-ice 续期 TURN 凭证，未加入者被拒绝且受冷却限制', async (t) => {
  let seq = 0;
  const f = await fixture({
    iceRefreshCooldownMs: 200,
    iceBundle: (participantId) => {
      const expiresAt = Date.now() + 60_000 + ++seq * 1000;
      return {
        servers: [
          {
            urls: ['turn:turn.example.com:3478?transport=udp'],
            username: `${Math.floor(expiresAt / 1000)}:${participantId}`,
            credential: `cred-${seq}`,
          },
        ],
        expiresAt,
      };
    },
  });
  t.after(() => f.close());

  const client = await f.client();
  client.send({ type: 'refresh-ice' });
  const denied = await client.take((message) => message.type === 'error');
  assert(denied.type === 'error' && denied.code === 'NOT_JOINED');

  const joined = await join(client, '老铁');
  assert.equal(joined.iceServers[0]?.credential, 'cred-1');
  assert(typeof joined.iceExpiresAt === 'number');

  client.send({ type: 'refresh-ice' });
  const refreshed = await client.take(
    (message) => message.type === 'ice-servers',
  );
  assert(refreshed.type === 'ice-servers');
  assert.equal(refreshed.iceServers[0]?.credential, 'cred-2');
  assert(
    typeof refreshed.iceExpiresAt === 'number' &&
      refreshed.iceExpiresAt > joined.iceExpiresAt,
  );

  client.send({ type: 'refresh-ice' });
  const cooled = await client.take((message) => message.type === 'error');
  assert(cooled.type === 'error' && cooled.code === 'RATE_LIMITED');
});

test('应用层 ping 返回 pong 并维持长连接活跃，未加入前也允许保活', async (t) => {
  const f = await fixture({ heartbeatMs: 60, maxMissedPongs: 2 });
  t.after(() => f.close());

  const client = await f.client();
  client.send({ type: 'ping' });
  const pong = await client.take((message) => message.type === 'pong');
  assert.deepEqual(pong, { type: 'pong' });

  await join(client, '保活测试');
  client.send({ type: 'ping' });
  const joinedPong = await client.take((message) => message.type === 'pong');
  assert.deepEqual(joinedPong, { type: 'pong' });
});
