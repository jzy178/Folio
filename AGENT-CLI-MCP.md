# Folio Agent 接入：CLI + MCP

Folio 的 Agent 能力由两部分组成，共用同一套核心实现（`folio-core`）：



* **CLI**：`folio` 命令，终端里直接读写、搜索、查历史版本，也可被脚本 / 定时任务调用

* **MCP**：`folio mcp` 启动本地 stdio MCP 服务，供豆包、Claude 等支持 MCP 的客户端接入

当前版本：`folio 0.1.0`

## 安装位置



* CLI 可执行文件：`~/.local/bin/folio`（已在你的 zsh PATH 中）

* 配置文件：`~/Library/Application Support/com.folio.editor/config.json`

* 默认文件库：与 Folio App 当前打开的文件库保持一致（App 切换或重命名文件库时会自动同步）

## CLI 常用命令



```
folio info                                  # 文件库概况
folio tree                                  # 列出文件树
folio tree 读书                              # 列出子目录
folio templates                             # 内置模板列表
folio read 示例文档                            # 输出原始 HTML（文件名可省 .html）
folio read 示例文档 --text                     # 输出纯文本，方便 Agent 快速阅读
folio search 关键词                          # 搜索文件名与正文
folio links 示例文档 --direction backlinks     # 查反链（all / outgoing / backlinks）

folio create 新笔记 --template daily         # 按模板新建（blank/daily/meeting/reading/weekly/project）
folio create 项目A周报 --dir 项目 --template weekly --content "<p>本周重点</p>"
folio append 新笔记 --html "<h2>今日小事</h2><p>...</p>"
folio write 新笔记 < 完整文档.html            # 整篇覆盖，写前自动存历史快照

folio history 新笔记                         # 看历史版本
folio history-read 新笔记 <版本id>           # 读某历史版本的 HTML
folio restore 新笔记 <版本id>                # 恢复到历史版本（恢复前先快照当前内容）
```

通用选项：



* `--root <文件夹>`：临时指定文件库（优先于环境变量 `FOLIO_LIBRARY` 和 config.json）

* `--json`：机器可读 JSON 输出

文档参数可以写绝对路径、相对文件库路径，或唯一的文件名（可省略 `.html`）。

`write` 会整篇覆盖文档，写前自动把旧内容存一份历史快照；`append` 只往 `</body>` 前追加片段，更适合日常增量写入。

## MCP 配置

在支持 MCP 的客户端里添加一个 stdio 服务（把 `/Users/yourname` 换成你的 macOS 用户名，文件库路径换成自己的目录）：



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

如果客户端环境里没有 `HOME` 或想固定某个库，可以加参数：



```
{
  "mcpServers": {
    "folio": {
      "command": "/Users/yourname/.local/bin/folio",
      "args": ["mcp", "--root", "/Users/yourname/Documents/FolioLibrary"]
    }
  }
}
```

## 当前 MCP 工具（12 个）



| 工具                      | 作用                                           |
| ----------------------- | -------------------------------------------- |
| `folio_get_info`        | 查看当前文件库、文档数量、配置位置                            |
| `folio_list_tree`       | 列出文件库 / 子目录的 HTML 文档树                        |
| `folio_read_document`   | 读取文档：`format=html` 原始 HTML，`format=text` 纯文本 |
| `folio_search_library`  | 搜索文件名与正文                                     |
| `folio_create_document` | 新建文档（可指定模板、子目录、初始 HTML 片段）                   |
| `folio_write_document`  | 完整 HTML 覆盖已有文档，写前自动保存历史快照                    |
| `folio_append_html`     | 在 `</body>` 前追加 HTML 片段，自动保存历史快照             |
| `folio_list_templates`  | 查看内置模板列表                                     |
| `folio_get_links`       | 查双链 / 内部链接（全库、outgoing、backlinks）            |
| `folio_list_history`    | 列出历史版本                                       |
| `folio_read_history`    | 读取历史版本内容                                     |
| `folio_restore_history` | 恢复历史版本（恢复前先保存当前内容快照）                         |

## 推荐给 Agent 的工作流



1. `folio_get_info` / `folio_list_tree` 确认文件库和文档位置

2. `folio_read_document`（优先先读 `text` 了解正文，再用 `html` 看结构）

3. 新建 → `folio_create_document`；在末尾追加内容 → `folio_append_html`；大改 → `folio_write_document`

4. 修改前自动留下历史快照；改坏了可用 `folio_list_history` + `folio_restore_history` 找回

## 安全说明



* 历史版本与 App 共用同一目录：`~/Library/Application Support/com.folio.editor/history/<文档哈希>/<时间戳毫秒>.html`，每篇最多 40 份

* 覆盖写入和恢复前都会先快照旧内容，不会静默丢内容

* `folio_write_document` 拒绝空内容写入

* 文件库路径由 App 同步写入共享配置；也可用 `folio library set <文件夹>` 手动修改