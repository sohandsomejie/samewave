import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { CHAT_HISTORY_LIMIT, ROOM_CAPACITY } from '@samewave/shared';
import type {
  ChatMessage,
  IceServerConfig,
  RoomParticipant,
  RoomSnapshot,
  ServerMessage,
} from '@samewave/shared';
import type { IceCredentialBundle } from './ice.js';
import { parseMessage } from './validation.js';

export interface SignalingOptions {
  iceServers?: (participantId: string) => IceServerConfig[];
  iceBundle?: (participantId: string) => IceCredentialBundle;
  roomPasscode?: string;
  allowedOrigins?: string[];
  heartbeatMs?: number;
  maxMissedPongs?: number;
  iceRefreshCooldownMs?: number;
}
interface Client {
  socket: WebSocket;
  member: RoomParticipant | null;
  authorized: boolean;
  failedPasscodes: number;
  lastIceRefreshAt: number;
  missedPongs: number;
  closeReason: string | null;
  windowStarted: number;
  messages: number;
  chatWindowStarted: number;
  chatCount: number;
}

const MAX_FAILED_PASSCODES = 5;
const CHAT_RATE_WINDOW_MS = 5000;
const CHAT_RATE_MAX = 5;
const sha256 = (value: string) => createHash('sha256').update(value).digest();

export function attachSignaling(
  server: Server,
  options: SignalingOptions = {},
) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  const normalizedPasscode = options.roomPasscode?.trim() ?? '';
  const passcodeDigest = normalizedPasscode ? sha256(normalizedPasscode) : null;
  const passcodeRequired = passcodeDigest !== null;
  const iceRefreshCooldownMs = options.iceRefreshCooldownMs ?? 5000;
  const issueIce = (participantId: string): IceCredentialBundle => {
    if (options.iceBundle) return options.iceBundle(participantId);
    return { servers: options.iceServers?.(participantId) ?? [] };
  };
  const passcodeMatches = (candidate: string | undefined) =>
    !passcodeDigest ||
    (typeof candidate === 'string' &&
      candidate.length > 0 &&
      timingSafeEqual(sha256(candidate), passcodeDigest));
  const clients = new Set<Client>();
  const members = new Map<string, Client>();
  const chatHistory: ChatMessage[] = [];
  let activeShare: {
    sharerId: string;
    hasAudio: boolean;
    watchers: Set<string>;
  } | null = null;
  const snapshot = (): RoomSnapshot => ({
    capacity: ROOM_CAPACITY,
    members: [...members.values()].map((client) => ({ ...client.member! })),
    screenShare: activeShare
      ? {
          sharerId: activeShare.sharerId,
          hasAudio: activeShare.hasAudio,
          watchers: [...activeShare.watchers],
        }
      : null,
  });
  const snapshotFor = (client: Client): RoomSnapshot =>
    !passcodeRequired || client.authorized
      ? snapshot()
      : { capacity: ROOM_CAPACITY, members: [], screenShare: null };
  const messagesFor = (client: Client): ChatMessage[] =>
    !passcodeRequired || client.authorized
      ? chatHistory.map((item) => ({ ...item }))
      : [];
  function send(client: Client, message: ServerMessage) {
    if (client.socket.readyState !== WebSocket.OPEN) return;
    if (client.socket.bufferedAmount > 512 * 1024) {
      client.closeReason = 'backpressure';
      client.socket.terminate();
      return;
    }
    client.socket.send(JSON.stringify(message));
  }
  const error = (
    client: Client,
    code: Extract<ServerMessage, { type: 'error' }>['code'],
    message: string,
  ) => send(client, { type: 'error', code, message });
  function broadcast() {
    const room = snapshot();
    for (const client of clients)
      if (!passcodeRequired || client.authorized)
        send(client, { type: 'room', room });
  }
  function broadcastChat(message: ChatMessage) {
    for (const client of clients)
      if (!passcodeRequired || client.authorized)
        send(client, { type: 'chat', message });
  }
  const logEvent = (event: string, detail: Record<string, unknown> = {}) => {
    if (process.env.NODE_ENV === 'production')
      console.info(
        JSON.stringify({ ts: new Date().toISOString(), event, ...detail }),
      );
  };
  function leave(client: Client, reason = 'leave') {
    if (!client.member) return;
    const leftId = client.member.id;
    members.delete(leftId);
    client.member = null;
    if (activeShare?.sharerId === leftId) {
      activeShare = null;
      logEvent('share_stopped', { sharerId: leftId, reason: 'member_left' });
    } else if (activeShare) {
      activeShare.watchers.delete(leftId);
    }
    logEvent('member_left', { id: leftId, members: members.size, reason });
    broadcast();
  }
  function originAllowed(request: IncomingMessage) {
    const origin = request.headers.origin;
    if (!origin) return true; // 非浏览器客户端仍受成员校验与人数限制。
    if (options.allowedOrigins?.includes(origin)) return true;
    try {
      const url = new URL(origin);
      return (
        ['http:', 'https:'].includes(url.protocol) &&
        url.origin === origin &&
        url.host === request.headers.host
      );
    } catch {
      return false;
    }
  }
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/api/room') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    if (!originAllowed(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if (clients.size >= 32) {
      socket.end(
        'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n',
      );
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) =>
      wss.emit('connection', ws),
    );
  });
  wss.on('connection', (socket: WebSocket) => {
    const client: Client = {
      socket,
      member: null,
      authorized: !passcodeRequired,
      failedPasscodes: 0,
      lastIceRefreshAt: 0,
      missedPongs: 0,
      closeReason: null,
      windowStarted: Date.now(),
      messages: 0,
      chatWindowStarted: Date.now(),
      chatCount: 0,
    };
    clients.add(client);
    send(client, {
      type: 'welcome',
      room: snapshotFor(client),
      passcodeRequired,
      messages: messagesFor(client),
    });
    socket.on('pong', () => {
      client.missedPongs = 0;
    });
    socket.on('error', () => {
      client.closeReason = 'socket_error';
      socket.terminate();
    });
    socket.on('close', (code) => {
      clients.delete(client);
      leave(client, client.closeReason ?? `close_${code}`);
    });
    socket.on('message', (data, binary) => {
      client.missedPongs = 0;
      if (Date.now() - client.windowStarted > 1000) {
        client.windowStarted = Date.now();
        client.messages = 0;
      }
      if (++client.messages > 120) {
        error(client, 'RATE_LIMITED', '操作太频繁，请稍后再试。');
        socket.close(1008, 'Rate limited');
        return;
      }
      const message = binary ? null : parseMessage(data.toString());
      if (!message) {
        error(client, 'INVALID_MESSAGE', '消息格式不正确。');
        return;
      }
      if (message.type === 'ping') {
        send(client, { type: 'pong' });
        return;
      }
      if (message.type === 'join') {
        if (client.member) {
          error(client, 'ALREADY_JOINED', '你已经在房间里。');
          return;
        }
        if (!passcodeMatches(message.passcode)) {
          if (++client.failedPasscodes >= MAX_FAILED_PASSCODES) {
            logEvent('passcode_rate_limited', { clients: clients.size });
            error(client, 'RATE_LIMITED', '口令错误次数过多，请稍后再试。');
            socket.close(1008, 'Too many failed passcode attempts');
            return;
          }
          logEvent('passcode_rejected', { attempts: client.failedPasscodes });
          error(client, 'INVALID_PASSCODE', '房间口令不正确，请向朋友确认。');
          return;
        }
        client.authorized = true;
        client.failedPasscodes = 0;
        if (members.size >= ROOM_CAPACITY) {
          logEvent('room_full_rejected', { members: members.size });
          send(client, { type: 'room', room: snapshot() });
          error(client, 'ROOM_FULL', `房间已满，最多 ${ROOM_CAPACITY} 人。`);
          return;
        }
        const id = randomUUID();
        client.member = {
          id,
          nickname: message.nickname,
          muted: message.muted,
          speaking: false,
        };
        members.set(id, client);
        const ice = issueIce(id);
        logEvent('member_joined', {
          id,
          members: members.size,
          clients: clients.size,
        });
        send(client, {
          type: 'joined',
          id,
          room: snapshot(),
          iceServers: ice.servers,
          messages: messagesFor(client),
          ...(ice.expiresAt !== undefined
            ? { iceExpiresAt: ice.expiresAt }
            : {}),
        });
        broadcast();
        return;
      }
      if (message.type === 'leave') {
        leave(client);
        return;
      }
      if (!client.member) {
        error(client, 'NOT_JOINED', '请先加入语音。');
        return;
      }
      if (message.type === 'refresh-ice') {
        const now = Date.now();
        if (
          iceRefreshCooldownMs > 0 &&
          now - client.lastIceRefreshAt < iceRefreshCooldownMs
        ) {
          error(client, 'RATE_LIMITED', '刷新过于频繁，请稍后再试。');
          return;
        }
        client.lastIceRefreshAt = now;
        const ice = issueIce(client.member.id);
        send(client, {
          type: 'ice-servers',
          iceServers: ice.servers,
          ...(ice.expiresAt !== undefined
            ? { iceExpiresAt: ice.expiresAt }
            : {}),
        });
        return;
      }
      if (message.type === 'state') {
        const speaking = !message.muted && message.speaking;
        if (
          client.member.muted === message.muted &&
          client.member.speaking === speaking
        )
          return;
        client.member.muted = message.muted;
        client.member.speaking = speaking;
        broadcast();
        return;
      }
      if (message.type === 'chat') {
        const now = Date.now();
        if (now - client.chatWindowStarted > CHAT_RATE_WINDOW_MS) {
          client.chatWindowStarted = now;
          client.chatCount = 0;
        }
        if (++client.chatCount > CHAT_RATE_MAX) {
          error(client, 'RATE_LIMITED', '发消息太快了，稍微歇一秒再发。');
          return;
        }
        const chatMessage: ChatMessage = {
          id: randomUUID(),
          senderId: client.member.id,
          senderName: client.member.nickname,
          text: message.text,
          sentAt: now,
        };
        chatHistory.push(chatMessage);
        if (chatHistory.length > CHAT_HISTORY_LIMIT)
          chatHistory.splice(0, chatHistory.length - CHAT_HISTORY_LIMIT);
        logEvent('chat_message', {
          id: chatMessage.id,
          senderId: chatMessage.senderId,
          length: chatMessage.text.length,
        });
        broadcastChat(chatMessage);
        return;
      }
      if (message.type === 'share-start') {
        if (activeShare && activeShare.sharerId !== client.member.id) {
          const sharerName =
            members.get(activeShare.sharerId)?.member?.nickname ?? '有朋友';
          error(
            client,
            'SHARE_BUSY',
            `${sharerName} 正在共享，一次只能有一位朋友共享。`,
          );
          return;
        }
        const watchers =
          activeShare?.sharerId === client.member.id
            ? activeShare.watchers
            : new Set<string>();
        activeShare = {
          sharerId: client.member.id,
          hasAudio: message.hasAudio,
          watchers,
        };
        logEvent('share_started', {
          sharerId: client.member.id,
          hasAudio: message.hasAudio,
        });
        broadcast();
        return;
      }
      if (message.type === 'share-stop') {
        if (activeShare?.sharerId === client.member.id) {
          activeShare = null;
          logEvent('share_stopped', {
            sharerId: client.member.id,
            reason: 'manual',
          });
          broadcast();
        }
        return;
      }
      if (message.type === 'share-watch') {
        if (!activeShare || activeShare.sharerId === client.member.id) return;
        const had = activeShare.watchers.has(client.member.id);
        if (message.watching && !had) {
          activeShare.watchers.add(client.member.id);
          broadcast();
        } else if (!message.watching && had) {
          activeShare.watchers.delete(client.member.id);
          broadcast();
        }
        return;
      }
      const target = members.get(message.to);
      if (!target || target === client) {
        error(client, 'PEER_UNAVAILABLE', '对方已经离开房间。');
        return;
      }
      // from 完全由服务端身份生成，客户端不能冒充其他成员。
      send(target, {
        type: 'signal',
        from: client.member.id,
        data: message.data,
      });
    });
  });
  const maxMissedPongs = options.maxMissedPongs ?? 2;
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (++client.missedPongs > maxMissedPongs) {
        client.closeReason = 'heartbeat_timeout';
        client.socket.terminate();
        continue;
      }
      client.socket.ping();
    }
  }, options.heartbeatMs ?? 25000);
  heartbeat.unref();
  return {
    snapshot,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        for (const client of clients) client.socket.terminate();
        wss.close(() => resolve());
      }),
  };
}
