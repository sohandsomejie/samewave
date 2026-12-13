/**
 * 动态人声门限（Noise Gate）+ 实时 dB 电平统计 AudioWorkletProcessor。
 * 支持通话中零中断动态调节阈值、滞回防抖、Attack/Hold/Release 平滑包络。
 */
class DynamicNoiseGateProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const init = options?.processorOptions ?? {};
    this.enabled = init.enabled !== false;
    this.openThresholdDb =
      typeof init.openThresholdDb === 'number' ? init.openThresholdDb : -50;
    this.holdMs = typeof init.holdMs === 'number' ? init.holdMs : 220;
    this.destroyed = false;
    this.isOpen = !this.enabled;
    this.holdRemainingSamples = 0;
    this.currentGain = this.enabled ? 0 : 1;
    this.meterDb = -90;
    this.blocksSinceReport = 0;

    this.port.onmessage = (event) => {
      const data = event.data;
      if (data === 'destroy') {
        this.destroyed = true;
        return;
      }
      if (!data || typeof data !== 'object') return;
      if (typeof data.enabled === 'boolean') {
        this.enabled = data.enabled;
        if (!this.enabled) {
          this.isOpen = true;
          this.holdRemainingSamples = 0;
        }
      }
      if (
        typeof data.openThresholdDb === 'number' &&
        Number.isFinite(data.openThresholdDb)
      ) {
        this.openThresholdDb = data.openThresholdDb;
      }
    };
  }

  process(inputs, outputs) {
    if (this.destroyed) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;

    const channel0 = input[0];
    const blockLen = channel0.length;
    if (!blockLen) return true;

    let sumSq = 0;
    for (let i = 0; i < blockLen; i++) {
      const s = channel0[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / blockLen);
    const blockDb = Math.max(-90, Math.min(0, 20 * Math.log10(rms + 1e-5)));

    // 电平条平滑：上升快、回落缓，视觉稳定不闪烁
    this.meterDb =
      blockDb > this.meterDb
        ? this.meterDb * 0.35 + blockDb * 0.65
        : this.meterDb * 0.8 + blockDb * 0.2;

    if (!this.enabled) {
      this.isOpen = true;
      this.holdRemainingSamples = 0;
    } else {
      const closeThresholdDb = this.openThresholdDb - 4;
      const holdSamples = Math.round((this.holdMs / 1000) * sampleRate);
      if (blockDb >= this.openThresholdDb) {
        this.isOpen = true;
        this.holdRemainingSamples = holdSamples;
      } else if (this.isOpen) {
        if (blockDb >= closeThresholdDb) {
          this.holdRemainingSamples = holdSamples;
        } else if (this.holdRemainingSamples > 0) {
          this.holdRemainingSamples -= blockLen;
        } else {
          this.isOpen = false;
        }
      }
    }

    const targetGain = this.isOpen ? 1 : 0;
    // 8ms 快速起音（不吞字头），150ms 柔和释音（不爆音）
    const attackStep = 1 / Math.max(1, 0.008 * sampleRate);
    const releaseStep = 1 / Math.max(1, 0.15 * sampleRate);
    const channelCount = Math.min(input.length, output.length);

    let gain = this.currentGain;
    for (let i = 0; i < blockLen; i++) {
      if (gain < targetGain) gain = Math.min(targetGain, gain + attackStep);
      else if (gain > targetGain)
        gain = Math.max(targetGain, gain - releaseStep);
      for (let ch = 0; ch < channelCount; ch++) {
        output[ch][i] = input[ch][i] * gain;
      }
    }
    this.currentGain = gain;

    // 约每 53ms（~19Hz）上报一次电平与门限开关状态
    if (++this.blocksSinceReport >= 20) {
      this.blocksSinceReport = 0;
      const normalized = Math.max(0, Math.min(1, (this.meterDb + 80) / 70));
      this.port.postMessage({
        db: Math.round(this.meterDb * 10) / 10,
        level: normalized,
        open: this.isOpen,
      });
    }

    return true;
  }
}

registerProcessor('samewave-noise-gate', DynamicNoiseGateProcessor);
