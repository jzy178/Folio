use folio_core as core;
use serde_json::{json, Value};
use std::io::{self, Read};
use std::path::PathBuf;

mod mcp;

fn main() {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    let mut root_override: Option<String> = None;
    let mut rest: Vec<String> = Vec::new();
    let mut i = 0usize;
    while i < raw.len() {
        let a = raw[i].as_str();
        if a == "--root" {
            if i + 1 < raw.len() {
                root_override = Some(raw[i + 1].clone());
                i += 2;
                continue;
            } else {
                fail("--root 后面缺文件夹路径");
            }
        }
        if let Some(v) = a.strip_prefix("--root=") {
            root_override = Some(v.to_string());
            i += 1;
            continue;
        }
        rest.push(raw[i].clone());
        i += 1;
    }
    if rest.is_empty() {
        print_help();
        return;
    }
    let cmd = rest.remove(0);
    let result = match cmd.as_str() {
        "help" | "-h" | "--help" => {
            print_help();
            Ok(())
        }
        "version" | "-V" | "--version" => {
            println!("folio {} (folio-cli {})", core::VERSION, env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        "mcp" => mcp::serve(root_override),
        "library" => cmd_library(rest, root_override.as_deref()),
        "info" => cmd_info(rest, root_override.as_deref()),
        "tree" => cmd_tree(rest, root_override.as_deref()),
        "templates" => cmd_templates(rest),
        "read" => cmd_read(rest, root_override.as_deref()),
        "create" => cmd_create(rest, root_override.as_deref()),
        "write" => cmd_write(rest, root_override.as_deref()),
        "append" => cmd_append(rest, root_override.as_deref()),
        "search" => cmd_search(rest, root_override.as_deref()),
        "links" => cmd_links(rest, root_override.as_deref()),
        "history" => cmd_history(rest, root_override.as_deref()),
        "history-read" => cmd_history_read(rest, root_override.as_deref()),
        "restore" => cmd_restore(rest, root_override.as_deref()),
        other => Err(format!("未知命令：{}（folio --help 查看用法）", other)),
    };
    if let Err(e) = result {
        eprintln!("错误：{}", e);
        std::process::exit(1);
    }
}

fn fail(msg: &str) -> ! {
    eprintln!("错误：{}", msg);
    std::process::exit(1);
}

fn print_help() {
    println!(
        r#"Folio 本地命令行 / MCP

用法：
  folio <命令> [选项] [--root <文件库文件夹>] [--json]

命令：
  library show                 查看当前 CLI 默认文件库与配置
  library set <文件夹>         设置 CLI/MCP 默认文件库（与 App 共用 config.json）
  info                         文件库概况
  tree [子目录]                列出文件树
  templates                    列出内置模板
  read <文档> [--text]         读取文档（默认原始 HTML，--text 输出纯文本）
  create <文件名> [--dir 子目录] [--template 模板id] [--content 片段] [--stdin]
                               新建文档（模板：blank/daily/meeting/reading/weekly/project）
  write <文档> [--file 路径|--stdin]
                               整篇覆盖写入（默认从 stdin 读 HTML；写前自动存历史快照）
  append <文档> [--html 片段|--file 路径|--stdin]
                               在 </body> 前追加 HTML 片段（自动存快照）
  search <关键词>              搜索文件名与正文
  links [文档] [--direction all|outgoing|backlinks]
                               扫描双链/内部链接
  history <文档>               列出历史版本
  history-read <文档> <id>     读取某个历史版本（输出 HTML）
  restore <文档> <id>          恢复某个历史版本（恢复前先把当前内容存快照）
  mcp                          启动 MCP stdio 服务（供 Agent 客户端接入）

文档参数可写绝对路径、相对文件库路径、或唯一的文件名（可省略 .html）
  全局选项：--root 指定文件库（优先于 FOLIO_LIBRARY 环境变量和 config.json）
  --json 输出机器可读 JSON
"#
    );
}

fn resolve_root(root: Option<&str>) -> Result<PathBuf, String> {
    core::resolve_library(root)
}

fn take_opt(args: &mut Vec<String>, flag: &str) -> Option<String> {
    if let Some(pos) = args.iter().position(|x| x == flag) {
        if pos + 1 < args.len() {
            let v = args.remove(pos + 1);
            args.remove(pos);
            return Some(v);
        }
        args.remove(pos);
        return Some(String::new());
    }
    None
}


fn has_flag(args: &mut Vec<String>, flag: &str) -> bool {
    if let Some(pos) = args.iter().position(|x| x == flag) {
        args.remove(pos);
        true
    } else {
        false
    }
}

fn print_json(v: &Value) {
    println!("{}", serde_json::to_string_pretty(v).unwrap_or_else(|_| "{}".to_string()));
}

fn cmd_library(mut args: Vec<String>, _root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let action = args.first().cloned().unwrap_or_else(|| "show".to_string());
    match action.as_str() {
        "show" => {
            let cfg = core::config_library();
            let resolved = core::resolve_library(None);
            let v = json!({
                "config_path": core::config_path().to_string_lossy().to_string(),
                "configured": cfg.map(|p| p.to_string_lossy().to_string()),
                "library": resolved.as_ref().ok().map(|p| p.to_string_lossy().to_string()),
                "error": resolved.as_ref().err().map(|e| e.to_string()),
            });
            if json_out {
                print_json(&v);
            } else {
                println!("配置文件：{}", v["config_path"].as_str().unwrap_or(""));
                match &resolved {
                    Ok(p) => println!("默认文件库：{}", p.display()),
                    Err(e) => println!("默认文件库：未设置（{}）", e),
                }
                println!("提示：folio library set <文件夹> 可设置默认文件库");
            }
            Ok(())
        }
        "set" => {
            let dir = args.get(1).ok_or_else(|| "用法：folio library set <文件夹>".to_string())?;
            let p = PathBuf::from(dir);
            if !p.is_dir() {
                return Err(format!("不是有效文件夹：{}", dir));
            }
            let canon = std::fs::canonicalize(&p).map_err(|e| e.to_string())?;
            core::save_library_root(&canon.to_string_lossy())?;
            let v = json!({ "library": canon.to_string_lossy().to_string(), "config_path": core::config_path().to_string_lossy().to_string() });
            if json_out {
                print_json(&v);
            } else {
                println!("已设置 CLI/MCP 默认文件库：{}", canon.display());
            }
            Ok(())
        }
        other => Err(format!("未知用法：library {}（可用 show / set <文件夹>）", other)),
    }
}

fn cmd_info(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let root = resolve_root(root)?;
    let info = core::library_info(&root);
    if json_out {
        print_json(&serde_json::to_value(&info).map_err(|e| e.to_string())?);
    } else {
        println!("文件库：{}", info.library);
        println!("文档数：{}", info.documents);
        println!("配置：{}", info.config_path);
        println!("版本：folio {}", info.version);
    }
    Ok(())
}

fn print_tree(nodes: &[core::TreeNode], depth: usize) {
    for n in nodes {
        let indent = "  ".repeat(depth);
        if n.is_dir {
            println!("{}{}/", indent, n.name);
            print_tree(&n.children, depth + 1);
        } else {
            println!("{}{}", indent, n.name);
        }
    }
}

fn cmd_tree(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let root = resolve_root(root)?;
    let sub = args.first().cloned();
    let nodes = core::list_tree(&root, sub.as_deref())?;
    if json_out {
        print_json(&serde_json::to_value(&nodes).map_err(|e| e.to_string())?);
    } else {
        print_tree(&nodes, 0);
    }
    Ok(())
}

fn cmd_templates(mut args: Vec<String>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let tpls = core::list_templates();
    if json_out {
        print_json(&serde_json::to_value(&tpls).map_err(|e| e.to_string())?);
    } else {
        for t in tpls {
            println!("{:<8} {} — {}", t.id, t.name, t.desc);
        }
    }
    Ok(())
}

fn cmd_read(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let text = has_flag(&mut args, "--text");
    let fmt = take_opt(&mut args, "--format");
    let doc = args.first().cloned().ok_or_else(|| "用法：folio read <文档> [--text] [--json]".to_string())?;
    let root = resolve_root(root)?;
    let format = if text { Some("text") } else { fmt.as_deref() };
    let d = core::read_document(&root, &doc, format)?;
    if json_out {
        print_json(&json!({
            "path": d.path, "title": d.title, "size": d.size,
            "format": d.format, "content": d.content
        }));
    } else {
        print!("{}", d.content);
        if !d.content.ends_with('\n') {
            println!();
        }
    }
    Ok(())
}

fn read_stdin() -> Result<String, String> {
    let mut s = String::new();
    io::stdin().read_to_string(&mut s).map_err(|e| format!("读取标准输入失败：{e}"))?;
    Ok(s)
}

fn cmd_create(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let dir = take_opt(&mut args, "--dir");
    let template = take_opt(&mut args, "--template");
    let mut content = take_opt(&mut args, "--content");
    let file = take_opt(&mut args, "--file");
    if has_flag(&mut args, "--stdin") {
        content = Some(read_stdin()?);
    } else if let Some(f) = file {
        content = Some(std::fs::read_to_string(&f).map_err(|e| format!("读取文件失败：{e}"))?);
    }
    let name = args.first().cloned().ok_or_else(|| "用法：folio create <文件名> [--dir 子目录] [--template 模板]".to_string())?;
    let root = resolve_root(root)?;
    let res = core::create_document(&root, &name, dir.as_deref(), template.as_deref(), content.as_deref())?;
    if json_out {
        print_json(&json!({"path": res.path, "title": res.title, "template": res.template, "bytes": res.bytes}));
    } else {
        println!("已创建：{}", res.path);
    }
    Ok(())
}

fn cmd_write(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let file = take_opt(&mut args, "--file");
    let html_opt = take_opt(&mut args, "--html");
    let stdin_flag = has_flag(&mut args, "--stdin");
    let doc = args.first().cloned().ok_or_else(|| "用法：folio write <文档> [--file 路径|--html 内容|--stdin]".to_string())?;
    let html = if let Some(h) = html_opt {
        h
    } else if let Some(f) = file {
        if f == "-" {
            read_stdin()?
        } else {
            std::fs::read_to_string(&f).map_err(|e| format!("读取文件失败：{e}"))?
        }
    } else {
        let _ = stdin_flag;
        read_stdin()?
    };
    if html.trim().is_empty() {
        return Err("写入内容为空（用 --file / --stdin 提供完整 HTML）".to_string());
    }
    let root = resolve_root(root)?;
    let res = core::write_document(&root, &doc, &html)?;
    if json_out {
        print_json(&json!({"path": res.path, "bytes": res.bytes, "snapshot_saved": res.snapshot_saved}));
    } else {
        println!("已写入：{}（{} 字节，{}）", res.path, res.bytes, if res.snapshot_saved { "已存历史快照" } else { "无旧内容变化" });
    }
    Ok(())
}

fn cmd_append(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let file = take_opt(&mut args, "--file");
    let mut fragment = take_opt(&mut args, "--html");
    let _ = has_flag(&mut args, "--stdin");
    let doc = args.first().cloned().ok_or_else(|| "用法：folio append <文档> [--html 片段|--file 路径|--stdin]".to_string())?;
    if fragment.is_none() {
        if let Some(f) = file {
            fragment = Some(if f == "-" {
                read_stdin()?
            } else {
                std::fs::read_to_string(&f).map_err(|e| format!("读取文件失败：{e}"))?
            });
        } else {
            fragment = Some(read_stdin()?);
        }
    }
    let fragment = fragment.unwrap_or_default();
    if fragment.trim().is_empty() {
        return Err("追加内容为空".to_string());
    }
    let root = resolve_root(root)?;
    let res = core::append_html(&root, &doc, &fragment)?;
    if json_out {
        print_json(&json!({"path": res.path, "bytes": res.bytes, "snapshot_saved": res.snapshot_saved}));
    } else {
        println!("已追加：{}（{} 字节，{}）", res.path, res.bytes, if res.snapshot_saved { "已存历史快照" } else { "无旧内容变化" });
    }
    Ok(())
}

fn cmd_search(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let query = args.join(" ");
    if query.trim().is_empty() {
        return Err("用法：folio search <关键词>".to_string());
    }
    let root = resolve_root(root)?;
    let hits = core::search_library(&root, &query)?;
    if json_out {
        print_json(&serde_json::to_value(&hits).map_err(|e| e.to_string())?);
    } else if hits.is_empty() {
        println!("没有找到匹配内容");
    } else {
        for h in hits {
            println!("{} [{}] {}", h.path, h.kind, h.snippet);
        }
    }
    Ok(())
}

fn cmd_links(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let dir = take_opt(&mut args, "--direction");
    let doc = args.first().cloned();
    let root = resolve_root(root)?;
    let links = core::document_links(&root, doc.as_deref(), dir.as_deref())?;
    if json_out {
        print_json(&serde_json::to_value(&links).map_err(|e| e.to_string())?);
    } else if links.is_empty() {
        println!("没有匹配的链接");
    } else {
        for l in links {
            println!("{} -> {}  [{}] {}", l.from, l.to, l.label, l.snippet);
        }
    }
    Ok(())
}

fn cmd_history(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    let doc = args.first().cloned().ok_or_else(|| "用法：folio history <文档> [--json]".to_string())?;
    let root = resolve_root(root)?;
    let path = core::resolve_existing_document(&root, &doc)?;
    let snaps = core::list_snapshots(&path)?;
    if json_out {
        print_json(&json!({
            "path": path.to_string_lossy(), "versions": snaps.iter().map(|s| json!({"id": s.id, "saved_at": s.saved_at, "size": s.size})).collect::<Vec<_>>()
        }));
    } else if snaps.is_empty() {
        println!("{} 还没有历史版本", path.display());
    } else {
        println!("{} 共 {} 个历史版本：", path.display(), snaps.len());
        for s in snaps {
            println!("  {}  {}  {} 字节", s.id, s.saved_at, s.size);
        }
    }
    Ok(())
}

fn cmd_history_read(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    if args.len() < 2 {
        return Err("用法：folio history-read <文档> <id> [--json]".to_string());
    }
    let root = resolve_root(root)?;
    let path = core::resolve_existing_document(&root, &args[0])?;
    let content = core::read_snapshot(&path, &args[1])?;
    if json_out {
        print_json(&json!({"path": path.to_string_lossy(), "id": args[1], "content": content}));
    } else {
        print!("{}", content);
        if !content.ends_with('\n') {
            println!();
        }
    }
    Ok(())
}

fn cmd_restore(mut args: Vec<String>, root: Option<&str>) -> Result<(), String> {
    let json_out = has_flag(&mut args, "--json");
    if args.len() < 2 {
        return Err("用法：folio restore <文档> <id> [--json]".to_string());
    }
    let root = resolve_root(root)?;
    let res = core::restore_snapshot(&root, &args[0], &args[1])?;
    if json_out {
        print_json(&json!({"path": res.path, "restored_id": res.restored_id, "snapshot_saved": res.snapshot_saved, "bytes": res.bytes}));
    } else {
        println!("已恢复：{} ← 版本 {}（{}）", res.path, res.restored_id, if res.snapshot_saved { "当前内容已存快照" } else { "无旧内容变化" });
    }
    Ok(())
}