use folio_core as core;
use serde_json::{json, Value};
use std::io::{self, BufRead, BufWriter, Write};

pub fn serve(root_arg: Option<String>) -> Result<(), String> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = BufWriter::new(stdout.lock());
    for line in stdin.lock().lines() {
        let line = line.map_err(|e| format!("读取 stdin 失败：{e}"))?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let msg: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let resp = json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": {"code": -32700, "message": format!("Parse error: {e}")}
                });
                let _ = writeln!(out, "{}", resp);
                let _ = out.flush();
                continue;
            }
        };
        let responses: Vec<Value> = if let Some(arr) = msg.as_array() {
            arr.iter().filter_map(|m| handle_message(root_arg.as_deref(), m)).collect()
        } else {
            handle_message(root_arg.as_deref(), &msg).into_iter().collect()
        };
        for resp in responses {
            let _ = writeln!(out, "{}", serde_json::to_string(&resp).unwrap_or_else(|_| "{}".to_string()));
            let _ = out.flush();
        }
    }
    Ok(())
}

fn ok(id: Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

fn err(id: Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}})
}

fn handle_message(root_arg: Option<&str>, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(|v| v.as_str()).unwrap_or("");
    if method.is_empty() {
        return None;
    }
    match method {
        "initialize" => {
            let id = id?;
            let requested = msg
                .pointer("/params/protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let supported = ["2025-06-18", "2025-03-26", "2024-11-05"];
            let pv = if supported.contains(&requested) { requested } else { "2025-06-18" };
            Some(ok(
                id,
                json!({
                    "protocolVersion": pv,
                    "capabilities": {"tools": {"listChanged": false}},
                    "serverInfo": {"name": "folio", "version": core::VERSION},
                    "instructions": "Folio 是本地 HTML 文档库（所见即所得个人知识库）。先用 folio_get_info 查看当前文件库；文档参数可传绝对路径、相对文件库路径或唯一文件名（可省 .html）。修改文档前先 folio_read_document 读取当前 HTML，再 folio_write_document 覆盖或 folio_append_html 追加片段；写入前会自动保存历史快照，可用 folio_list_history / folio_restore_history 查看和恢复。"
                }),
            ))
        }
        "notifications/initialized" | "notifications/cancelled" | "notifications/roots/list_changed" => None,
        "ping" => Some(ok(id?, json!({}))),
        "tools/list" => Some(ok(id?, tools_list())),
        "tools/call" => {
            let id = id?;
            let name = msg.pointer("/params/name").and_then(|v| v.as_str()).unwrap_or("");
            if name.is_empty() {
                return Some(ok(id, tool_error("缺少工具名称")));
            }
            let args = msg.pointer("/params/arguments").cloned().unwrap_or_else(|| json!({}));
            match call_tool(root_arg, name, &args) {
                Ok(data) => Some(ok(id, tool_ok(&data))),
                Err(e) => Some(ok(id, tool_error(&e))),
            }
        }
        other => {
            if let Some(id) = id {
                Some(err(id, -32601, &format!("Method not found: {other}")))
            } else {
                None
            }
        }
    }
}

fn tool_ok(data: &Value) -> Value {
    let text = serde_json::to_string_pretty(data).unwrap_or_else(|_| "{}".to_string());
    json!({"content": [{"type": "text", "text": text}], "isError": false})
}

fn tool_error(msg: &str) -> Value {
    json!({"content": [{"type": "text", "text": format!("错误：{msg}")}], "isError": true})
}

fn tools_list() -> Value {
    let obj = |props: Value, required: Value| json!({"type": "object", "properties": props, "required": required});
    let s = |desc: &str| json!({"type": "string", "description": desc});
    json!({
        "tools": [
            {
                "name": "folio_get_info",
                "description": "查看当前 Folio 文件库路径、文档数量和配置位置。首次接入或不确定文件库时先调用。",
                "inputSchema": obj(json!({}), json!([]))
            },
            {
                "name": "folio_list_tree",
                "description": "列出 Folio 文件库里的文件夹与 HTML 文档树（含绝对路径）。",
                "inputSchema": obj(json!({
                    "path": s("可选：文件库内的子目录，相对文件库或绝对路径；省略则列整个文件库")
                }), json!([]))
            },
            {
                "name": "folio_read_document",
                "description": "读取一篇 HTML 文档。format=html（默认）返回原始 HTML；format=text 返回抽取后的纯文本，适合快速阅读。path 可传绝对路径、相对文件库路径或唯一文件名（可省略 .html）。",
                "inputSchema": obj(json!({
                    "path": s("文档路径或唯一文件名"),
                    "format": {"type": "string", "enum": ["html", "text"], "description": "html 原始 HTML（默认）或 text 纯文本"}
                }), json!(["path"]))
            },
            {
                "name": "folio_search_library",
                "description": "在 Folio 文件库中搜索文件名和正文，返回路径与命中片段（最多 200 条）。",
                "inputSchema": obj(json!({"query": s("搜索关键词")}), json!(["query"]))
            },
            {
                "name": "folio_create_document",
                "description": "新建一篇 HTML 文档。可选内置模板（blank/daily/meeting/reading/weekly/project）与一段初始 HTML 片段。写入文件库里的子目录用 dir 参数（相对文件库）。",
                "inputSchema": obj(json!({
                    "name": s("文件名，例如：读书笔记-某本书（会自动补 .html）"),
                    "dir": s("可选：文件库内的子目录，例如：读书"),
                    "template": {"type": "string", "enum": ["blank", "daily", "meeting", "reading", "weekly", "project"], "description": "内置模板 id，默认 blank"},
                    "content": s("可选：初始 HTML 片段，会插入模板正文")
                }), json!(["name"]))
            },
            {
                "name": "folio_write_document",
                "description": "用完整 HTML 整篇覆盖已有文档；覆盖前会自动把磁盘上的旧内容保存一份历史快照。请先 folio_read_document 再修改，避免丢失原有样式/脚本。",
                "inputSchema": obj(json!({
                    "path": s("要覆盖的文档路径或唯一文件名"),
                    "html": s("完整的新 HTML 文档内容")
                }), json!(["path", "html"]))
            },
            {
                "name": "folio_append_html",
                "description": "在已有文档的 </body> 前追加一段 HTML 片段（如新章节、段落、表格），写前自动保存历史快照。适合在长文档末尾追加内容。",
                "inputSchema": obj(json!({
                    "path": s("文档路径或唯一文件名"),
                    "html": s("要追加的 HTML 片段")
                }), json!(["path", "html"]))
            },
            {
                "name": "folio_list_templates",
                "description": "列出 Folio 内置模板的 id、名称与说明。",
                "inputSchema": obj(json!({}), json!([]))
            },
            {
                "name": "folio_get_links",
                "description": "扫描文件库内的双链（[[名称]]）与内部链接。传 path 可查某篇文档的 outgoing（往外链）/backlinks（反链）/all；不传 path 返回全库链接。",
                "inputSchema": obj(json!({
                    "path": s("可选：文档路径或唯一文件名"),
                    "direction": {"type": "string", "enum": ["all", "outgoing", "backlinks"], "description": "默认 all"}
                }), json!([]))
            },
            {
                "name": "folio_list_history",
                "description": "列出某篇文档的历史版本（快照 id、时间戳、大小），最新在前。",
                "inputSchema": obj(json!({"path": s("文档路径或唯一文件名")}), json!(["path"]))
            },
            {
                "name": "folio_read_history",
                "description": "读取某篇文档的某个历史版本内容（完整 HTML）。",
                "inputSchema": obj(json!({
                    "path": s("文档路径或唯一文件名"),
                    "id": s("历史版本 id（folio_list_history 返回的纯数字 id）")
                }), json!(["path", "id"]))
            },
            {
                "name": "folio_restore_history",
                "description": "把文档恢复到指定历史版本；恢复前会先把当前磁盘内容存一份新快照，避免丢失当前内容。",
                "inputSchema": obj(json!({
                    "path": s("文档路径或唯一文件名"),
                    "id": s("要恢复到的历史版本 id")
                }), json!(["path", "id"]))
            }
        ]
    })
}

fn arg_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("缺少参数：{}", key))
}

fn arg_opt_str(args: &Value, key: &str) -> Option<String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.trim().is_empty())
}

fn root_of(root_arg: Option<&str>) -> Result<std::path::PathBuf, String> {
    core::resolve_library(root_arg)
}

fn call_tool(root_arg: Option<&str>, name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "folio_get_info" => match root_of(root_arg) {
            Ok(root) => serde_json::to_value(core::library_info(&root)).map_err(|e| e.to_string()),
            Err(e) => Ok(json!({
                "configured": false,
                "config_path": core::config_path().to_string_lossy(),
                "error": e,
                "hint": "在终端运行 folio library set <文件库文件夹>，或在启动 MCP 时传 --root <文件库文件夹>"
            })),
        },
        "folio_list_tree" => {
            let root = root_of(root_arg)?;
            let sub = arg_opt_str(args, "path");
            let nodes = core::list_tree(&root, sub.as_deref())?;
            Ok(json!({"library": root.to_string_lossy(), "tree": nodes}))
        }
        "folio_read_document" => {
            let root = root_of(root_arg)?;
            let path = arg_str(args, "path")?;
            let format = arg_opt_str(args, "format");
            let d = core::read_document(&root, &path, format.as_deref())?;
            Ok(json!({
                "path": d.path, "title": d.title, "size": d.size,
                "format": d.format, "content": d.content
            }))
        }
        "folio_search_library" => {
            let root = root_of(root_arg)?;
            let query = arg_str(args, "query")?;
            let hits = core::search_library(&root, &query)?;
            Ok(json!({"query": query, "hits": hits}))
        }
        "folio_create_document" => {
            let root = root_of(root_arg)?;
            let name = arg_str(args, "name")?;
            let dir = arg_opt_str(args, "dir");
            let template = arg_opt_str(args, "template");
            let content = arg_opt_str(args, "content");
            let res = core::create_document(&root, &name, dir.as_deref(), template.as_deref(), content.as_deref())?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "folio_write_document" => {
            let root = root_of(root_arg)?;
            let path = arg_str(args, "path")?;
            let html = arg_str(args, "html")?;
            let res = core::write_document(&root, &path, &html)?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "folio_append_html" => {
            let root = root_of(root_arg)?;
            let path = arg_str(args, "path")?;
            let html = arg_str(args, "html")?;
            let res = core::append_html(&root, &path, &html)?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "folio_list_templates" => Ok(json!({"templates": core::list_templates()})),
        "folio_get_links" => {
            let root = root_of(root_arg)?;
            let path = arg_opt_str(args, "path");
            let dir = arg_opt_str(args, "direction");
            let links = core::document_links(&root, path.as_deref(), dir.as_deref())?;
            Ok(json!({"links": links}))
        }
        "folio_list_history" => {
            let root = root_of(root_arg)?;
            let path = arg_str(args, "path")?;
            let doc = core::resolve_existing_document(&root, &path)?;
            let versions = core::list_snapshots(&doc)?;
            Ok(json!({"path": doc.to_string_lossy(), "versions": versions}))
        }
        "folio_read_history" => {
            let root = root_of(root_arg)?;
            let path = arg_str(args, "path")?;
            let id = arg_str(args, "id")?;
            let doc = core::resolve_existing_document(&root, &path)?;
            let content = core::read_snapshot(&doc, &id)?;
            Ok(json!({"path": doc.to_string_lossy(), "id": id, "content": content}))
        }
        "folio_restore_history" => {
            let root = root_of(root_arg)?;
            let path = arg_str(args, "path")?;
            let id = arg_str(args, "id")?;
            let res = core::restore_snapshot(&root, &path, &id)?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        other => Err(format!("未知工具：{}", other)),
    }
}