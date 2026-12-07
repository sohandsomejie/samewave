import type { IceServerConfig, SignalData } from '@samewave/shared';
import type { PeerRoute } from './types';

export interface PeerStatsSnapshot {
  route: PeerRoute;
  rttMs: number | null;
  sendKbps: number | null;
  recvKbps: number | null;
  packetLossPercent: number | null;
}

interface PreviousStatsSample {
  at: number;
  bytesSent: number | null;
  bytesReceived: number | null;
  packetsReceived: number | null;
  packetsLost: number | null;
}

interface VoicePeerOptions {
  selfId: string;
  peerId: string;
  stream: MediaStream;
  iceServers: IceServerConfig[];
  iceTransportPolicy?: RTCIceTransportPolicy;
  onSignal: (data: SignalData) => void;
  onTrack: (event: RTCTrackEvent) => void;
  onState: (state: RTCPeerConnectionState) => void;
  onError: (error: unknown) => void;
}

/** 一对成员一个实例；默认优先直连，可按用户设置切换为强制中继，支持同时发起协商。 */
export class VoicePeer {
  private readonly pc: RTCPeerConnection;
  private readonly polite: boolean;
  private iceServers: IceServerConfig[];
  private iceTransportPolicy: RTCIceTransportPolicy;
  private makingOffer = false;
  private ignoreOffer = false;
  private settingAnswer = false;
  private closed = false;
  private queuedCandidates: RTCIceCandidateInit[] = [];
  private incoming: Promise<void> = Promise.resolve();
  private restartTimer: ReturnType<typeof setTimeout> | undefined;
  private automaticRestarts = 0;
  private previousStats: PreviousStatsSample | null = null;

  constructor(private readonly options: VoicePeerOptions) {
    this.polite = options.selfId > options.peerId;
    this.iceServers = options.iceServers;
    this.iceTransportPolicy = options.iceTransportPolicy ?? 'all';
    this.pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceTransportPolicy: this.iceTransportPolicy,
    });
    this.pc.ontrack = (event) => {
      if (!this.closed) options.onTrack(event);
    };
    this.pc.onicecandidate = ({ candidate }) => {
      if (!this.closed && candidate)
        options.onSignal({
          kind: 'candidate',
          candidate: { ...candidate.toJSON(), candidate: candidate.candidate },
        });
    };
    this.pc.onconnectionstatechange = () => {
      if (this.closed) return;
      options.onState(this.pc.connectionState);
      if (this.pc.connectionState === 'connected') {
        this.automaticRestarts = 0;
        clearTimeout(this.restartTimer);
      } else if (this.pc.connectionState === 'disconnected') {
        this.scheduleAutomaticRestart(4000);
      } else if (this.pc.connectionState === 'failed') {
        const delays = [1000, 3000, 6000];
        this.scheduleAutomaticRestart(delays[this.automaticRestarts] ?? 6000);
      }
    };
    this.pc.oniceconnectionstatechange = () => {
      if (this.closed) return;
      if (
        (this.pc.iceConnectionState === 'connected' ||
          this.pc.iceConnectionState === 'completed') &&
        this.pc.connectionState === 'connected'
      ) {
        this.automaticRestarts = 0;
        clearTimeout(this.restartTimer);
        options.onState('connected');
      } else if (this.pc.iceConnectionState === 'failed') {
        const delays = [1000, 3000, 6000];
        this.scheduleAutomaticRestart(delays[this.automaticRestarts] ?? 6000);
      }
    };
    this.pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await this.pc.setLocalDescription();
        if (!this.closed) this.sendDescription();
      } catch (error) {
        if (!this.closed) options.onError(error);
      } finally {
        this.makingOffer = false;
      }
    };
    for (const track of options.stream.getAudioTracks())
      this.pc.addTrack(track, options.stream);
  }

  private sendDescription() {
    const description = this.pc.localDescription;
    if (
      description &&
      (description.type === 'offer' || description.type === 'answer')
    ) {
      this.options.onSignal({
        kind: 'description',
        description: { type: description.type, sdp: description.sdp },
      });
    }
  }

  receive(data: SignalData) {
    // WebSocket 按顺序到达，但异步 setRemoteDescription 仍需要串行处理。
    this.incoming = this.incoming
      .then(async () => {
        if (this.closed) return;
        if (data.kind === 'description') {
          const ready =
            !this.makingOffer &&
            (this.pc.signalingState === 'stable' || this.settingAnswer);
          this.ignoreOffer =
            !this.polite && data.description.type === 'offer' && !ready;
          if (this.ignoreOffer) return;
          this.settingAnswer = data.description.type === 'answer';
          try {
            await this.pc.setRemoteDescription(data.description);
          } finally {
            this.settingAnswer = false;
          }
          if (this.closed) return;
          for (const candidate of this.queuedCandidates.splice(0))
            await this.addCandidate(candidate);
          if (data.description.type === 'offer') {
            await this.pc.setLocalDescription();
            if (!this.closed) this.sendDescription();
          }
        } else if (!this.ignoreOffer) {
          if (!this.pc.remoteDescription) {
            if (this.queuedCandidates.length < 128)
              this.queuedCandidates.push(data.candidate);
          } else await this.addCandidate(data.candidate);
        }
      })
      .catch((error) => {
        if (!this.closed) this.options.onError(error);
      });
    return this.incoming;
  }

  private async addCandidate(candidate: RTCIceCandidateInit) {
    try {
      await this.pc.addIceCandidate(candidate);
    } catch (error) {
      if (!this.ignoreOffer && !this.closed) throw error;
    }
  }

  get connectionState(): RTCPeerConnectionState {
    return this.pc.connectionState;
  }

  private scheduleAutomaticRestart(delayMs: number) {
    if (this.closed || this.automaticRestarts >= 3) return;
    clearTimeout(this.restartTimer);
    this.automaticRestarts += 1;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      if (!this.closed && this.pc.connectionState !== 'connected')
        this.restart();
    }, delayMs);
  }

  restart() {
    if (!this.closed) this.pc.restartIce();
  }

  updateIceServers(
    iceServers: IceServerConfig[],
    iceTransportPolicy = this.iceTransportPolicy,
  ): boolean {
    this.iceServers = iceServers;
    this.iceTransportPolicy = iceTransportPolicy;
    if (this.closed || typeof this.pc.setConfiguration !== 'function')
      return false;
    try {
      this.pc.setConfiguration({
        iceServers: this.iceServers,
        iceTransportPolicy: this.iceTransportPolicy,
      });
      return true;
    } catch {
      /* 忽略旧浏览器不支持动态更新 ICE 配置的异常，保持现有通话不中断。 */
      return false;
    }
  }

  setTransportPolicy(policy: RTCIceTransportPolicy): boolean {
    if (this.closed) return false;
    this.automaticRestarts = 0;
    clearTimeout(this.restartTimer);
    const updated = this.updateIceServers(this.iceServers, policy);
    if (updated && typeof this.pc.restartIce === 'function')
      this.pc.restartIce();
    return updated;
  }

  async replaceAudioTrack(track: MediaStreamTrack): Promise<boolean> {
    if (this.closed || typeof this.pc.getSenders !== 'function') return false;
    const sender = this.pc
      .getSenders()
      .find((item) => item.track?.kind === 'audio' || item.track === null);
    if (!sender || typeof sender.replaceTrack !== 'function') return false;
    try {
      await sender.replaceTrack(track);
      return true;
    } catch {
      return false;
    }
  }

  async localAudioLevel(): Promise<number> {
    if (this.closed) return 0;
    try {
      const stats = await this.pc.getStats();
      let level = 0;
      stats.forEach((report) => {
        if (
          report.type === 'media-source' &&
          report.kind === 'audio' &&
          typeof report.audioLevel === 'number' &&
          Number.isFinite(report.audioLevel)
        )
          level = Math.max(level, Math.min(1, report.audioLevel));
      });
      return level;
    } catch {
      return 0;
    }
  }

  async collectStats(): Promise<PeerStatsSnapshot> {
    if (this.closed || this.pc.connectionState !== 'connected') {
      this.previousStats = null;
      return {
        route: 'unknown',
        rttMs: null,
        sendKbps: null,
        recvKbps: null,
        packetLossPercent: null,
      };
    }
    try {
      const stats = await this.pc.getStats();
      let pair: RTCStats | undefined;
      let bytesSent: number | null = null;
      let bytesReceived: number | null = null;
      let packetsReceived: number | null = null;
      let packetsLost: number | null = null;

      stats.forEach((report) => {
        if (report.type === 'transport' && report.selectedCandidatePairId)
          pair = stats.get(report.selectedCandidatePairId);
        if (
          report.type === 'outbound-rtp' &&
          report.kind === 'audio' &&
          typeof report.bytesSent === 'number'
        )
          bytesSent = (bytesSent ?? 0) + report.bytesSent;
        if (report.type === 'inbound-rtp' && report.kind === 'audio') {
          if (typeof report.bytesReceived === 'number')
            bytesReceived = (bytesReceived ?? 0) + report.bytesReceived;
          if (typeof report.packetsReceived === 'number')
            packetsReceived = (packetsReceived ?? 0) + report.packetsReceived;
          if (typeof report.packetsLost === 'number')
            packetsLost = (packetsLost ?? 0) + report.packetsLost;
        }
      });
      if (!pair)
        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            report.nominated &&
            report.state === 'succeeded'
          )
            pair = report;
        });

      let route: PeerRoute = 'unknown';
      let rttMs: number | null = null;
      if (pair) {
        const selected = pair as RTCStats & {
          localCandidateId?: string;
          remoteCandidateId?: string;
          currentRoundTripTime?: number;
        };
        const local = selected.localCandidateId
          ? stats.get(selected.localCandidateId)
          : undefined;
        const remote = selected.remoteCandidateId
          ? stats.get(selected.remoteCandidateId)
          : undefined;
        if (local && remote)
          route =
            local.candidateType === 'relay' || remote.candidateType === 'relay'
              ? 'relay'
              : 'direct';
        if (
          typeof selected.currentRoundTripTime === 'number' &&
          Number.isFinite(selected.currentRoundTripTime)
        )
          rttMs = Math.max(0, Math.round(selected.currentRoundTripTime * 1000));
      }

      const now = Date.now();
      let sendKbps: number | null = null;
      let recvKbps: number | null = null;
      let packetLossPercent: number | null = null;
      const prev = this.previousStats;
      if (prev && now > prev.at) {
        const elapsedSec = (now - prev.at) / 1000;
        if (
          bytesSent !== null &&
          prev.bytesSent !== null &&
          bytesSent >= prev.bytesSent
        )
          sendKbps =
            Math.round(
              (((bytesSent - prev.bytesSent) * 8) / elapsedSec / 1000) * 10,
            ) / 10;
        if (
          bytesReceived !== null &&
          prev.bytesReceived !== null &&
          bytesReceived >= prev.bytesReceived
        )
          recvKbps =
            Math.round(
              (((bytesReceived - prev.bytesReceived) * 8) / elapsedSec / 1000) *
                10,
            ) / 10;
        if (
          packetsReceived !== null &&
          prev.packetsReceived !== null &&
          packetsLost !== null &&
          prev.packetsLost !== null
        ) {
          const dRecv = Math.max(0, packetsReceived - prev.packetsReceived);
          const dLost = Math.max(0, packetsLost - prev.packetsLost);
          const total = dRecv + dLost;
          packetLossPercent =
            total > 0 ? Math.round((dLost / total) * 1000) / 10 : 0;
        }
      }
      this.previousStats = {
        at: now,
        bytesSent,
        bytesReceived,
        packetsReceived,
        packetsLost,
      };
      return { route, rttMs, sendKbps, recvKbps, packetLossPercent };
    } catch {
      return {
        route: 'unknown',
        rttMs: null,
        sendKbps: null,
        recvKbps: null,
        packetLossPercent: null,
      };
    }
  }

  async connectionType(): Promise<PeerRoute> {
    return (await this.collectStats()).route;
  }

  close() {
    this.closed = true;
    this.previousStats = null;
    clearTimeout(this.restartTimer);
    this.queuedCandidates = [];
    this.pc.ontrack = null;
    this.pc.onicecandidate = null;
    this.pc.onnegotiationneeded = null;
    this.pc.onconnectionstatechange = null;
    this.pc.oniceconnectionstatechange = null;
    this.pc.close();
  }
}
