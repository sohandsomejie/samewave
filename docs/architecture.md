# 技术方案

## 组件边界

| 组件     | 技术                           | 业务阶段职责                                 |
| -------- | ------------------------------ | -------------------------------------------- |
| 网页     | Vue 3、TypeScript、Vite        | 成员展示、设备采集、音视频播放和控制         |
| 业务服务 | Node.js、TypeScript、WebSocket | 成员状态、共享资格、信令转发、临时 TURN 凭证 |
| 共享包   | TypeScript 类型与常量          | 前后端协议契约、5 人上限及昵称长度           |
| 网络辅助 | coturn                         | STUN 地址发现和 TURN 媒体中继                |

当前实现 `GET /api/health` 与 `WS /api/room`，房间与成员状态保存在内存中，单实例运行，无数据库、Redis 或 SFU。服务重启后成员重新加入；页面已自动重连。屏幕共享相关规则尚待实现。

## 媒体连接

- 每对成员独立建立一个 `RTCPeerConnection`，当前连接承载双方语音，未来扩展共享轨道。
- 同时配置 STUN 和 TURN，`iceTransportPolicy` 保持默认 `all`，由浏览器 ICE 收集、检查和选择候选路径。
- ICE 通常偏好直连，但不把过程写成严格的“所有直连尝试失败后才尝试 TURN”。
- 同一个房间允许直连与中继并存。STUN 不转发媒体；TURN 仅中继对应连接，不做 SFU 式一对多分发。
- 房间最多 5 人，满员时有 10 组两两连接，每人维护 4 组。共享者需要向最多 4 位观看者分别发送，需关注其上行带宽。

## 信令与状态

WebSocket 已承载加入/退出、成员静音与说话状态、Offer/Answer、ICE candidate、心跳与重连同步。服务端分配成员 ID，只允许已加入者向当前房间的其他成员发送信令。未加入者只观察成员列表，最多 32 个观察/成员连接。共享资格与观看意愿留待下一阶段。

入站消息限制为 32 KiB、每秒每连接 120 条，校验昵称与信令字段；默认校验浏览器 Origin 与请求 Host 一致，额外来源通过 ALLOWED_ORIGINS 配置。可选配置 `ROOM_PASSCODE` 启用房间共享口令（常量时间比对，未通过口令的访客不接收成员列表，单连接连续输错 5 次断开限流）；这些限制面向熟人防误入，不替代完整用户鉴权。

使用 Trickle ICE 降低建连等待时间；远端描述尚未设置时暂存 candidate。采用 Perfect Negotiation 处理同时协商的冲突。每次加入产生新成员 ID，断线重入会关闭旧连接；客户端忽略已取消的加入回执和已释放连接的异步结果。

信令短暂中断时保留仍然可用的媒体连接；恢复后同步成员状态。媒体持续失败时尝试 ICE restart，必要时重建对应连接。退出和页面销毁时清理媒体轨道、连接、事件和计时器。

## 屏幕共享与流量

共享资格由服务端统一裁决。只给主动观看者发送共享媒体；停止观看时停止对应发送，不能只隐藏视频元素。共享轨道结束后同步清理状态，保留麦克风语音。

第一版建议屏幕上限为 720p、15 fps、每位观众约 1.5 Mbps，可集中调整。共享系统/游戏声音依赖浏览器和操作系统能力。

计划使用 `getStats()` 展示每条连接的选中路径、收发码率和丢包情况。判定中继时检查选中候选对的两端，任一端为 `relay` 都表示涉及 TURN。浏览器统计用于排障，实际流量预算以服务器/云平台计量为准。

后端在 WebSocket 加入成功回执中签发短期 TURN 凭证，使用 coturn REST 风格 HMAC-SHA1；共享密钥不进入浏览器。默认有效期为一小时，客户端在有效期约 75% 时通过 `refresh-ice` 自动请求续期，并通过 `RTCPeerConnection.setConfiguration` 热更新现有连接配置，不中断正在进行的语音。coturn 配额与速率限制作为兜底，月度流量预算另行统计。音视频不会因为部署 coturn 就自动可用，仍需完成信令与客户端逻辑。

## 官方参考

- [WebRTC 连接和信令](https://webrtc.org/getting-started/peer-connections)
- [ICE 候选优先级](https://www.rfc-editor.org/rfc/rfc8445.html)
- [Perfect Negotiation](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Perfect_negotiation)
- [屏幕捕获与音频限制](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia)
- [coturn 配置](https://github.com/coturn/coturn/blob/master/README.turnserver)
