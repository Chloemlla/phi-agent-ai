# 0017. 隔离的模型网关：main / image / decision

- 状态：已接受
- 日期：2026-11-29
- 决策者：Sukirya
- 取代：ADR-0016 中「生图自带 `baseUrl` 与凭据、与聊天 provider 完全分离」的配置部分，以及 ADR-0015 中「决策模型把端点和凭据存在 `decision.json`」的配置部分；其余决定仍有效。

## 背景

ADR-0016 让生图自带 `baseUrl` 与凭据，与聊天 provider 分离。实际使用中，端点与密钥被重复配置；曾一度改为复用 `providers.json` 中已配置的供应商（端点、凭据、自定义头），只选择模型。但把聊天、生图、决策三种用途混在同一份供应商档案里会互相牵连：某个供应商被删除或改端点会同时影响聊天与生图；生图/决策的模型和凭据散落在聊天供应商列表中；一个聊天 provider id 可能被误用到生图或决策面，语义不清。

用户要求每个面各自选择供应商：生图用一个生图专用的供应商存储，决策用一个决策专用的供应商存储，各自维护自己的当前供应商，互不共享。

## 决定

- 模型访问拆成**三个隔离的网关**，每个网关有自己的供应商文件与当前供应商：
  - **main**（`providers.json`）：聊天模型与文本辅助角色（会话标题、记忆整理、摘要）。
  - **image**（`image-providers.json`）：生图。
  - **decision**（`decision-providers.json`）：类型化决策模型（Jev 兼容）。
- **供应商不跨网关共享**。一个网关的 provider id 不能在另一个网关解析；删除某网关的供应商只影响该网关。
- `image.json` 只保存生图网关绑定与生图参数：`providerId`（`null` = 生图网关的当前供应商）、`model`、尺寸 / 质量 / 格式、每 Turn 上限、单文件上限、外发授权；不再保存 `baseUrl` 与 `apiKey`。端点、凭据与自定义头来自生图网关的供应商档案。
- 生图线协议按供应商 base URL 判定：Google Generative Language 主机使用原生 Gemini API `:generateContent`（自动去掉 `/v1beta/openai` 兼容基址），其余默认 OpenAI Images。图片端点由 base 派生：后接 `/images/generations`；若 base 已以该路径结尾则直接使用。
- `decision.json` 只保存决策网关绑定与决策参数：`providerId`、`model`、`timeout`、审批分流（triage）、输出压缩（compaction）与外发授权；不保存端点、密钥或认证模式。决策 URL 由供应商 base 派生：后接 `/decisions`，若 base 已以 `/decisions` 结尾则直接使用。认证模式（bearer / x-api-key / none）与凭据都来自决策网关的供应商档案。
- 设置页有四个模型面：**Model providers**（主网关）、**Image gateway**、**Image generation**、**Decision gateway**、**Decision model**，外加绑定主网关的 **Auxiliary models**。主网关不再有「按模型设为主模型」的操作；输入框的模型选择器按供应商分组列出主网关所有供应商的模型（小组标题 + 分隔线），选模型即选中其供应商（`send_message` 携带 `providerId`）。生图与决策面列出所选网关供应商的模型，用星标图标按钮设置该面使用的模型。
- headless：`providers [--gateway main|image|decision] list|show|add|update|remove|use|test|models`（默认 main）；`image configure [--provider-id ID] --model MODEL ...` 使用生图网关；`decision configure [--provider-id ID] --model MODEL ...` 使用决策网关（不再有 `--endpoint` / `--api-key`）；`roles set` 仍使用主网关。
- 端口、资产库、格式安全与外发授权策略沿用 ADR-0016 的其余决定。

## 隔离理由

- **凭据与面作用域化**：聊天、生图、决策的凭据和模型清单各自独立，改一个网关不会波及其他网关。
- **id 不跨网关解析**：一个网关的 provider id 在另一个网关必须解析失败，避免把聊天供应商误用于生图或决策。
- **可独立移除**：删除某个网关的全部供应商只让对应能力禁用，聊天不受影响。
- **测试断言隔离**：headless 集成测试（如 `gateways_keep_separate_provider_files`）显式验证三个网关各自维护供应商文件与当前供应商，且 id 不互相泄漏。

## 取舍

- **隔离而不是共用一个供应商库**：同一厂商同时用于聊天和生图时，需要在两个网关各配置一次；换来的是清晰的边界、独立的密钥/端点与互不牵连的删除语义。
- **端点由 base 派生而不是单独配置**：不再需要 `baseUrl` / `endpoint` 输入；代价是经自定义代理访问 Google 原生 API 时无法自动识别，会按 OpenAI Images 形状请求；决策网关若使用非标准路径，需把供应商 base 设到 `/decisions` 资源本身。
- **面级模型用星标选择而不是 Agent 路由**：仍然可预测、成本可控；Agent 不能按场景切换模型。

## 后果

- `ImageStatus` 暴露 `providerId` / `providerName` 与派生端点；`DecisionStatus` 暴露 `providerId` / `providerName` 与派生端点；都不再接受或返回配置的 `baseUrl` / `endpoint` 输入，凭据只经供应商档案的脱敏提示暴露。
- headless 命令按上面的网关语义调整；`image` / `decision` 的 `configure` 不再接收端点与密钥。
- 旧 `image.json` 的 `provider` / `baseUrl` / `apiKey` 字段被忽略；旧 `decision.json` 的 `endpoint` / `apiKey` 字段被忽略；升级后需在设置页为各面重新选择供应商。
- 何时重新审视：需要按供应商单独指定某个面的线协议、出现多供应商路由，或需要跨面复用同一凭据时。
