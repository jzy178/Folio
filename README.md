# Folio

简体中文 | [English](README.en.md)



![Folio 折角便签宠图标](public/icon.png)



![平台 macOS 11+](https://img.shields.io/badge/platform-macOS%2011%2B-000000)

![License MIT](https://img.shields.io/badge/license-MIT-4CAF50)



***

## 为什么会有 Folio

我不是程序员，也不会写 Markdown。

试过用 Markdown 记东西：写的时候是一堆 `#`、`*`、`[]()`，想看效果还得预览；想放张图、贴个视频、调一下排版，要么记语法，要么换工具。可我想要的东西其实很简单 ——**打开就能看见最终的样子，改完保存就是一个可以直接双击打开的网页文件**。

HTML 对我来说更直观：它就是文档本身。图片、视频、表格、引用、代码块、好看的排版，都可以在同一个文件里；发给别人、放到硬盘里、十年后打开，都不会变形。于是我做了 Folio，一个给自己的 HTML 文档管理和编辑器：既是一个文件夹式的文档库，也是一个所见即所得的 HTML 编辑器。

它不要求你懂 HTML 语法。你可以像用 Typora 一样打字，也可以直接把排版好的 HTML 丢进来继续改。



![Folio 主界面](docs/screenshots/hero.png)



***

## Folio 是什么



* **HTML 文档库**：选一个本地文件夹当文件库，里面的 HTML 自动列成目录树；新建文件、新建文件夹、重命名、删除都会同步到硬盘

* **所见即所得编辑器**：点工具栏、选中文字、输入斜杠命令就能排版，不用直接写 HTML 语法；普通文本直接编辑，复杂 HTML 原样保留

* **文件都在自己电脑上**：没有云端、没有账号、没有上传，文件就是硬盘上的 `.html` 文件

* **自带「写作体验」**：斜杠命令、Markdown 式快捷输入、插入菜单、表格操作、待办清单、提示块、划词工具条、粘贴 Markdown 自动转 HTML

* **模板、双链、搜索、历史版本**：6 套内置模板、`[[双链]]` 与反链面板、文件名 / 正文搜索、停笔自动保存和可回滚的历史快照

* **Agent 友好**：自带 `folio` CLI 和 `folio mcp`，未来可以让 AI Agent 帮你读写、整理和检索自己的文档库



***

## 功能亮点

### 1. 不用写 HTML 语法，也能写 HTML

上面是普通文档，下面是一个可以直接双击打开的精美网页。Folio 把编辑和展示放在同一个窗口里：



* 顶部工具栏：撤销重做、加粗斜体、下划线、删除线、H1/H2/H3、列表、引用、代码块

* **插入菜单**：表格、待办清单、分割线、引用、代码块、提示块、今天日期

* **表格编辑**：右键单元格增删行列，`Tab` 在单元格间跳格，跳到末尾自动加一行

* **引用 / 代码块 / 提示块**：即使原 HTML 没写样式，也会用内联样式显示出清晰效果

### 2. 斜杠命令和 Markdown 式快捷输入

空行里输入 `/`，就能呼出命令菜单：标题、列表、待办、表格、引用、代码块、提示块、双链、图片、视频…… 支持输入关键词过滤，上下键选择、回车执行。



![斜杠命令菜单](docs/screenshots/slash-menu.png)

如果手速快，也可以像写 Markdown 一样：



| 输入                    | 效果                 |
| --------------------- | ------------------ |
| `# ` / `## ` / `### ` | 变成 H1 / H2 / H3 标题 |
| `- ` / `* `           | 无序列表               |
| `1. `                 | 有序列表               |
| `- [ ] `              | 待办清单               |
| `> `                  | 引用块                |
| 三个反引号                 | 代码块                |
| `---`                 | 分割线                |

### 3. 选中文字就有工具条

在正文里划选一段文字，会浮出快捷工具条：加粗、斜体、链接、双链，一键转为 H1/H2/H3 或正文。右键编辑区也有自己的菜单，不用去顶部找按钮。

### 4. 新建文档，从模板开始

新建文件或欢迎页「新建文档」时，可以直接从 6 套内置模板开始：



* 空白文档

* 每日笔记

* 会议纪要

* 读书笔记

* 周复盘

* 项目计划



![模板选择](docs/screenshots/templates.png)

### 5. 双链、反链与大纲

在文档里输入 `[[另一篇文档]]`，或在工具栏点「插入双链」，就能把文档连成一张网。右侧「双链」面板会列出当前文档链接到谁、又被谁引用。



![双链与反链面板](docs/screenshots/backlinks-dark.png)

左侧栏还可以一键切换「大纲」，按 H1/H2/H3 快速跳转；关闭大纲就回到目录树。

### 6. 自动保存和历史版本

开启自动保存后，停笔约 2 秒自动写盘。每一次保存（包括自动保存）之前，Folio 都会把旧内容留一份历史快照，每篇最多 40 份。

右键左侧任意文件，选 **历史版本…**，就能看到时间线：



![历史版本](docs/screenshots/history.png)

选一个版本恢复，恢复前还会自动把当前磁盘内容也存一份快照，不怕点错。

### 7. 白天、夜间、跟随系统

三种皮肤一键切换。界面可以暗下来，文档内容本身保持原样：



![夜间模式](docs/screenshots/dark-mode.png)

### 8. 图片和视频，内嵌还是外挂由你决定

设置里可以分别选择图片、视频的存放方式：



* **内嵌到 HTML**：转成 base64 写进文档，整篇只有一个 `.html` 文件，发送分享最省事

* **外挂 assets 文件夹**：复制到文档旁边的 `assets/` 目录，HTML 只写相对路径，文件轻便好整理



![设置面板](docs/screenshots/settings.png)

同一个设置面板里还可以切换皮肤、开关自动保存。

### 9. 给 AI Agent 用的 CLI 和 MCP

Folio 自带一套本地命令行和 MCP 服务，Agent 可以直接读写你的文档库，而且**写入前都会自动留下历史快照**：



```
folio info                     # 文件库概况
folio tree                     # 列出文档树
folio read 示例文档 --text      # 读纯文本；不加 --text 输出原始 HTML
folio search 关键词             # 搜索文件名和正文
folio append 示例文档 --html "<h2>新章节</h2><p>追加内容</p>"
folio history 示例文档          # 查看历史版本
folio restore 示例文档 <版本id> # 恢复历史版本
```

MCP 入口是 `folio mcp`。在支持 MCP 的客户端（如豆包、Claude 等）里加上：



```
{
  "mcpServers": {
    "folio": {
      "command": "/Users/yourname/.local/bin/folio",
      "args": ["mcp"]
    }
  }
}
```

目前提供 12 个 MCP 工具：文档树、读取、搜索、新建、整篇覆盖、末尾追加、模板列表、双链查询、历史版本列表 / 读取 / 恢复、文件库信息。更完整的说明见 [AGENT-CLI-MCP.md](AGENT-CLI-MCP.md)。



***

## 安装

### 普通用户（macOS）



1. 前往本仓库的 **Releases** 页面，下载最新的 `.dmg` 安装包

2. 打开 DMG，把 Folio 拖进「应用程序」文件夹

3. 首次打开如果 macOS 提示「无法验证开发者」，在「系统设置 → 隐私与安全性」里点「仍要打开」

> 目前只提供 macOS 版；Windows / Linux 版本在路线图中。

### 从源码运行

环境要求：macOS 11+、Node.js、Rust、Xcode Command Line Tools。



```
git clone <本仓库地址>
cd Folio

npm install
npm run tauri dev      # 开发模式
npm run tauri build    # 构建 DMG / .app
```

### 命令行与 MCP



```
cargo build --release --manifest-path folio-cli/Cargo.toml
cp folio-cli/target/release/folio-cli ~/.local/bin/folio
chmod +x ~/.local/bin/folio

folio library set /你的/HTML/文件库
folio --version
```

如果不想配置默认文件库，也可以每次加 `--root /你的/文件库`。



***

## 怎么用



1. 打开 Folio，点「打开文件夹（文件库）」，选择一个放 HTML 的文件夹

2. 左侧栏点 `+` 新建文件（可挑模板），或直接把 `.html` 拖进窗口打开

3. 在编辑区直接打字，用工具栏 / 斜杠命令 / 右键菜单排版

4. `⌘S` 保存（开启自动保存后不用管），顶部标签页可以同时开多篇

5. 想回看以前的版本：右键左侧文件 →「历史版本…」

### 快捷键



| 快捷键                | 作用             |
| ------------------ | -------------- |
| `⌘S`               | 保存当前文档         |
| `⌘P`               | 快速切换文档         |
| `⌘⇧F`              | 全局搜索（文件名 + 正文） |
| `⌘⇧O`              | 打开 / 收起大纲      |
| `⌘⇧B`              | 打开 / 收起双链面板    |
| `⌘N`               | 新建文档           |
| `⌘W`               | 关闭当前标签页        |
| `⌃Tab` / `⌃⇧Tab` | 下一个 / 上一个标签页（也可用 `⌘⇧]` / `⌘⇧[`） |
| `⌘,`               | 打开设置           |
| `⌘Z` / `⌘⇧Z`       | 撤销 / 重做        |
| `⌘B` / `⌘I` / `⌘U` | 加粗 / 斜体 / 下划线  |



***

## 数据与隐私



* 所有文档都是你硬盘上的普通 `.html` 文件，Folio 本身不联网、不上传任何内容（文档里引用的外链图片、字体或脚本除外）

* 历史版本存在本地：`~/Library/Application Support/com.folio.editor/history/<文档哈希>/<时间戳毫秒>.html`

* 设置和最近打开记录存在本地 WebView 存储里；CLI 与 App 共用的配置文件在 `~/Library/Application Support/com.folio.editor/config.json`

* 仓库源码不包含任何个人文档、路径或账号信息



***

## 技术栈与项目结构



* **桌面端**：Tauri 2 + TypeScript + Vite

* **核心能力**：`folio-core`（Rust），CLI 与 MCP 共用

* **命令行 / MCP**：`folio-cli`（Rust，无额外运行时依赖）



```
Folio/
├── src/                 # 前端（所见即所得编辑器、文件库、双链、模板等）
├── src-tauri/           # Tauri 后端（文件读写、资源导入、历史快照）
├── folio-core/          # CLI 与 MCP 共用的 Rust 核心
├── folio-cli/           # folio CLI 与 folio mcp
├── docs/screenshots/    # README 截图
└── AGENT-CLI-MCP.md     # Agent 接入说明
```



***

## 路线图



* [ ] Windows / Linux 版本

* [ ] 更顺手的表格编辑（合并单元格、列宽拖拽）

* [ ] 更多内置模板和模板市场

* [ ] 更多 Agent 工具与一键接入配置

* [ ] 插件 / 主题系统



***

## 贡献与反馈

这是一个还在早期的小项目，欢迎提 Issue 和 PR：bug、使用体验、功能想法都可以聊。

如果 Folio 对你有帮助，欢迎点一个 ⭐ Star。

## License

本项目基于 [MIT License](LICENSE) 开源，Copyright (c) 2026 jzy178。