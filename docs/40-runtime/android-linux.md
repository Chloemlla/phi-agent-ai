# Android Linux 运行时

日期：2026-12-06。运行时只服务模型的工具调用，没有用户终端界面。

Android 的 `Bash`、`BashOutput` 和 `KillShell` 复用现有工具与审批链路。
命令在应用自己的 Alpine 环境执行，无需安装 Termux、外部应用或获取 root。

## 实现

- APK 内置 `libproot.so` 与 `libproot-loader.so`。Gradle 从固定源码编译，
  开启 JNI 提取，让安装器将它们放进可执行的 `nativeLibraryDir`。
- 首次执行命令时，按进程 ABI 下载 Alpine 3.22.8 minirootfs，核对代码中固定的
  SHA-256，解压至临时目录，配置 apk 官方仓库、DNS 和版本标记，再替换 rootfs。
  首次部署需要网络；已部署后的普通命令不再依赖下载。
- rootfs 位于 `filesDir/linux/rootfs`。PRoot 使用安装目录中的独立 loader，
  不直接 exec 数据目录里的 ELF。环境变量以白名单重建。
- 起始 shell 是基底已有的 BusyBox `/bin/sh`。模型通过
  `apk add --no-cache bash git python3 nodejs npm build-base` 按需安装工具。
- 每次调用启动独立的非交互 shell，管道收集 stdout、stderr 和退出码。
  现有后台任务、超时、取消与进程组终止继续生效；不引入 PTY。
  目录切换、shell 变量只影响当前调用；软件包和文件跨调用保留。
- `/dev` 和 `/proc` 绑定宿主真实目录；`/dev/shm` 绑定 rootfs 临时目录。
  工作区同时绑定到 `/workspace` 和原绝对路径，shell 与 Read/Write 指向同一批文件。
  不默认挂载手机共享存储。
- 工作区位于宿主持久目录，独立于 rootfs。缺失或不匹配的版本标记会在下次调用
  触发重新部署；校验失败不会替换已有环境，重建不删除工作区。

PRoot 提供 Linux 路径和系统调用兼容，不构成额外权限隔离；现有命令审批继续适用。

## 构建

`src-tauri/android-runtime/` 是原生构建的单一来源。`build.py` 下载并校验固定的
PRoot 5.1.107.104 Android 兼容分支与 talloc 2.4.3，通过 stock NDK 27.2.12479018
编译，不使用 Termux bootstrap、前缀或软件仓库。talloc 静态链接，loader 独立打包。
支持 arm64-v8a、armeabi-v7a、x86_64、x86。

需要 Python 3.12+、CMake、Ninja 和 Android NDK。正常 Android 构建的
`prepareLinuxRuntime` 任务生成 JNI 产物与许可资源，随后打入 APK/AAB。
下载和编译产物位于被忽略的 `.cache/`；CI 缓存该目录。单独构建：

```sh
python3 src-tauri/android-runtime/build.py --ndk /path/to/android-ndk-r27c --output /tmp/phi-linux/jniLibs --assets /tmp/phi-linux/assets
```

基底版本、各 ABI 校验和在 `phi-plugins/src/android_runtime.rs` 中固定，仓库锁定 v3.22。
升级必须同时更新并验证这些值。默认 DNS 为 1.1.1.1 和 8.8.8.8；阻止公共 DNS
的网络需要调整 guest `/etc/resolv.conf`。镜像源可修改 guest `/etc/apk/repositories`。

## 验证与当前边界

窄测试覆盖镜像校验、版本标记、下载校验失败时保留已有环境、重建时保留工作区，
以及引擎和 loader 的位置。现有 headless 后台 shell 用例用于检查共享工具链路。
两项测试均已通过；四个 ABI 的 freestanding loader 已用 LLVM 交叉编译并链接。
JNI、部署和命令构造代码另经宿主类型检查；Linux 上的窄测试使用镜像实际采用的
`/bin/sh -> /bin/busybox` 绝对链接，部署检查不会要求宿主能解析 guest 链接。
完整 NDK 引擎构建、Gradle 打包和真机执行尚未验证，本机没有完整 Android SDK/NDK。

设备验收：安装 APK 后，让模型执行 `cat /etc/alpine-release`、
`apk add --no-cache git python3`、`git --version`，使用 Python 写入工作区文件，
再用 Read 读取。重启应用验证软件包与文件持久化；用后台任务和 KillShell 验证终止。
宿主检查不代表 Android W^X、OEM ptrace 限制或设备网络已经验收。
当前没有额外运行时设置页或修复按钮。
