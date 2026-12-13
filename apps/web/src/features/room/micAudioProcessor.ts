import {
  loadRnnoise,
  RnnoiseWorkletNode,
} from '@sapphi-red/web-noise-suppressor';
import rnnoiseWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import rnnoiseWorkletUrl from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import noiseGateWorkletUrl from './noiseGateProcessor.js?url&no-inline';

export interface MicAudioProcessorConfig {
  aiNoiseSuppression: boolean;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
}

export interface MicMeterSample {
  db: number;
  level: number;
  open: boolean;
}

export interface MicAudioProcessor {
  readonly outputStream: MediaStream;
  readonly outputTrack: MediaStreamTrack;
  readonly aiActive: () => boolean;
  updateConfig: (next: Partial<MicAudioProcessorConfig>) => Promise<boolean>;
  replaceSourceStream: (stream: MediaStream) => void;
  destroy: () => void;
}

let cachedRnnoiseWasm: Promise<ArrayBuffer> | null = null;

function getRnnoiseWasmBinary(): Promise<ArrayBuffer> {
  if (!cachedRnnoiseWasm) {
    cachedRnnoiseWasm = loadRnnoise({
      url: rnnoiseWasmUrl,
      simdUrl: rnnoiseSimdWasmUrl,
    }).catch((error) => {
      cachedRnnoiseWasm = null;
      throw error;
    });
  }
  return cachedRnnoiseWasm;
}

/**
 * 构建纯前端麦克风音频处理管线：
 * Raw Mic -> [可选 RNNoise 48kHz WASM AI 降噪] -> 动态人声门限 + dB 电平 -> WebRTC 发送轨
 */
export async function createMicAudioProcessor(
  rawStream: MediaStream,
  initialConfig: MicAudioProcessorConfig,
  onMeter?: (sample: MicMeterSample) => void,
): Promise<MicAudioProcessor> {
  if (
    typeof AudioContext === 'undefined' ||
    typeof AudioWorkletNode === 'undefined'
  ) {
    throw new Error('当前浏览器不支持 AudioWorklet 音频处理。');
  }

  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 48000 });
  } catch {
    context = new AudioContext();
  }

  const config: MicAudioProcessorConfig = { ...initialConfig };
  let destroyed = false;
  let rnnoiseModuleLoaded = false;
  let rnnoiseNode: RnnoiseWorkletNode | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let gateNode: AudioWorkletNode | null = null;

  try {
    if (context.state === 'suspended') {
      await context.resume().catch(() => {});
    }
    await context.audioWorklet.addModule(noiseGateWorkletUrl);

    gateNode = new AudioWorkletNode(context, 'samewave-noise-gate', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        enabled: config.noiseGateEnabled,
        openThresholdDb: config.noiseGateThresholdDb,
        holdMs: 220,
      },
    });
    gateNode.port.onmessage = (event: MessageEvent<MicMeterSample>) => {
      if (destroyed || !event.data) return;
      onMeter?.(event.data);
    };

    const destination = context.createMediaStreamDestination();
    destination.channelCount = 1;
    gateNode.connect(destination);

    sourceNode = context.createMediaStreamSource(rawStream);

    const attachRnnoise = async (): Promise<boolean> => {
      if (destroyed || !sourceNode || !gateNode) return false;
      if (rnnoiseNode) return true;
      try {
        if (!rnnoiseModuleLoaded) {
          await context.audioWorklet.addModule(rnnoiseWorkletUrl);
          rnnoiseModuleLoaded = true;
        }
        const wasmBinary = await getRnnoiseWasmBinary();
        if (destroyed || !sourceNode || !gateNode) return false;
        // 拷贝副本防止 transfer 后缓存 buffer 被 detach
        const node = new RnnoiseWorkletNode(context, {
          maxChannels: 1,
          wasmBinary: wasmBinary.slice(0),
        });
        sourceNode.disconnect();
        sourceNode.connect(node);
        node.connect(gateNode);
        rnnoiseNode = node;
        return true;
      } catch {
        // AI 模型加载失败时无缝回退直连门限，不中断语音
        try {
          sourceNode.disconnect();
          sourceNode.connect(gateNode);
        } catch {
          /* ignore */
        }
        return false;
      }
    };

    const detachRnnoise = () => {
      if (!sourceNode || !gateNode) return;
      try {
        sourceNode.disconnect();
      } catch {
        /* ignore */
      }
      if (rnnoiseNode) {
        try {
          rnnoiseNode.disconnect();
          rnnoiseNode.destroy();
        } catch {
          /* ignore */
        }
        rnnoiseNode = null;
      }
      sourceNode.connect(gateNode);
    };

    if (config.aiNoiseSuppression) {
      await attachRnnoise();
    } else {
      sourceNode.connect(gateNode);
    }

    const outputTrack = destination.stream.getAudioTracks()[0];
    if (!outputTrack) throw new Error('未能创建降噪音频输出轨道。');

    return {
      outputStream: destination.stream,
      outputTrack,
      aiActive: () => rnnoiseNode !== null,
      async updateConfig(next) {
        if (destroyed || !gateNode) return false;
        if (typeof next.noiseGateEnabled === 'boolean')
          config.noiseGateEnabled = next.noiseGateEnabled;
        if (typeof next.noiseGateThresholdDb === 'number')
          config.noiseGateThresholdDb = next.noiseGateThresholdDb;
        gateNode.port.postMessage({
          enabled: config.noiseGateEnabled,
          openThresholdDb: config.noiseGateThresholdDb,
        });
        if (typeof next.aiNoiseSuppression === 'boolean') {
          config.aiNoiseSuppression = next.aiNoiseSuppression;
          if (config.aiNoiseSuppression) return attachRnnoise();
          detachRnnoise();
          return true;
        }
        return true;
      },
      replaceSourceStream(nextRawStream) {
        if (destroyed || !gateNode) return;
        try {
          sourceNode?.disconnect();
        } catch {
          /* ignore */
        }
        sourceNode = context.createMediaStreamSource(nextRawStream);
        if (rnnoiseNode) sourceNode.connect(rnnoiseNode);
        else sourceNode.connect(gateNode);
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        try {
          sourceNode?.disconnect();
        } catch {
          /* ignore */
        }
        if (rnnoiseNode) {
          try {
            rnnoiseNode.disconnect();
            rnnoiseNode.destroy();
          } catch {
            /* ignore */
          }
          rnnoiseNode = null;
        }
        if (gateNode) {
          try {
            gateNode.port.postMessage('destroy');
            gateNode.disconnect();
          } catch {
            /* ignore */
          }
          gateNode = null;
        }
        for (const track of destination.stream.getTracks()) track.stop();
        void context.close().catch(() => {});
      },
    };
  } catch (error) {
    void context.close().catch(() => {});
    throw error;
  }
}
