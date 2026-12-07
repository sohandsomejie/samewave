import { createHmac } from 'node:crypto';
import type { IceServerConfig } from '@samewave/shared';

export interface IceCredentialBundle {
  servers: IceServerConfig[];
  expiresAt?: number;
}

export function createIceBundle(env: NodeJS.ProcessEnv) {
  const split = (value: string | undefined) =>
    value
      ?.split(',')
      .map((url) => url.trim())
      .filter(Boolean) ?? [];
  const stunUrls = split(env.STUN_URLS);
  const turnUrls = split(env.TURN_URLS);
  if (
    stunUrls.some((url) => !/^stuns?:[^\s]+$/u.test(url)) ||
    turnUrls.some((url) => !/^turns?:[^\s]+$/u.test(url))
  )
    throw new Error('STUN_URLS / TURN_URLS contains an invalid URL');
  const secret = env.TURN_SECRET;
  if (turnUrls.length && (!secret || secret.length < 32))
    throw new Error(
      'TURN_SECRET must contain at least 32 characters when TURN_URLS is set',
    );
  const lifetime = Number(env.TURN_CREDENTIAL_TTL ?? 3600);
  if (!Number.isInteger(lifetime) || lifetime < 600 || lifetime > 86400)
    throw new Error('TURN_CREDENTIAL_TTL must be 600–86400 seconds');
  return (participantId: string): IceCredentialBundle => {
    const servers: IceServerConfig[] = stunUrls.length
      ? [{ urls: stunUrls }]
      : [];
    if (turnUrls.length && secret) {
      const expiresSec = Math.floor(Date.now() / 1000) + lifetime;
      const username = `${expiresSec}:${participantId}`;
      servers.push({
        urls: turnUrls,
        username,
        credential: createHmac('sha1', secret)
          .update(username)
          .digest('base64'),
      });
      return { servers, expiresAt: expiresSec * 1000 };
    }
    return { servers };
  };
}

export function createIceConfig(env: NodeJS.ProcessEnv) {
  const bundle = createIceBundle(env);
  return (participantId: string): IceServerConfig[] =>
    bundle(participantId).servers;
}
