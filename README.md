# 同频 · Samewave

[![CI](https://github.com/sohandsomejie/samewave/actions/workflows/ci.yml/badge.svg)](https://github.com/sohandsomejie/samewave/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-8f74f8.svg)](LICENSE)
![Node 24](https://img.shields.io/badge/Node.js-24.x-339933.svg)
![Vue 3](https://img.shields.io/badge/Vue-3-42b883.svg)

轻量化、可自托管的熟人 WebRTC 语音频道。打开同一个链接即可进房开麦，无须注册账号、无数据库依赖，适合 2–5 位朋友日常开黑、聊天与挂机陪伴。

## 特性一览

### 已实现（当前可用）

- **固定单房间 WebRTC 语音（上限 5 人）**：全互连（Full-Mesh）音频通话，默认由浏览器 ICE 优先 P2P 直连，复杂 NAT 场景自动回落 TURN 中继。
- **现代暗色语音舞台 UI**：按在线人数自动排布 1 / 2 / 4 / 5 人大卡片网格，带实时说话呼吸光环、网络路径与延迟角标、底部悬浮语音控制岛与窄屏/分屏适配。
- **开黑高频音频控制**：
  - 单人独立音量滑块（0%–100%）与本地一键屏蔽，按昵称记忆在本机浏览器。
  - 耳机静音（Deafen）：一键屏蔽所有远端声音并同步闭麦；开麦快捷键 `M`。
  - 麦克风设备热切换（`RTCRtpSender.replaceTrack` 不断通话）与实时收音电平测试条，支持检测硬件/系统静音状态。
- **自托管与弱网稳定性**：
  - 可选服务端房间口令（`ROOM_PASSCODE`，常量时间比对 + 连续错误限流，未验证前隐藏成员列表）。
  - 服务端签发 HMAC-SHA1 短期 TURN 凭证（`TURN_SECRET` 永不进入浏览器），支持会话内自动续期（`refresh-ice` + `setConfiguration`）。
  - 前端一键切换「强制使用中继服务器（TURN）」与实时连接质量面板（直连/中继路径、RTT 延迟、收发码率 kbps、丢包率）。
  - 应用层 `ping` / `pong` 保活、宽容心跳与断线自动重连 / ICE 重启恢复。

### 规划中（Roadmap）

- 屏幕共享（同一时间 1 人共享，按需观看，语音优先于画面）
- 房间文字聊天（当前界面保留常显禁用占位，不产生消息请求）

## 快速开始（本地开发）

环境要求：Node.js `24.22+`（见 `.nvmrc`）与 `pnpm 11.25.0`。本地运行无需 Docker 或公网 STUN/TURN。

```sh
nvm use
npm install --global pnpm@11.25.0
pnpm install --frozen-lockfile
pnpm dev
```

启动后访问：

- 网页：<http://localhost:5173>
- 后端健康检查：<http://127.0.0.1:3001/api/health>
- 经前端代理的健康检查：<http://localhost:5173/api/health>

常用命令：

```sh
pnpm check        # 格式检查、全量类型检查与生产构建
pnpm test         # 服务端信令/ICE 集成测试 + 前端语音状态回归测试
pnpm format       # Prettier 自动格式化
pnpm build        # 按依赖顺序构建全部 workspace 包
```

## Docker 部署

### 1. 本机试运行

```sh
docker compose up --build -d
```

访问 <http://localhost:8080>（仅绑定 `127.0.0.1:8080`）。

### 2. 公网自托管与 STUN/TURN

跨公网使用需要：

1. 在反向代理（Caddy / Nginx 等）为应用配置域名与 HTTPS（前端会自动升级为 `wss://`），并确保 `/api/room` 正确转发 WebSocket 与原始 `Host` 头。
2. 在具有公网 IP 的 Linux 主机独立启动 `infra/coturn/compose.yaml`，并在应用服务端配置 `STUN_URLS`、`TURN_URLS`、`TURN_SECRET`（可选 `ROOM_PASSCODE`）。

完整步骤、防火墙端口清单与 `coturn` 配额避坑指南见 [部署说明](docs/deployment.md)。

## 项目结构

```text
apps/web/          Vue 3 + TypeScript + Vite 前端（语音舞台、控制岛、音频/网络设置）
apps/server/       Node.js + TypeScript + ws 信令、口令校验、短期 TURN 凭证与健康检查
packages/shared/   前后端共享信令协议类型与房间常量
infra/docker/      前后端多阶段生产 Dockerfile
infra/nginx/       静态资源与 /api/room WebSocket 反向代理配置
infra/coturn/      独立 STUN/TURN（coturn）Compose 部署模板
docs/              需求范围、技术方案、部署说明与实测验收记录
```

## 技术栈

- **前端**：Vue 3、TypeScript、Vite、原生 WebRTC API（Perfect Negotiation / Trickle ICE / `getStats` / `replaceTrack`）
- **后端**：Node.js 24、TypeScript、`ws`（零数据库内存态单房间信令）
- **中继**：`coturn`（RFC 5766 / 短期 HMAC-SHA1 REST 凭证）

## 文档与规范

- [需求与范围（MVP）](docs/mvp.md)
- [技术架构方案](docs/architecture.md)
- [部署与 coturn 说明](docs/deployment.md)
- [语音联调与验收记录](docs/voice-verification.md)
- [参与贡献](CONTRIBUTING.md)
- [安全策略](SECURITY.md)

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
