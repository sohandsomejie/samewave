export type PreviewScenario = 'friends' | 'empty' | 'sharing' | 'reconnecting';
export type SharingState = 'none' | 'self' | 'friend';
export type PeerRoute = 'direct' | 'relay' | 'unknown';

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

export interface PeerConnectionDetail {
  id: string;
  name: string;
  state: RTCPeerConnectionState;
  stateLabel: string;
  route: PeerRoute;
  routeLabel: string;
  rttMs: number | null;
  sendKbps: number | null;
  recvKbps: number | null;
  packetLossPercent: number | null;
}

export interface RoomMember {
  id: string;
  name: string;
  initial: string;
  color: 'peach' | 'violet' | 'mint' | 'self';
  status: string;
  muted: boolean;
  speaking: boolean;
  isSelf?: boolean;
  sharing?: boolean;
  connectionState?: RTCPeerConnectionState;
  connectionLabel?: string;
  connectionBadge?: string;
  isRelay?: boolean;
  volume?: number;
  locallyMuted?: boolean;
  deafened?: boolean;
}
