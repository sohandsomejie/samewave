# 部署说明

普通本地开发直接运行 `pnpm dev`，不需要 Docker 或公网 TURN。本文档覆盖本机容器试运行、公网 HTTPS/WSS 部署，以及独立 `coturn` STUN/TURN 服务器的配置与排障要点。

## 1. 应用容器试运行

在仓库根目录执行：

```sh
docker compose config --quiet
docker compose up --build -d
```

访问 <http://localhost:8080> 和 <http://localhost:8080/api/health>。默认 Compose 仅将前端入口绑定在 `127.0.0.1:8080`，后端只在容器内部网络暴露；停止执行 `docker compose down`。

Dockerfile 使用锁文件构建，后端通过 `pnpm deploy --legacy --prod` 收集生产依赖与 `@samewave/shared`，最终以非特权 `node` 用户运行。

## 2. 公网反向代理与 HTTPS/WSS

浏览器在非 `localhost` 环境下必须使用 HTTPS 才允许调用麦克风，前端会自动根据页面协议升级为 `wss://`。

- 内置 `infra/nginx/default.conf` 已为 `/api/room` 配置 `Upgrade`、`Connection "upgrade"`、`proxy_buffering off` 及 `3600s` 读写超时。
- 若外层还有 Caddy / Nginx / 网关反向代理，须同时放行 WebSocket 升级，并**透传包含端口的原始 `Host` 头**；否则后端同源 `Origin` 校验会返回 `403`。
- 若前后端分域部署，请在服务端配置 `ALLOWED_ORIGINS`（逗号分隔的完整 Origin，如 `https://room.example.com`）。

## 3. 配置服务端环境变量

本地开发在 `apps/server/.env` 配置；容器部署通过根目录 `.env` 或宿主环境变量传入 `compose.yaml`（参考 [apps/server/.env.example](../apps/server/.env.example)）。**严禁将 `.env` 提交到 Git，严禁将任何密钥写入 `VITE_*`。**

```dotenv
# STUN / TURN 地址（留空时不连接外部 ICE 服务，仅适合本机/局域网验证）
STUN_URLS=stun:turn.example.com:3478
TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp

# 与 coturn 的 TURN_SECRET 完全一致，至少 32 位随机字符
TURN_SECRET=<replace-with-a-long-random-secret>
TURN_CREDENTIAL_TTL=3600

# 可选：房间访问口令（留空表示不启用；开启后未输入正确口令无法查看成员列表）
# ROOM_PASSCODE=<optional-room-passcode>

# 可选：仅当前后端分域时需要
# ALLOWED_ORIGINS=https://room.example.com
```

说明：

- 后端在加入成功时签发 coturn REST 风格 HMAC-SHA1 短期凭证，并在客户端会话达到凭证有效期约 75% 时通过 `refresh-ice` 自动无感续期（`RTCPeerConnection.setConfiguration`），不中断通话。
- 默认 `iceTransportPolicy` 为 `all`（优先直连、必要时中继）；用户也可在前端「音频与网络设置」中按需开启「强制使用中继服务器（TURN）」。

## 4. 独立部署 coturn（STUN/TURN）

`infra/coturn/compose.yaml` 面向有公网连通性的 Linux 服务器，采用 `network_mode: host`。请勿把本机 Docker Desktop 启动等同于公网穿透验证。

```sh
cd infra/coturn
cp .env.example .env
# 编辑 .env：填写真实公网 IP（云主机 1:1 NAT 写 公网IP/私网IP）、realm 与至少 32 位随机密钥
docker compose config --quiet
docker compose up -d
```

### 防火墙与安全组端口

宿主机防火墙与云厂商安全组必须同时放行：

- `3478/UDP`：STUN 与 TURN/UDP
- `3478/TCP`：TURN/TCP 客户端入口
- `49160–49360/UDP`：媒体中继端口段（201 个端口，满足 5 人满员全互连与重连冗余）

### 云主机（NAT / EIP）与配额避坑

- **1:1 NAT 映射**：阿里云 / 腾讯云 / AWS 等云主机通常网卡上只有私网 IP，`TURN_PUBLIC_IP` 需写成 `公网IP/私网IP`（例如 `203.0.113.10/172.16.0.10`）；如果服务器有多张网卡（如 Docker 网桥、组网虚拟网卡），建议显式追加 `--listening-ip=<私网IP>` 和 `--relay-ip=<私网IP>`，避免 coturn 自动绑定多余网卡。
- **避免 `486 Allocation Bandwidth Quota Reached`**：coturn 同时设置 `--max-bps` 与非零 `--bps-capacity` 时，会按 `bps-capacity / max-bps` 预扣全局并发分配上限（例如 `2000000 / 500000 = 4`，5 人房第 5 条分配即被拒绝）。模板默认采用 `--max-bps=750000`（单路约 6 Mbps，可同时承载 1080p 30/60fps 屏幕共享与 Opus 语音）+ `--bps-capacity=0`，并通过 `--user-quota=40` 与 `--total-quota=160` 控制总分配数。
- **SSRF 防护**：模板默认拒绝向回环、RFC1918 私网、CGNAT（`100.64.0.0/10`）、链路本地与 IPv6 私网中继；日志中出现 `A peer IP 192.168.x.x denied` 属于浏览器上报局域网候选时的正常拦截，不影响公网直连或中继。
- **TURN/TLS**：模板默认关闭 TLS/DTLS 监听（浏览器 WebRTC 媒体本身已强制 DTLS-SRTP 端到端加密）。若目标网络屏蔽普通 `3478` 端口，可另行配置证书启用 `turns:`（`5349/TCP` 或独立 `443/TCP`）。
