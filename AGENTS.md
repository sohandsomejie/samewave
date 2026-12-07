# Samewave · 同频

- 当前阶段接入真实单房间信令与 WebRTC 语音，房间上限保持 5 人；沿用现有界面。屏幕共享、账号鉴权与实际文字聊天仍不在本轮范围。
- 需求以 `docs/mvp.md` 为准，技术边界以 `docs/architecture.md` 为准。
- 交互初稿见 `docs/interaction-design.md`；默认页面使用 `useVoiceRoom` 的真实状态，不混入模拟成员。历史 `useRoomPrototype` 仅作为交互参考，不接入主页面。
- 前端位于 `apps/web`，后端位于 `apps/server`，共享类型位于 `packages/shared`。
- 使用 Node.js 24 和根目录 `packageManager` 指定的 pnpm 版本。
- 新增配置提供 `.env.example`，真实凭证不得提交或放入 `VITE_*` 环境变量。
- 对应改动提交前运行 `pnpm check` 和 `pnpm test`；涉及部署配置时同时校验 Compose。
- 根目录 `pnpm dev` 应能在无公网 STUN/TURN、无 Docker 的情况下启动网页、信令和健康检查；跨公网连接另需配置真实 ICE 服务。
- 不把本地占位页面或健康检查当作 WebRTC 功能已经完成的证明。
