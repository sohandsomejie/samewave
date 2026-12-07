export const ROOM_CAPACITY = 5;
export const NICKNAME_MAX_LENGTH = 16;
export const PASSCODE_MAX_LENGTH = 64;

export interface RoomParticipant {
  id: string;
  nickname: string;
  muted: boolean;
  speaking: boolean;
}

export interface RoomSnapshot {
  capacity: number;
  members: RoomParticipant[];
}

export interface IceServerConfig {
  urls: string[];
  username?: string;
  credential?: string;
}

export type SignalData =
  | {
      kind: 'description';
      description: { type: 'offer' | 'answer'; sdp: string };
    }
  | {
      kind: 'candidate';
      candidate: {
        candidate: string;
        sdpMid?: string | null;
        sdpMLineIndex?: number | null;
        usernameFragment?: string | null;
      };
    };

export type ClientMessage =
  | { type: 'join'; nickname: string; muted: boolean; passcode?: string }
  | { type: 'leave' }
  | { type: 'state'; muted: boolean; speaking: boolean }
  | { type: 'signal'; to: string; data: SignalData }
  | { type: 'refresh-ice' }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'welcome'; room: RoomSnapshot; passcodeRequired: boolean }
  | { type: 'room'; room: RoomSnapshot }
  | {
      type: 'joined';
      id: string;
      room: RoomSnapshot;
      iceServers: IceServerConfig[];
      iceExpiresAt?: number;
    }
  | {
      type: 'ice-servers';
      iceServers: IceServerConfig[];
      iceExpiresAt?: number;
    }
  | { type: 'signal'; from: string; data: SignalData }
  | { type: 'pong' }
  | {
      type: 'error';
      code:
        | 'ROOM_FULL'
        | 'INVALID_MESSAGE'
        | 'NOT_JOINED'
        | 'ALREADY_JOINED'
        | 'PEER_UNAVAILABLE'
        | 'RATE_LIMITED'
        | 'INVALID_PASSCODE';
      message: string;
    };
