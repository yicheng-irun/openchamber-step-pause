# Step Pause（OpenChamber 扩展 + OpenCode 插件）

给 OpenChamber 的会话加一个**无损暂停**按钮：点「暂停」后，本轮不会中断、不会报错，
而是在**下一次模型请求发出前**原地挂起——此前 t 次请求和工具结果都已持久化。
恢复时在聊天里的批准框点「允许」，同一轮直接从第 t+1 次请求继续，不需要再发“继续”消息。

## 安装

任选一种，OpenChamber → **Settings → Extensions**：

- **从仓库**：粘贴 `https://github.com/yicheng-irun/openchamber-step-pause`（可自动更新）
- **从本地目录**（开发时）：粘贴本仓库检出目录的绝对路径

在批准对话框里同意两项：
   - 文件访问：`~/.config/opencode/step-pause/**`（面板与插件之间的信箱目录）
   - **Add a plugin to OpenCode**（插件代码运行在 OpenCode 内）

安装后面板出现在右侧 rail 上（⏸ 图标）。插件由 OpenChamber 登记进它管理的
OpenCode 配置，几秒内热加载，无需重启。

## 使用

| 操作 | 途径 |
| --- | --- |
| 暂停（下一个请求边界） | 面板「暂停」按钮，或聊天里 `/pause` |
| 单步（每个请求边界都暂停） | 面板开「单步模式」再点暂停，或 `/pause step` |
| 撤销尚未生效的暂停 | 面板「取消」按钮，或 `/resume` |
| **恢复** | 聊天里的权限批准框：点「允许一次」原地续跑；点「拒绝」优雅结束本轮 |

面板会显示当前状态与本回合实时请求数：空闲 / 运行中（已进行 N 次请求）/
已挂起（将在下一个边界暂停）/ **已暂停（第 N 次请求后，等待批准）**。
暂停生效时 rail 图标上有角标；挂起等待批准期间面板按钮会禁用，避免误以为「取消」能恢复。

## 工作原理

- 面板写 `~/.config/opencode/step-pause/<sessionID>.json`（`{mode:"once"|"steps"|"off"}`）；
- 插件在 `context` hook（agent loop 每次模型请求前都运行）里看到 flag，
  写 `<sessionID>.state.json`（`{state:"running"|"paused", step:N}`，每步更新，面板据此显示实时请求数）
  后用 `permission.assert` 挂起本轮；
- 权限 `evaluate` hook 把自定义的 `暂停` 权限从默认的 allow 升级为 ask，并把步数写进提示文案，
  于是任何客户端（OpenChamber/TUI）都会渲染出「已在第 N 次请求后无损暂停」这样的人话；
- 新的用户消息（`prompt` hook）会重置本回合计数；斜杠命令不重置；
- 面板每秒读一次 state 文件刷新显示。

## 注意

- **长时间暂停会掉 provider 端 prompt cache**：恢复无损，但要重发全量上下文（多花 input token）。
- 挂起期间 OpenCode server 进程重启会中断进行中的这一轮（历史仍在，需重新发消息续跑）。
- flag 按 sessionID 隔离，子代理/子会话不受影响。
- 插件启动时清理 7 天前的遗留文件。

## 开发

面板改了 TypeScript 源码后重新打包（OpenChamber 不编译，直接跑构建产物）：

```bash
cd ~/openchamber-extensions/step-pause   # 你的检出目录
npx esbuild src/main.ts --bundle --format=iife --platform=browser --outfile=panel/main.js
```

插件是单文件 `plugin/index.js`（只 import node 内置模块，默认导出 `{ id, setup }`），
改完 `touch` 一下即可被热加载。
