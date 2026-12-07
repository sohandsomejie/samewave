# 参与贡献

欢迎向 **同频 · Samewave** 提交 Issue 和 Pull Request。本项目定位为轻量化、易自托管的熟人语音与共享小房间，提倡克制依赖与清晰边界。

## 开发环境

- Node.js `24.22+`（见 `.nvmrc`）
- pnpm `11.25.0`（见 `package.json` 的 `packageManager`）

```sh
nvm use
pnpm install --frozen-lockfile
pnpm dev
```

默认本地运行不需要 Docker 或公网 STUN/TURN：

- 前端：<http://localhost:5173>
- 后端健康检查：<http://127.0.0.1:3001/api/health>

## 代码结构

- `apps/web`：Vue 3 + TypeScript + Vite 前端
- `apps/server`：Node.js + TypeScript + `ws` 信令与健康检查服务
- `packages/shared`：前后端共享协议类型与常量（修改后需重新 build 或重启 `pnpm dev`）
- `infra/`：Dockerfile、Nginx 配置与独立 `coturn` 部署模板
- `docs/`：需求范围、技术方案、部署说明与验收记录

## 提交前检查

提交 PR 前请确认以下命令全部通过：

```sh
pnpm check
pnpm test
docker compose config --quiet
```

如果修改了 `infra/coturn/compose.yaml`，请同时校验：

```sh
TURN_PUBLIC_IP=203.0.113.10 TURN_REALM=turn.example.com TURN_SECRET=placeholder-secret-at-least-32-chars \
  docker compose -f infra/coturn/compose.yaml config --quiet
```

## 约定

- 新增环境变量须同步更新对应的 `.env.example` 与 `docs/deployment.md`，严禁提交真实密钥或将服务端密钥写入 `VITE_*`。
- 核心信令、ICE 配置或音频状态改动请补充对应的自动化测试（`apps/server/test` / `apps/web/test`）。
- 建议遵循 Conventional Commits（如 `feat:`、`fix:`、`docs:`、`refactor:`、`chore:`）。
