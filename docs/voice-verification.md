# 语音联调与验收记录

本文记录单房间 WebSocket 信令、WebRTC 语音与 TURN 中继的自动化测试及实机验证进展。

## 当前验证状态

- **自动化检查与测试**：
  - `pnpm check`：Prettier 格式、TypeScript（`shared` / `server` / `web`）及 Vite 生产构建全部通过。
  - `pnpm test`：共 **21 项** 自动化测试通过（服务端 8 项 + 前端 13 项），覆盖 5 人上限、重复加入隔离、退出与断线清理、定向信令转发、防发送者冒充、输入校验、跨源拒绝、房间口令与防暴力限流、TURN HMAC 临时凭证签发与 `refresh-ice` 冷却续期、应用层 `ping`/`pong` 保活、麦克风超时/取消与迟到流释放、强制中继切换、单人音量/本地静音、耳麦静音（Deafen）及通话中 `replaceTrack` 热切麦。
  - Compose 校验：`compose.yaml` 与 `infra/coturn/compose.yaml` 配置校验通过，生产镜像构建及健康检查通过。
- **公网联调与 4 人实测**：
  - 在公网 HTTPS/WSS 应用入口（`https://room.example.com`）与独立 Linux 公网 `coturn`（`turn.example.com:3478`，开放 `3478/tcp`、`3478/udp`、`49160–49360/udp`）环境下，完成了 4 人跨网络实时语音通话测试（涵盖 Chrome、Edge 等客户端）。
  - 通过独立 STUN/TURN 协议探针实测验证：8 路并发 `Allocate`、**Direct-to-Relay**（直连发往中继端口）与 **Relay-to-Relay**（双端强制中继互转）收发包均正常。
  - 实测定位并修复了以下生产问题：
    1. `coturn` 同时配置 `--max-bps=500000` 与 `--bps-capacity=2000000` 导致全局仅允许 4 条并发分配、第 5 条起报 `486 Allocation Bandwidth Quota Reached`（修复为 `--max-bps=100000`、`--bps-capacity=0`、`--user-quota=40`、`--total-quota=160`、端口段 `49160–49360/udp`）。
    2. Nginx WebSocket 60s 读超时与服务端单次丢 pong 即断开的问题（已升级为应用层 20s `ping`/`pong`、服务端 25s 宽容心跳 + 断线原因日志、Nginx `3600s` 超时）。
    3. 浏览器默认麦克风不一致导致无声（已在「音频与网络设置」中新增麦克风设备下拉热切换、当前采集设备名显示、硬件静音检测与实时收音电平测试条）。
- **尚未完成的验收项**：
  - 5 人满员连续 30 分钟长稳压测（记录端到端丢包、RTT、码率与中继带宽曲线）。
  - 屏幕共享（功能尚未实现，入口保持禁用占位）。

## 历史排障记录（本地早期阶段）

### 麦克风授权等待超时保护

早期加入流程直接等待 `getUserMedia`，当浏览器或系统权限弹窗长期无响应时页面会一直停留在加载状态。现已增加 20 秒超时、分步骤提示与取消按钮；超时或取消后恢复可重试状态，若旧请求在取消后才拿到设备流，会立即停止其所有轨道而不影响后续请求。

### 加入流程避免同步初始化 `AudioContext`

早期版本在请求麦克风前同步创建 `AudioContext`，可能受自动播放策略或系统音频输出状态阻塞。现已将加入流程与 `AudioContext` 完全解耦：通话中的说话状态与电平优先通过现有 `RTCPeerConnection` 的 `media-source` 统计异步读取；仅在用户主动打开「音频与网络设置」测试麦克风时按需启用本地电平预览，并在关闭弹窗时释放。
