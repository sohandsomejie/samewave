export type RoomSoundCue = 'join' | 'leave' | 'ptt-on' | 'ptt-off';

interface ToneStep {
  frequency: number;
  startOffsetSec: number;
  durationSec: number;
  gain: number;
  type?: OscillatorType;
}

const CUE_TONES: Record<RoomSoundCue, ToneStep[]> = {
  // 温暖柔和的双音上扬：朋友进房
  join: [
    { frequency: 523.25, startOffsetSec: 0, durationSec: 0.11, gain: 0.085 },
    { frequency: 659.25, startOffsetSec: 0.075, durationSec: 0.16, gain: 0.09 },
  ],
  // 轻柔双音下行：朋友离开
  leave: [
    { frequency: 587.33, startOffsetSec: 0, durationSec: 0.1, gain: 0.075 },
    { frequency: 440, startOffsetSec: 0.07, durationSec: 0.15, gain: 0.075 },
  ],
  // 按键说话按下：清脆轻声提示
  'ptt-on': [
    {
      frequency: 660,
      startOffsetSec: 0,
      durationSec: 0.045,
      gain: 0.06,
      type: 'triangle',
    },
  ],
  // 按键说话松开：轻柔低音收尾
  'ptt-off': [
    {
      frequency: 440,
      startOffsetSec: 0,
      durationSec: 0.05,
      gain: 0.05,
      type: 'triangle',
    },
  ],
};

let sharedContext: AudioContext | null = null;

function getSoundContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!sharedContext || sharedContext.state === 'closed') {
    sharedContext = new AudioContext();
  }
  return sharedContext;
}

/**
 * 惰性合成房间短提示音；仅在加入后的房间事件或按键说话交互时调用，
 * 不在加入麦克风权限流程中提前初始化 AudioContext。
 */
export function playRoomSound(cue: RoomSoundCue): void {
  try {
    const ctx = getSoundContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    for (const step of CUE_TONES[cue]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type ?? 'sine';
      osc.frequency.setValueAtTime(step.frequency, now + step.startOffsetSec);

      const start = now + step.startOffsetSec;
      const end = start + step.durationSec;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(
        step.gain,
        start + Math.min(0.014, step.durationSec * 0.35),
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.01);
    }
  } catch {
    /* 忽略受限浏览器或无音频输出设备时的播放异常。 */
  }
}

export function disposeRoomSound(): void {
  const ctx = sharedContext;
  sharedContext = null;
  if (ctx) void ctx.close().catch(() => {});
}
