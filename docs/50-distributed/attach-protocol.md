# Attach 协议 v1（服务端节点与设备附加）

> 状态：🌿 · 最后更新：2026-12-06
> 上游：ADR-0004（对等节点）、`50-distributed/topology-and-sync.md` §2–§8、`50-distributed/local-first.md` §4
> 实现：`src-tauri/crates/phi-attach/`、`phi-headless serve`、`phi-headless attach`
> 定位：M4「v1 服务端节点 + 同机/局域网 attach」的落地契约。跨公网、复制与换端仍是 R1/R2 预留。

---

## 0. 一句话

**节点把「命令 + 事件流」暴露成一个 TLS WebSocket 端点；设备先用一次性连接链接换取信任（Ed25519 公钥即身份），之后每次连接签名挑战；写者始终是节点，附加者只能发命令、读事件。**

---

## 1. v1 范围（诚实声明）

| 能力 | v1 | 说明 |
|---|---|---|
| 同机 attach | ✅ | 默认只绑定 `127.0.0.1` |
| 局域网 attach | ✅ | 需显式 `serve --lan`（绑定 `0.0.0.0`） |
| 跨公网 / 中继 | ❌ | 属 R2；不引入中继也能保持对等模型 |
| 会话复制 | ❌ | 附加是「遥控」，不是复制 |
| 换端继续（R1） | ❌ | 见 `handoff.md` |
| 设备发现（mDNS / 二维码扫描） | ❌ | 连接链接即发现方式：手动粘贴或后续由前端渲染二维码 |
| 推送通知 | ❌ | 未实现 |
| 多写者 | ❌ | 单写者（节点进程持有数据目录锁） |

节点可以是桌面进程或无头服务端：**服务器只是常开、无 UI 的普通节点**，没有中心权威。

---

## 2. 组成

```
   ┌────────────────────┐        TLS + WebSocket        ┌──────────────────────┐
   │ 外壳 / attach 客户端 │ ◀──── command / event ────▶ │  节点 (serve)         │
   │  phi-headless attach│                             │  phi-node + AttachServer│
   └────────────────────┘                             └──────────────────────┘
                                                         数据目录唯一写者
```

- `phi-attach` 不依赖 Tauri；服务端与客户端都只围着同一个 `phi_node::Node`。
- `serve` 组合一个可写节点（与桌面、`run` 完全相同的 `compose`），再把 `AttachHub` 注册为事件与模型增量的 sink。
- `attach` 是参考客户端：配对、查询、发消息、审批、取消、订阅事件。桌面/移动前端后续只需实现同一线协议。

---

## 3. 身份、配对与设备管理

### 3.1 身份

- 节点与设备各有一对 **Ed25519 密钥**。公钥即身份，私钥落在各自数据目录（Unix 权限 0600）。
- 每次连接，节点先发 32 字节随机 `nonce`；设备签名
  `phi-attach/hello/<protocolVersion>\n<nonce>\n<设备公钥>`。
- 节点回 `welcome`，用节点私钥签名
  `phi-attach/welcome/<protocolVersion>\n<nonce>\n<设备公钥>`；设备用配对时固定的节点公钥验签。
- 签名带用途前缀和协议版本，不能跨用途或跨版本重放。

### 3.2 连接链接（一次性）

`serve` 启动时打印一条连接链接，运行中可用 `attach invite` 再生成：

```
phi1.<base64url(JSON)>
{ "version": 1,
  "pairingId": "pair_…",
  "secret": "<32 字节随机数 base64url>",
  "urls": ["wss://127.0.0.1:7777/v1/attach", "wss://192.168.1.8:7777/v1/attach"],
  "serverPublicKey": "…", "tlsFingerprint": "<证书 SHA-256 hex>",
  "nodeId": "node_…", "fingerprint": "AB12-CD34" }
```

- **一次性、限时**：默认 10 分钟，最多 24 小时；服务端只存 `SHA-256(secret)`，兑换即作废。
- **携带全部验证材料**：候选地址、节点公钥、TLS 证书指纹、短指纹。设备首次连接就用它们做 TLS 证书固定与节点验签，不依赖 CA 或首次信任（TOFU）。
- **链接本身是 bearer 凭据**，在兑换前等同于密码：只通过可信渠道传递。兑换后设备持有的是自己的私钥，链接不再有用。
- `attach invite` 在服务端机器上运行：它生成 secret、只把哈希写进 `control/attach/invites/`，由运行中的 `serve` 创建配对会话并回执。明文 secret 不经过服务端进程。

### 3.3 设备登记与吊销

| 字段 | 说明 |
|---|---|
| `id` | `dev_…`，吊销时使用 |
| `name` | 运维标签；链接标签优先，其次设备自报名称 |
| `platform` / `appVersion` | 设备上报，仅展示 |
| `role` | `control` 或 `view` |
| `fingerprint` | 设备公钥的短指纹（4 字节 SHA-256，`ABCD-EF12`） |
| `createdAt` / `lastSeenAt` | 配对与最近连接时间 |
| `online` | 是否仍有活跃连接（列表时计算） |

- `control` 可读写；`view` 只能执行只读命令（查询、订阅）。
- **配对是节点级信任**：任何已配对设备都能读取该节点上的全部会话与设备元数据；v1 没有按会话或按项目的授权划分。`view` 限制的是读写能力，不是可见范围。
- 吊销删除设备记录并**立即关闭其所有活跃连接**；之后该私钥再连会被拒绝。
- 用同一密钥重新兑换链接可以复用设备记录，并按新链接更新名称与角色。

### 3.4 TLS

- 所有连接（包括回环）都是 TLS。节点首次启动生成自签名证书并持久化；设备按链接中的 **证书 SHA-256 指纹**固定校验，忽略主机名。
- 证书被重新生成（删除 TLS 目录）等于身份更换：旧 pin 全部失效，必须重新配对。这是诚实失败，而不是静默信任新证书。
- 仅支持 TLS 1.2/1.3；密码套件由 rustls ring provider 提供。

---

## 4. 握手

```
设备                                  节点
  │  TCP + TLS（pin 证书指纹）           │
  │ ──────────────────────────────────▶ │
  │ ◀── challenge {protocolVersion,     │
  │        nodeId, nonce}               │
  │ ── hello {protocolVersion, name,    │
  │      platform, appVersion,          │
  │      publicKey,                     │
  │      pairing? {pairingId, secret},  │
  │      signature} ──────────────────▶ │
  │ ◀── welcome {protocolVersion,       │
  │        nodeId, serverPublicKey,     │
  │        deviceId, role, signature}   │
  │        （或 error 后断开）           │
```

- 协议版本不匹配、节点 id 与链接不符、签名无效、配对会话无效/过期/已用 → `error` 帧后断开；错误码稳定（`unauthorized`、`protocol_version` 等）。
- 新设备必须带 `pairing`；已登记设备只靠签名即可，`pairing` 可选（用于改角色/名称）。
- 连接只接受 `GET /v1/attach` 的 WebSocket 升级。

---

## 5. 命令

### 5.1 信封

```json
{ "type": "command", "commandId": "cmd_…", "expiresAt": "RFC3339",
  "command": { "kind": "message.send", "sessionId": "…", "text": "…" } }
```

| 语义 | 规则 |
|---|---|
| 幂等 | 同一 `commandId` 重发返回**原结果**，不重复执行；记录持久化，跨重启有效 |
| 过期 | `expiresAt` 已过 → 拒绝（`command_expired`）。迟到的审批/取消不会生效 |
| 冲突 | 同一 `commandId` 被另一设备使用 → `command_conflict` |
| 角色 | `view` 执行写命令 → `view_only`，无副作用 |
| 去重窗口 | 保留 7 天或最近 2000 条，二者先到为准 |

结果帧：

```json
{ "type": "commandResult", "commandId": "cmd_…", "ok": true,
  "outcome": { "kind": "messageSent", "runId": "run_…" } }
```

失败时 `ok=false`，带 `code` 与可本地化的 `error`。

### 5.2 v1 命令表

| 命令 | 作用 | 角色 |
|---|---|---|
| `ping` | 应用层存活检查 | view |
| `bootstrap` | 首屏快照（节点、模式、会话、provider 摘要、偏好）；不创建会话 | view |
| `session.list` / `session.get` | 会话列表 / 会话详情（消息、运行、审批） | view |
| `session.create` / `session.rename` / `session.delete` | 会话管理 | control |
| `session.subscribe` / `session.unsubscribe` | 订阅/退订会话事件流 | view |
| `message.send` | 追加用户消息并启动 run | control |
| `run.cancel` | 取消运行（传播到子运行） | control |
| `approval.resolve` | 批准/拒绝审批 | control |
| `device.list` / `device.revoke` | 设备列表 / 吊销 | view / control |
| `pairing.list` / `pairing.cancel` | 待兑换配对会话 / 取消 | view / control |

**没有**通过 attach 修改 provider、密钥、偏好或工作区的命令。远程设置面需要单独设计与授权，不在 v1。

---

## 6. 事件流

- `session.subscribe {sessionId, cursor}`：
  1. 先在 hub 中注册为「缓冲中」的订阅者，再读取当前日志高水位 `high = current_seq()`——这个顺序保证注册前读到的高水位与注册之间发布的事件不会漏：它们要么 ≤ high 已被 journal 覆盖，要么 > high 已进入缓冲；
  2. 从 journal 读 `seq > cursor` 且 `seq <= high` 的事件，按 seq 升序补发；
  3. 补发完成后，把缓冲中 `seq > high` 的事件按到达顺序下发，`seq <= high` 的重复项丢弃；
  4. 之后持续推送。
- **不漏、不重、不乱序**：持久日志先于通知（persist-first），所以 `seq <= high` 的事件一定已在 journal；缓存只包含 `seq > high` 的事件，且按到达顺序下发。
- 事件按 `record.aggregateId == sessionId` 过滤。会话主线的所有事件都以会话 id 为聚合 id。
- `record.seq` 就是续传游标；断线后带最后收到的 seq 重新订阅。
- **模型流式增量**（`stream` 帧）是瞬态的，不落日志。节点从持久事件学习 `runId → sessionId`，只把增量投递给订阅了该会话的外壳；未知 run 直接丢弃，避免跨会话泄漏。
- 无事件时不发心跳帧；应用层 `ping` 可用来探测存活。空闲超时与自动重连属于客户端策略，v1 未实现。

---

## 7. 持久化布局（节点侧）

```
<data-dir>/
├── attach/
│   ├── node-key.json        # 节点 Ed25519 私钥（0600）
│   ├── tls/cert.der, key.der# 自签名证书与 PKCS#8 私钥
│   ├── devices.json         # 已配对设备（公钥、角色、名称、lastSeenAt）
│   ├── pairings.json        # 配对会话（secret 哈希、有效期、是否已用）
│   ├── command-log.json     # commandId → 结果，7 天/2000 条
│   └── server.json          # 公开信息：节点 id、公钥、TLS 指纹、候选地址
└── control/attach/invites/  # `attach invite` 的请求与回执（由 serve 处理）
```

客户端（运行 `attach` 的设备）使用自己的 `--data-dir`：

```
<data-dir>/attach/
├── client-key.json          # 设备 Ed25519 私钥（0600）
└── servers.json             # 每个已配对节点的 pin：地址、节点公钥、TLS 指纹、设备 id、角色
```

所有文件原子替换写入；服务端进程是唯一写者（持有 `phi.lock`）。

---

## 8. 寻址与局域网

- 默认 `--listen 127.0.0.1:7777`：只有本机能连。
- `serve --lan` 把监听改为 `0.0.0.0:<port>`；链接候选地址依次为
  回环（本机可用）→ 本机局域网 IPv4（UDP 路由探测，无需发包；离线时为 `None`）。
- `--public-addr host[:port]` 可覆盖候选地址（NAT/反向代理/固定域名场景）；只接受 `wss://` 或裸主机，路径固定为 `/v1/attach`。
- 若链接只含回环地址，`serve`/`attach invite` 会明确提示「其他设备无法访问，请用 `--lan` 启动」，不假装可达。
- 设备按候选顺序依次尝试；第一个 TLS + 握手都成功的地址胜出，并记入 pin 作为下次首选。

---

## 9. 安全边界与已知限制

- **最小暴露**：默认回环；LAN 是显式选择；没有设置/密钥类远程命令。
- **凭据不落日志**：配对只存哈希；设备列表不返回完整公钥之外的内容（公钥本身公开，用短指纹展示）；私钥不进日志、事件或提示词。
- **吊销语义**：吊销立即失效直连（关闭活跃连接并拒绝后续握手），但不追溯对方已读到的事件。
- **不假装成功**：文件损坏、证书/密钥不同步、配对过期都明确报错，不静默重建信任。
- **TLS 证书轮换需重新配对**：v1 无在线轮换。
- **单一写者**：`serve` 进程独占数据目录；同一目录不能再启动第二个写者。
- **无中继、无推送、无 mDNS/二维码扫描**：链接即发现与配对材料；前端可将链接渲染成二维码。
- **命令日志有窗口**：极久之后重发的旧 `commandId` 会被当作新命令；调用方应使用新 id 表达新意图。
- **补发成本随日志增长**：每次订阅都读一遍 journal 并过滤，内存与时间为 O(日志大小)；MVP 规模可接受，会话很大时应补充分页索引。
- **无空闲超时 / 自动重连**：连接静默不代表断开；客户端可用应用层 `ping` 探测。断线续传由客户端带游标重连完成。
- **同一客户端身份只对应一个设备**：一个 `--data-dir` 里的密钥同时只能是一台设备；两台设备必须使用各自的客户端目录。
- **无连接/握手限流**：未认证连接只会在 15 秒握手窗口内占用一个任务；v1 没有并发上限或速率限制，常开公网暴露前必须补上。
- **命令过期依赖时钟**：`expiresAt` 用双方自己的时钟比较；设备与节点时钟偏差过大时，命令可能被提前拒绝。默认 120 秒的有效期已为常见偏差留余量。

---

## 10. 无头用法

```bash
# 服务端节点（默认回环；--lan 开放局域网）
phi-headless --data-dir /srv/phi serve --lan

# 在本机为另一台设备生成一次性连接链接（读取运行中 serve 的 server.json）
phi-headless --data-dir /srv/phi attach invite --label "My phone"

# 客户端：配对、查看、发消息、订阅事件
phi-headless --data-dir ~/.phi-client attach pair --link phi1.… --name phone
phi-headless --data-dir ~/.phi-client attach bootstrap
phi-headless --data-dir ~/.phi-client attach send <session-id> --message "run the tests"
phi-headless --data-dir ~/.phi-client attach watch <session-id> --once
phi-headless --data-dir ~/.phi-client attach devices
phi-headless --data-dir ~/.phi-client attach revoke dev_…
```

`attach` 的全局 `--data-dir` 是客户端身份与 pin 的目录；`attach invite` 例外：它在服务端机器上运行，`--data-dir` 指向运行中节点的数据目录。

---

## 11. 验收测试

`phi-attach/tests/attach.rs`（真实 TLS、真实端口、同一 `Node` 组合）：

- 配对 → bootstrap → 建会话 → 订阅回放 → 实时重命名事件；
- 同一 `commandId` 重发返回原结果且只执行一次；过期命令被拒绝且无副作用；
- `view` 设备只读、可被吊销，吊销后活跃连接关闭且 pin 失效；
- 错误配对密钥、错误 TLS 指纹分别被拒；失败不消耗链接；
- 断线后按游标续传只收到新事件；
- `0.0.0.0` 监听仍优先提供回环候选；
- 篡改节点公钥或 TLS pin 的重连被拒绝。

---

## 12. 与设计文档的关系

- 本文落地的握手与信封对应 `topology-and-sync.md` §2（三种连接收敛到「命令 + 事件」）、§6（信封与幂等/过期）与 §8（TLS、鉴权、最小暴露）。
- 设计中的「节点密钥对即身份」被完整保留；额外采用连接链接承载候选地址与 pin，是配对 UX 的落地选择（参考 Varin 的多设备流程），不改变对等模型。
- 多设备列表、一次性链接、吊销与「本机 / 局域网可达性提示」属于原设计未展开的产品形态，记录在 `80-roadmap/scope-additions.md`。
- 仍待定：局域网发现方式、命令日志窗口的具体时长、多外壳并发控制、桌面/移动前端的 attach 适配层（另立前端任务）。

## 13. 参考

- `references/Varin/packages/docs/content/docs/connect-devices.mdx`（一次性二维码、每设备凭据、设备列表与吊销）
- `references/Varin/packages/web/application-host/lib/client-auth/pairing.ts`（配对会话：哈希存储、TTL、单次使用、指纹）
- `agent-research/clients/06-opencode.md`（Client/Server + 事件流）
