export type PreviewScenario = 'friends' | 'empty' | 'sharing' | 'reconnecting';
export type SharingState = 'none' | 'self' | 'friend';
export type PeerRoute = 'direct' | 'relay' | 'unknown';
export type VideoLimitationReason =
  'none' | 'bandwidth' | 'cpu' | 'other' | null;

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

export interface VideoStatsSummary {
  codec: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  encoder: string | null;
  limitation: VideoLimitationReason;
  limitationLabel: string | null;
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
  video: VideoStatsSummary | null;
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
