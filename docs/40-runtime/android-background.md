# Android 后台任务执行与恢复

## 本次范围

- 根页面的 Android 返回键/返回手势调用 `background_app`，由 Activity 执行 `moveTaskToBack(true)`，不再调用 `exit(0)`。页面返回和弹层关闭行为不变。
- 设置 → 通用新增「启用后台运行模式（Beta）」，仅 Android 显示，持久化为 `config.json` 的 `androidBackgroundEnabled`，缺省为 `false`，升级不自动开启。关闭且无既有受保护任务时，发送和运行事件都不访问后台 JNI 桥接。
- 仅启用后，Rust 才在调度运行前通过 JNI 申请前台服务预留；调度失败或结束后由 RAII 释放预留。服务启动被系统拒绝时发送失败，不假装后台执行已受保护；用户可关闭开关恢复普通发送。关闭不会取消任务或中途撤销已有服务保护，已有服务跟踪重叠任务直到全部结束。
- 原生事件接收器按 journal 发布顺序维护全部活动 run，覆盖主代理、多会话和子任务。等待审批仍属活动任务。最后一个运行终结且无发送预留时停止服务。
- 服务只提高现有 Rust 进程的重要性，不另起 Node；使用 `START_NOT_STICKY`，不在进程死亡后自动重跑任务。通知提供打开应用和停止当前任务的入口，停止走 Rust 的正常取消流程，不杀进程。
- Android 13+ 首次启用后台模式并发送时请求通知权限；拒绝不阻止前台服务启动，但系统可能不在通知抽屉显示通知和停止按钮，仍可在应用内取消。
- 界面重新可见、获得焦点或 pageshow 时合并触发 bootstrap/session 快照刷新；卸载时注销监听。补齐 `RunInterrupted` 的前端终态识别。
- 可重试模型请求最多尝试五次，退避为 2/4/8/16 秒；等待可取消。30 秒只是累计退避，不是请求总时限。不重试工具副作用；进程死亡仍保留人工核对规则。

## 服务类型与边界

应用 targetSdk 为 36。任意工作区工具执行和流式 AI 会话不等同于单纯数据同步，也不满足短时服务时限，因此声明 `specialUse` 和明确的 subtype。Google Play 分发需提交适用性说明并通过审核，声明不代表自动获准。

没有增加永久唤醒锁、电池优化豁免或开机自启。前台服务不能保证深度休眠、厂商后台策略、强行停止、用户从系统任务管理器停止后的继续执行。长时间锁屏不在本次绝对保证范围内。

恢复快照保证持久化状态对账，不提供已丢失的未完成流式 token 回放；未完成文本最终以持久化消息为准。当前也没有引入网络状态驱动的暂停/续传协议。

所有用户可见通知与错误文本由 Rust i18n 提供。JNI 方法和服务 callback 有 R8 keep 规则。`PhiLifecycle` 日志记录前后台和 PID，`PhiAgentWork` 记录发送预留与归零；不记录提示词、密钥或工具内容。

## JNI 接收对象修复

锁定依赖 Tao 0.37.2 在 `ndk_glue.rs` 中把 `getApplicationContext()` 的全局引用传入 `ndk_context::initialize_android_context`。旧实现误将该对象当作 `MainActivity`，因而在每次发送前抛出 `Method not found: prepareAgentWork`，已有 Activity keep 规则无法修复接收对象错误。

现通过 Application 的 ClassLoader 加载 `AgentBridge`，调用带 `@JvmStatic` 的方法；服务操作使用 Application Context，不依赖 Activity 存活。仅移到后台和通知权限请求需要 Activity，由桥接持有弱引用，Activity 创建/销毁时注册/解绑，避免重建泄漏。R8 保留桥接类及方法。TLS 和 content URI 读取仍使用正确的 Application Context，不改为 Activity。

## 真机验收（尚待执行）

先验证默认关闭时正常发送、无后台服务通知；开启后发送、重启后开关持久化、运行中关闭后通知最终消失，再验证下列场景。模拟服务启动失败时，关闭开关后应可正常发送且草稿未丢失。

请使用实际签名 release APK，覆盖 R8/JNI 路径；至少测试 Android 13 和 Android 14+，以及问题发生的原设备。

1. 流式生成期间按 Home、切应用 1/10/60 秒后返回：PID 不变、任务未被取消、快照与已生成内容一致。
2. 根聊天页面返回手势移到后台；设置页返回只回上页；后台任务通知仍在。
3. 工具执行、子任务并行、多个会话同时运行：任一任务结束不能提前停止服务，全部结束后通知消失。
4. 等待审批时切后台，返回后审批仍可处理；通知停止按钮走正常取消并正确显示未知副作用状态。
5. 快速发送失败、瞬间结束、连续新任务：无残留通知、无 `ForegroundServiceDidNotStartInTimeException`，新任务不会被旧的空闲停止操作影响。
6. 短暂断网恢复后模型请求有限重试；永久错误不重试；退避期间停止立即响应；已经执行的工具不会重放。
7. 拒绝通知权限仍可执行并从应用内取消；允许后通知可打开应用和停止任务。
8. 强行停止后重开：未完成任务进入人工核对，不自动重新执行工具。
9. 单独测长时间锁屏、厂商省电模式、Activity 重建；记录限制，不将前台服务当作绝对保活。

## 本机验证记录

- 前端测试：112 项通过，包括新增的根返回不退出、回前台补同步、事件合并和卸载注销。
- TypeScript：使用已安装的纯 JavaScript 编译器 `bun node_modules/@typescript/old/bin/tsc --noEmit` 通过。默认原生编译器被工作区执行权限限制。
- 修改文件 ESLint：0 错误，`usePhiStream` 现有事件回调上 2 个响应式警告。
- Rust 格式检查与 `git diff --check` 通过。
- Rust 重试单测未运行成功：本机 rustc 1.87，锁定依赖要求 1.88/1.89 或以上。
- Vite 构建未通过：Android 工作区不允许加载 rolldown 原生模块（Permission denied）。
- Android Kotlin 编译未启动：未安装 Java，JAVA_HOME 未配置；JNI/Kotlin/release APK 和上述真机矩阵仍需 CI/开发机验证。

代码已实现不等于真机验收完成。不要在补齐 Android 构建和真机验证前声明后台中断已彻底解决。
