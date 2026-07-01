# Sparrow 开发规范

> 基于 Andrej Karpathy 的 LLM 编码观察总结的四个原则：[multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills)

本规范偏向**谨慎优先于速度**。对简单任务（如修改变量名、修复明显的单行 bug）可酌情简化流程。

---

## 1. 先思考，再编码（Think Before Coding）

**不要猜测意图。不要隐藏困惑。暴露权衡。**

实现之前：
- 明确陈述你对问题的理解。如果不确定，提问
- 如果存在多种解读，列出它们——不要默默选择一种
- 如果有更简单的方案，直说。必要时反驳
- 如果需求模糊，停下来。说出哪里不清楚。提问

## 2. 简洁至上（Simplicity First）

**用最少的代码解决问题。不做推测性开发。**

- 不实现未需求的功能
- 不为仅使用一次的代码创建抽象层
- 不添加未要求的"灵活性"或"可配置性"
- 不处理不可能发生的错误场景
- 如果写 200 行能压缩到 50 行，重写

自问："资深工程师会觉得这过于复杂吗？"如果是，简化。

## 3. 精确修改（Surgical Changes）

**只改动必须改的地方。只清理自己造成的混乱。**

修改现有代码时：
- 不"改进"相邻的代码、注释或格式
- 不重构未出问题的地方
- 匹配现有代码风格，即使你本人会有不同写法
- 如果发现无关的死代码，提出来——不要删除

当你的修改产生了废弃代码：
- 删除因**你的修改**而不再使用的 import/变量/函数
- 不删除已有的死代码，除非被要求

检验标准：每一行改动都应直接追溯到用户的需求。

## 4. 目标驱动执行（Goal-Driven Execution）

**定义成功标准。循环直到验证通过。**

将任务转化为可验证的目标：

| 原描述 | 转化为 |
|--------|--------|
| "添加验证" | "先写无效输入的测试用例，然后让它们通过" |
| "修 bug" | "先写能复现 bug 的测试，然后让它通过" |
| "重构 X" | "确保重构前后测试全部通过" |

多步骤任务时用简洁计划：

```
1. [步骤] → 验证: [检查项]
2. [步骤] → 验证: [检查项]
3. [步骤] → 验证: [检查项]
```

---

## 项目特定规则

### 技术栈
- **语言**: Python 3.10+
- **UI 框架**: Electron
- **录制**: FFmpeg
- **字幕**: Nemotron-3.5 ASR 实时转录
- **包管理**: pip + requirements.txt

### 关键约束
- HuggingFace 被墙，用 `hf-mirror.com`
- GitHub 被墙，用 `gh-proxy.com`
- PyPI 镜像: `mirrors.aliyun.com`
- 仅支持抖音直播
- 输出保存到本地目录
- 字幕引擎：FunASR Paraformer（中文 ASR），首次启动自动下载模型
- 录制由用户手动触发，开播检测仅用于更新前端显示，不自动录制
- 预览时默认开启字幕显示，字幕模型在后端启动时预加载

#---

## 经验教训（写代码前必读）

本项目的 Bug 多源于同一类问题：**核心数据流未提前定义清晰，多处在不同地方用不同 ID 导致混乱**。

### 数据流设计：必须先画清楚这张表

本项目中存在两种 ID：
- **UUID**：数据库 `rooms.id`，前端调用 API 时用的唯一标识
- **douyin_rid**：抖音房间号（纯数字，如 `743287624657`），API 请求直播流时必须用这个

| 组件/场景 | 使用哪种 ID？ | 为什么 |
|-----------|-------------|--------|
| 数据库 `rooms.id` | UUID | 与外部无关的内部标识 |
| 数据库 `rooms.room_id` | douyin_rid | 从抖音 URL 提取的真实房间号 |
| 前端按钮 `onclick="startRecord('${r.id}')"` | UUID | 路由到 API 时用主键定位房间 |
| API `POST /api/rooms/{room_id}/record` | UUID | 路径参数是 UUID，内部查 DB 取出 douyin_rid 再传录制器 |
| Recorder 进程跟踪 | douyin_rid | 录制器的核心逻辑与抖音直接交互 |
| Recording 表 `room_id` | douyin_rid | 录制记录按抖音房间号分组 |
| 输出目录名 | 账号名 | 用户友好的目录结构 |
| WebSocket 推送 | douyin_rid | 推送到前端后通过 `roomsData.find()` 映射到 UUID |

**关键规则**：API 层负责 ID 转换。路径参数始终是 UUID，内部查 DB 取出 douyin_rid 后传给核心模块。永远不要在核心模块中直接使用 UUID。

### 路径处理

- 所有 `save_path` 等配置项使用**相对路径**（如 `"output"`）
- 在 `__init__` 或使用处用 `.resolve()` 转绝对路径
- FileManager、Recorder、Converter 统一使用 `File(base_path).resolve()`
- 数据库中的 `file_path` 保持与文件系统扫描结果一致（都用 `os.walk` / `.resolve()`）
- **所有存储路径（database、save_path、model_path、log_dir）必须在类的 `__init__` 或使用处调用 `.resolve()`**，确保不受工作目录变化影响
- **config/default.yaml 中不能出现任何绝对路径**，必须是项目根目录相对路径

### 常见陷阱（避免重犯）

1. **`body: dict` 不是 JSON body** — FastAPI 中不加 `Body()` 或 Pydantic model 会被当作 query 参数
2. **`glob("**/*")` 在 Windows 上不可靠** — 用 `os.walk` 代替
3. **`proc.terminate()` 抛 `ProcessLookupError`** — 进程已退出时 terminate 会抛异常，必须 try-except
4. **`subprocess.run()` 阻塞事件循环** — 在 async 函数中必须用 `create_subprocess_exec`
5. **`allow_origins=["*"]` + `allow_credentials=True`** — 不兼容 `file://` 协议（Electron），需额外加 `"null"`
6. **StreamChecker 的 interval 不更新** — 属性设置后要调用 `set_interval()`，仅 stop/start 无效
7. **导入遗漏** — 改代码后新增的 import（如 `asyncio`）容易忘记加，改完立即跑一次 `import` 检查
8. **FFmpeg 缺少 `-y`** — 输出文件已存在时会阻塞等待 stdin 输入，导致进程挂起
9. **`asyncio.wait_for` 保护所有子进程** — 任何 `create_subprocess_exec` 后都需要超时保护
10. **时区一致性** — 数据库存 UTC，前端/统计查询也要用 UTC，避免本地时间混用
11. **自动转码 MP4 自覆盖** — 视频格式已是 mp4 时跳过转码

1. **`body: dict` 不是 JSON body** — FastAPI 中不加 `Body()` 或 Pydantic model 会被当作 query 参数
2. **`glob("**/*")` 在 Windows 上不可靠** — 用 `os.walk` 代替
3. **`proc.terminate()` 抛 `ProcessLookupError`** — 进程已退出时 terminate 会抛异常，必须 try-except
4. **`subprocess.run()` 阻塞事件循环** — 在 async 函数中必须用 `create_subprocess_exec`
5. **`allow_origins=["*"]` + `allow_credentials=True`** — 不兼容 `file://` 协议（Electron），需额外加 `"null"`
6. **StreamChecker 的 interval 不更新** — 属性设置后要调用 `set_interval()`，仅 stop/start 无效

### 修改代码前自问

- [ ] 改的是 UUID 还是 douyin_rid？这个改动影响到哪些模块？
- [ ] API 层是否做了 ID 转换？核心模块是否混入了错误 ID？
- [ ] 路径是相对还是绝对？FileManager/Recorder/Converter 是否一致？
- [ ] 新加的配置项是否在 `save_settings` 中应用到了运行时组件？

---

## 需求确认规则（请务必遵守）
**开发之前先设计好方案，确认可行性，并且由我来确认是否执行。**
- 不猜测、不虚假、不自我欺骗
- 严谨按照实际情况和实际需求进行开发
- 不随意变更需求
- 有疑问先问清楚

### 功能模块

#### 主页
显示：总房间数、正在录制、今日完成、正在直播、本地文件

#### 直播间列表
- 右上角搜索框支持按账号名称快速搜索
- 新增直播间支持输入 URL 导入
- 每项：预览窗口、账号名称、是否开播、URL 地址（含复制按钮）、开始录制、已录列表、删除

#### 已完成录制
- 支持按主播、格式进行级联筛选
- 读取本地视频保存目录进行显示
- 显示总文件数和总大小

#### 系统设置
录制保存路径、视频格式、录制清晰度（默认原画）、检查开播间隔（默认 60±10 秒随机防识别）、启用分段录制、分段时间（默认 3600 秒）、强制 HTTPS 转录、录制完成后自动转 MP4、转码后删除源文件、启用实时字幕、字幕模型选择（下拉框）
- 底部：保存设置、恢复默认

#### 关于
简单介绍本工具

### 代码规范
- 类型注解必须完整，使用 `from __future__ import annotations`
- 日志使用标准 logging 模块
- 异步函数优先于同步阻塞调用
- 异常处理统一使用 `logger.error` + `exc_info=True`
- 类和方法加 docstring（中文或英文均可）

### 工作流
1. 修改代码前先 `git status` 和 `git diff` 确认当前状态
2. 提交前运行 lint/typecheck（如 `ruff check . && mypy .`）
3. commit 信息格式：`type: 简短描述`（如 `feat:`, `fix:`, `refactor:`, `chore:`）
4. 同步依赖变动到 requirements.txt

---

**这些规范有效的标志：** diff 中不必要改动减少、因过度复杂导致的返工减少、澄清性问题出现在实现之前而非错误之后。
