# 安全策略

## 报告安全漏洞

如果你在 **同频 · Samewave** 中发现安全问题（例如越权信令、XSS、SSRF、密钥泄露风险等），请**不要**直接在公开 Issue 中披露利用细节，请通过 GitHub Security Advisories（仓库页面 `Security -> Advisories -> Report a vulnerability`）私密提交。

## 自托管安全建议

1. **必须启用 HTTPS / WSS**：浏览器在非 `localhost` 环境下要求安全上下文才允许调用麦克风，且信令口令与 SDP 交换依赖 TLS 保护。
2. **保护服务端密钥**：`TURN_SECRET` 与 `ROOM_PASSCODE` 只能保存在服务端 `.env` 或密钥管理中，严禁提交到仓库或写入前端 `VITE_*` 变量。
3. **保留 coturn 内网拒绝列表**：`infra/coturn/compose.yaml` 默认禁止向回环、RFC1918 私网、CGNAT（`100.64.0.0/10`）、链路本地及 IPv6 内网地址中继，防止 TURN 被滥用为内网跳板（SSRF）。
4. **配置来源校验与访问口令**：公网部署时保持同源反代（正确透传 `Host`），前后端分域时明确配置 `ALLOWED_ORIGINS`；熟人房间建议开启 `ROOM_PASSCODE`。
5. **理解项目定位**：当前版本为单房间轻量化自托管应用，房间口令用于防误入与基础限流，不替代企业级账号与权限系统。
