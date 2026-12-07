import {
  CHAT_MESSAGE_MAX_LENGTH,
  NICKNAME_MAX_LENGTH,
  PASSCODE_MAX_LENGTH,
} from '@samewave/shared';
import type { ClientMessage, SignalData } from '@samewave/shared';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validSignal(value: unknown): value is SignalData {
  if (!record(value)) return false;
  if (value.kind === 'description') {
    const description = value.description;
    return (
      record(description) &&
      (description.type === 'offer' || description.type === 'answer') &&
      typeof description.sdp === 'string' &&
      description.sdp.length > 0 &&
      description.sdp.length <= 32000
    );
  }
  if (value.kind === 'candidate') {
    const candidate = value.candidate;
    return (
      record(candidate) &&
      typeof candidate.candidate === 'string' &&
      candidate.candidate.length <= 4096 &&
      (candidate.sdpMid == null ||
        (typeof candidate.sdpMid === 'string' &&
          candidate.sdpMid.length <= 256)) &&
      (candidate.sdpMLineIndex == null ||
        (Number.isInteger(candidate.sdpMLineIndex) &&
          Number(candidate.sdpMLineIndex) >= 0 &&
          Number(candidate.sdpMLineIndex) <= 32)) &&
      (candidate.usernameFragment == null ||
        (typeof candidate.usernameFragment === 'string' &&
          candidate.usernameFragment.length <= 256))
    );
  }
  return false;
}

export function parseMessage(raw: string): ClientMessage | null {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!record(message)) return null;
  switch (message.type) {
    case 'join':
      if (
        typeof message.nickname !== 'string' ||
        !message.nickname.trim() ||
        message.nickname.trim().length > NICKNAME_MAX_LENGTH ||
        /[\u0000-\u001f\u007f]/u.test(message.nickname) ||
        typeof message.muted !== 'boolean' ||
        (message.passcode !== undefined &&
          (typeof message.passcode !== 'string' ||
            message.passcode.trim().length > PASSCODE_MAX_LENGTH ||
            /[\u0000-\u001f\u007f]/u.test(message.passcode)))
      )
        return null;
      return {
        type: 'join',
        nickname: message.nickname.trim(),
        muted: message.muted,
        ...(message.passcode !== undefined
          ? { passcode: message.passcode.trim() }
          : {}),
      };
    case 'leave':
      return { type: 'leave' };
    case 'refresh-ice':
      return { type: 'refresh-ice' };
    case 'ping':
      return { type: 'ping' };
    case 'state':
      return typeof message.muted === 'boolean' &&
        typeof message.speaking === 'boolean'
        ? { type: 'state', muted: message.muted, speaking: message.speaking }
        : null;
    case 'signal':
      return typeof message.to === 'string' &&
        message.to.length <= 64 &&
        validSignal(message.data)
        ? { type: 'signal', to: message.to, data: message.data }
        : null;
    case 'chat': {
      if (typeof message.text !== 'string') return null;
      const normalized = message.text.replace(/\r\n?/gu, '\n').trim();
      if (
        !normalized ||
        normalized.length > CHAT_MESSAGE_MAX_LENGTH ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(normalized)
      )
        return null;
      return { type: 'chat', text: normalized };
    }
    case 'share-start':
      return typeof message.hasAudio === 'boolean'
        ? { type: 'share-start', hasAudio: message.hasAudio }
        : null;
    case 'share-stop':
      return { type: 'share-stop' };
    case 'share-watch':
      return typeof message.watching === 'boolean'
        ? { type: 'share-watch', watching: message.watching }
        : null;
    default:
      return null;
  }
}
