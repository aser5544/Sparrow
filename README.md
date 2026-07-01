# Sparrow

基于 Python + Electron 的抖音直播录制与内容分析工具。支持直播录制、视频下载、ASR 字幕生成、AI 智能总结、标签分类、全文搜索等。

## 功能特色

- **直播录制** — 添加直播间，一键开始/停止录制，支持多房间同时录制
- **直播预览** — 边看边录，实时弹幕级字幕（FunASR Paraformer 中文 ASR，4s 分段转录）
- **定时录制** — 为每个直播间设置时间段，自动开始/停止录制
- **视频下载** — 粘贴抖音分享链接，自动解析并下载视频
- **ASR 字幕** — 录制完成后自动生成 SRT 字幕（FunASR Paraformer + text_optimizer）
- **AI 总结** — 将字幕内容通过 LLM（DeepSeek/OpenAI/Claude/Gemini）多方向总结分析
- **标签分类** — 自动为内容打标签，便于检索
- **全文搜索** — 在所有字幕文件中搜索关键词，支持类型筛选
- **用量分析** — 查看各方向总结的 Token 消耗，按 Provider/日统计
- **存储管理** — 按时查看各房间的硬盘占用分布，清理旧文件
- **数据导出** — 一键打包录制文件、字幕、总结为 ZIP
- **深色模式** — 支持亮色/深色主题切换，持久化到本地存储
- **播放增强** — 速度控制、A-B 循环（L 键设置）、快捷键、字幕拖拽/缩放

## 页面一览

| 页面 | 功能 |
|------|------|
| 主页 | 聚合看板：房间总数、活跃录制、今日完成、总大小 |
| 直播间列表 | 管理直播间，查看直播状态，批量录制，定时设置 |
| 视频解析 | 导入抖音视频链接，下载管理 |
| 录制文件 | 已完成的录制列表，播放、字幕生成/查看 |
| 字幕搜索 | 全文搜索所有字幕文件 |
| AI 总结 | 选择带字幕的内容，按方向生成 AI 总结 |
| 用量分析 | Token 用量统计 + 存储空间分布 |
| 设置 | 录制参数、字幕、LLM 提供商/密钥/模型配置 |
| 关于 | 版本信息 |

## 技术栈

### 前端

- **Electron 30** — 桌面应用壳，窗口管理，原生文件系统访问
- **原生 JavaScript** — 无框架 SPA，模块化 JS（12 个独立模块）
- **hls.js** — HLS 直播流播放（m3u8）
- **marked.js** — 总结内容的 Markdown 渲染
- **CSS Variables** — 亮色/深色主题切换，Flexbox 布局

### 后端

- **Python 3.12+** — 主语言
- **FastAPI** — RESTful API + WebSocket
- **uvicorn** — ASGI 服务器
- **httpx** — 抖音 API 的 HTTP 请求（带 UA 轮换）
- **Playwright** — 浏览器自动化，反爬兜底方案

### 音视频 / ASR

- **FFmpeg** — 直播流录制、格式转换、封面截图
- **FunASR Paraformer** — 中文语音识别模型（`iic/speech_paraformer-large-vad-punc_zh`）
- **librosa / soundfile** — 音频处理
- **text_optimizer** — ASR 文本后处理：同音纠错、句子分段

### LLM 支持

| 提供商 | API 兼容 |
|--------|----------|
| DeepSeek | `deepseek/chat` |
| OpenAI | `gpt-4o`, `gpt-4o-mini` 等 |
| Claude (Anthropic) | `claude-3-5-sonnet` 等 |
| Gemini (Google) | `gemini-2.0-flash` 等 |

### 数据存储

- **SQLite** — 所有结构化数据（房间、录制、设置、总结、标签、用量统计）
- **文件系统** — 录制文件 (`output/`)、字幕 `.srt`、总结 `.md`

## 架构

```
┌─────────────────────────────────────────────────┐
│  Electron (Node.js)                              │
│  ┌───────────────────────────────────────────┐  │
│  │  SPA (index.html + JS 模块)               │  │
│  │   ├─ api.js (HTTP + JSON)                │  │
│  │   └─ ws.js (WebSocket 实时事件)           │  │
│  └──────────────┬────────────────────────────┘  │
│                 │ HTTP / WS                      │
│  ┌──────────────▼────────────────────────────┐  │
│  │  FastAPI Backend (Python)                  │  │
│  │   ├─ /api/* — REST 接口                   │  │
│  │   ├─ /ws — WebSocket 广播                 │  │
│  │   ├─ Core: stream_fetcher, recorder...    │  │
│  │   └─ Storage: SQLite + 文件系统            │  │
│  └──────────────┬────────────────────────────┘  │
│                 │ FFmpeg subprocess              │
│  ┌──────────────▼────────────────────────────┐  │
│  │  FFmpeg (每个录制任务一个子进程)             │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

## 快速开始

### 前置要求

1. **Python 3.12+** — [python.org](https://python.org)
2. **Node.js 20+** — [nodejs.org](https://nodejs.org)
3. **FFmpeg** — 需在 PATH 中可用（`ffmpeg -version` 验证）
4. **Git** — 克隆仓库

### 安装

```bash
# 1. 克隆项目
git clone <repository-url> Sparrow
cd Sparrow

# 2. 安装 Python 依赖
pip install -r requirements.txt

# 3. 安装 Playwright 浏览器
playwright install chromium

# 4. 安装 Electron 依赖
cd frontend
npm install
cd ..

# 5. 下载 ASR 模型（首次启动自动下载，也可手动预下载）
# python -c "from funasr import AutoModel; AutoModel(model='iic/speech_paraformer-large-vad-punc_zh')"
```

### 启动

```bash
python launcher.py
```

> `launcher.py` 会自动清理旧进程，启动 Electron 窗口，等待后端就绪后自动关闭控制台。

也可手动分别启动：

```bash
# 终端 1：启动后端
python -m backend.main

# 终端 2：启动前端
cd frontend
npm start
```

### 首次使用

1. 启动后如浏览器未自动打开，访问 `http://127.0.0.1:8000/app/`
2. 进入 **设置** > **LLM 配置**，填入你的 API Key 和模型参数
3. 点击 **测试连接** 验证
4. 进入 **直播间列表**，点击 **新增** 输入抖音直播间链接
5. 点击录制按钮开始录制

## 配置

### `config/default.yaml`

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `save_path` | `output` | 录制文件输出目录 |
| `video_format` | `ts` | 录制格式（ts/mp4） |
| `quality` | `origin` | 录制质量（origin/中等） |
| `segment_enabled` | `false` | 是否分段录制 |
| `segment_duration` | `3600` | 每段时长（秒） |
| `auto_convert` | `true` | 录制完成后自动转 MP4 |
| `delete_source` | `true` | 转换后删除源文件 |
| `subtitle_enabled` | `true` | 自动生成字幕 |
| `default_room_id` | `''` | 默认加载的直播间 ID |
| `database_path` | `data/records.db` | 数据库路径 |
| `log_level` | `INFO` | 日志级别 |
| `host` | `127.0.0.1` | 后端监听地址 |
| `port` | `0` | 后端端口（0=随机） |

### LLM 配置（在 UI 设置页）

- **提供商** — DeepSeek / OpenAI / Claude / Gemini
- **API Key** — 填写对应平台的 API Key
- **API URL** — 自定义 API 端点（支持兼容 OpenAI 格式的代理）
- **模型** — 模型名称（如 `gpt-4o-mini`，`deepseek-chat`）
- **测试连接** — 验证配置是否正确

## 开发

### 项目结构

```
Sparrow/
├── config/default.yaml          # 配置文件
├── launcher.py                  # 启动入口
├── requirements.txt             # Python 依赖
├── backend/
│   ├── main.py                  # FastAPI 应用工厂 + 启动
│   ├── api/                     # API 路由
│   │   ├── rooms.py             # 直播间管理
│   │   ├── recordings.py        # 录制管理
│   │   ├── videos.py            # 视频下载
│   │   ├── summaries.py         # AI 总结
│   │   ├── directions.py        # 总结方向 CRUD
│   │   ├── tags.py              # 标签管理
│   │   ├── settings.py          # 设置
│   │   ├── subtitle_search.py   # 字幕搜索
│   │   ├── storage.py           # 存储管理/导出
│   │   ├── usage.py             # 用量统计
│   │   ├── dashboard.py         # 主页看板
│   │   ├── health.py            # 健康检查
│   │   └── ws.py                # WebSocket
│   ├── core/                    # 核心业务
│   │   ├── recorder.py          # FFmpeg 录制引擎
│   │   ├── subtitle.py          # FunASR 字幕引擎
│   │   ├── stream_fetcher.py    # 直播流获取
│   │   ├── video_fetcher.py     # 视频下载
│   │   ├── llm_client.py        # LLM 客户端
│   │   ├── scheduler.py         # 定时录制
│   │   ├── room_manager.py      # 房间管理
│   │   ├── browser_fetcher.py   # Playwright 反爬
│   │   ├── text_optimizer.py    # ASR 文本优化
│   │   └── converter.py         # TS→MP4 转换
│   ├── storage/
│   │   ├── database.py          # SQLite 数据库层
│   │   └── file_manager.py      # 文件系统操作
│   ├── models/                  # 数据模型
│   └── utils/
│       ├── config.py            # 配置读取
│       └── logger.py            # 日志设置
├── frontend/
│   ├── main.js                  # Electron 主进程
│   ├── preload.js               # 预加载脚本
│   ├── package.json
│   ├── assets/logo.png          # 应用图标
│   └── src/
│       ├── index.html           # SPA 入口
│       ├── css/style.css        # 全部样式（1020 行）
│       └── js/                  # 前端模块
├── models/                      # ASR 模型缓存
├── data/                        # 运行时数据库
├── output/                      # 录制/下载输出
├── logs/                        # 日志文件
└── docs/                        # 文档
```

### 开发模式

```bash
# 后端热重载
uvicorn backend.main:create_app --reload --host 127.0.0.1 --port 8000

# 前端开发（需先启动后端）
cd frontend
npm run dev
```

## 常见问题

**Q: FFmpeg 未找到？**
A: 从 [ffmpeg.org](https://ffmpeg.org/download.html) 下载并添加到系统 PATH。

**Q: 直播流一直获取失败？**
A: 抖音对高频请求有反爬机制，工具内置随机 UA 轮换 + Playwright 浏览器兜底。如仍失败，可能是直播间已下线或网络限制。

**Q: ASR 模型下载很慢？**
A: 首次启动会下载 Paraformer 模型（约 1.5GB），可使用代理或手动预下载：
```bash
export HF_ENDPOINT=https://hf-mirror.com
python -c "from funasr import AutoModel; AutoModel(model='iic/speech_paraformer-large-vad-punc_zh')"
```

**Q: Electron 窗口一片空白？**
A: 检查后端是否正常启动（终端日志应有 `Backend started`），或按 F12 打开开发者工具查看网络请求。

**Q: 如何更新模型缓存？**
A: `models/modelscope/models/iic/` 下存放 ASR 模型文件。删除后重启会自动重新下载。

## License

MIT
