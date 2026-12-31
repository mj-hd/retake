use crate::review_service::ReviewService;
use futures::{future::abortable, stream::FuturesUnordered, StreamExt};
use retake_core::{RuntimePaths, Target, TargetKind, Viewport};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::mpsc;
use tracing::info;

const TARGET_TYPES: &str =
    "image, text, markdown, web, html, adb, code, pdf, pencil, video, macos_window";

fn target_schema() -> Value {
    json!({
        "type": "object",
        "description": "A review target. Choose the type from the artifact format; do not substitute a different file. Use text for UTF-8 plain text, including .diff and .patch files. Code is limited to .rs, .ts, .tsx, .js, .jsx, .mjs, .mts, and .cts files.",
        "properties": {
            "type": {
                "type": "string",
                "enum": ["image", "text", "markdown", "web", "html", "adb", "code", "pdf", "pencil", "video", "macos_window"],
                "description": "Renderer to use. Use text for .txt, .diff, .patch, logs, and other UTF-8 plain text; markdown for .md/.markdown; image for PNG/JPEG/WebP; code only for supported Rust/TypeScript/JavaScript extensions."
            },
            "path": {
                "type": "string",
                "description": "Absolute local path. Required except for web. For adb, use the device serial; for macos_window, use an app name or absolute .app path."
            },
            "url": {
                "type": "string",
                "description": "HTTP(S) URL. Required for web targets."
            },
            "label": {
                "type": "string",
                "description": "Optional display label."
            },
            "viewport": {
                "type": "object",
                "description": "Optional capture viewport for web, html, or markdown (default 1280x800).",
                "properties": {
                    "width": {"type": "integer", "minimum": 1},
                    "height": {"type": "integer", "minimum": 1}
                },
                "required": ["width", "height"],
                "additionalProperties": false
            },
            "metadata": {
                "type": "object",
                "description": "Optional renderer-specific metadata, such as Pencil node data, video time range, or macOS window_title."
            }
        },
        "required": ["type"],
        "additionalProperties": false
    })
}

pub async fn run_mcp() -> anyhow::Result<()> {
    configure_stdio()?;
    let store = Arc::new(retake_store::ReviewStore::new());
    let runtime = RuntimePaths::discover();
    let worker = runtime
        .web_worker()
        .or_else(|| find_runtime_path("workers/web-capture/index.js", Path::is_file))
        .map(|p| p.to_string_lossy().to_string());
    let service = Arc::new(ReviewService::new(store.clone(), worker));

    // start http server on random port
    let ui_dir = std::env::var("RETAKE_UI_DIR")
        .map(std::path::PathBuf::from)
        .ok()
        .or_else(|| {
            runtime
                .root()
                .map(|root| root.join("ui"))
                .filter(|path| path.join("dist/index.html").is_file())
        })
        .or_else(|| find_runtime_path("ui", |p| p.join("dist/index.html").is_file()))
        .unwrap_or_else(|| PathBuf::from("ui"));
    let http_server = crate::http_server::start_http(service.clone(), 0, ui_dir).await?;
    let base_url = format!("http://127.0.0.1:{}", http_server.port());

    let result = tokio::select! {
        result = serve_mcp_requests(service.clone(), &base_url) => result,
        signal = shutdown_signal() => {
            signal
                .map(|name| info!("received {}; shutting down", name))
                .map_err(anyhow::Error::from)
        }
    };

    // Stop accepting HTTP work before closing browser children. This runs for
    // stdin EOF, broken stdio, SIGINT and SIGTERM alike.
    http_server.shutdown().await;
    service.close_all_browsers().await;
    result
}

// OpenCode V2 connects local MCP servers with non-blocking Unix sockets.
// std::io's line reader treats EAGAIN as a fatal read error, so restore the
// blocking semantics expected by the MCP stdio loop. Each socket endpoint has
// its own file status flags; this does not change the client's endpoint.
#[cfg(unix)]
fn configure_stdio() -> io::Result<()> {
    set_fd_blocking(libc::STDIN_FILENO)?;
    set_fd_blocking(libc::STDOUT_FILENO)
}

#[cfg(unix)]
fn set_fd_blocking(fd: libc::c_int) -> io::Result<()> {
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
    if flags == -1 {
        return Err(io::Error::last_os_error());
    }
    if flags & libc::O_NONBLOCK != 0
        && unsafe { libc::fcntl(fd, libc::F_SETFL, flags & !libc::O_NONBLOCK) } == -1
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(unix))]
fn configure_stdio() -> io::Result<()> {
    Ok(())
}

async fn serve_mcp_requests(service: Arc<ReviewService>, base_url: &str) -> anyhow::Result<()> {
    let mut lines = stdin_lines();

    let mut stdout = io::stdout();
    // Keep reading notifications and EOF during long polls. Dropping an
    // aborted wait also releases its review's watch subscription.
    let mut waits = FuturesUnordered::new();
    let mut handles = std::collections::HashMap::<Value, futures::future::AbortHandle>::new();
    loop {
        let line = tokio::select! {
            Some((id, result)) = waits.next(), if !waits.is_empty() => {
                handles.remove(&id);
                if let Ok(result) = result {
                    let response = json!({"jsonrpc":"2.0","id":id,"result":tool_result(result)});
                    writeln!(stdout, "{response}")?;
                    stdout.flush()?;
                }
                continue;
            }
            line = lines.recv() => match line {
                Some(line) => line,
                None => break,
            }
        };
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let id = req.get("id").cloned();
        let method = req["method"].as_str().unwrap_or("").to_string();
        let params = req.get("params").cloned().unwrap_or(json!({}));
        if method == "notifications/cancelled" {
            if let Some(handle) = handles.get(&params["requestId"]) {
                handle.abort();
            }
            continue;
        }
        let Some(id) = id else { continue };
        if method == "tools/call"
            && matches!(params["name"].as_str(), Some("wait_review" | "wait_reply"))
        {
            let service = service.clone();
            let (wait, handle) = abortable(async move {
                let args = &params["arguments"];
                if params["name"] == "wait_review" {
                    handle_wait_review(service, args).await
                } else {
                    handle_wait_reply(service, args).await
                }
            });
            handles.insert(id.clone(), handle);
            waits.push(async move { (id, wait.await) });
            continue;
        }

        let resp = match method.as_str() {
            "initialize" => json!({
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "retake", "version": env!("CARGO_PKG_VERSION") }
            }),
            "tools/list" => json!({
                "tools": [
                    {
                        "name": "open_review",
                        "description": "Open a review session. Supported targets: image (PNG/JPEG/WebP), text (UTF-8, including .diff/.patch), markdown, web, html, adb, code (.rs/.ts/.tsx/.js/.jsx/.mjs/.mts/.cts only), pdf, pencil, video, and macos_window. In the same assistant turn, show the returned URL and immediately call wait_review; never stop after open_review.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "title": {"type": "string"},
                                "targets": {
                                    "type": "array",
                                    "description": "Artifacts to review. For a git diff, write it to a .diff or .patch file and use type text.",
                                    "items": target_schema(),
                                    "minItems": 1
                                },
                                "open_browser": {"type": "boolean", "description": "Open an owned browser window. It stays open after submit for revisions/diffs and closes on cancel or explicit close (default true)"}
                            },
                            "required": ["targets"]
                        }
                    },
                    {
                        "name": "wait_review",
                        "description": "Wait for submission, cancellation, chat handoff or timeout. Repeat while pending. On submitted, use update_review after changes or finish_review if no more revisions are needed. Stop on finished.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "review_id": {"type": "string"},
                                "timeout_ms": {"type": "integer"}
                            },
                            "required": ["review_id"]
                        }
                    },
                    {
                        "name": "update_review",
                        "description": "Capture revised targets after acting on feedback. Appends an immutable revision to the submitted review, asks the owned review browser to come to the foreground, and shows the before/after diff. Always pass message: one short sentence, in the reviewer's language, saying what changed; the window displays it when the revision appears. Pass the same targets in the same order as open_review. In the same assistant turn, immediately call wait_review with timeout_ms: 600000 and repeat while pending; never stop after update_review.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "review_id": {"type": "string"},
                                "targets": {
                                    "type": "array",
                                    "description": "The same target definitions, in the same order, as open_review.",
                                    "items": target_schema(),
                                    "minItems": 1
                                },
                                "message": {"type": "string", "maxLength": MAX_UPDATE_MESSAGE, "description": "What changed in this revision, for the reviewer. One short sentence."}
                            },
                            "required": ["review_id", "targets"]
                        }
                    },
                    {
                        "name": "finish_review",
                        "description": "Complete a submitted review. The owned window shows a summary and closes after 10 seconds unless the reviewer goes back to the comments. Use mode close only to skip the summary and close immediately. Do not call if another revision is needed.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "review_id": {"type": "string"},
                                "message": {"type": "string", "maxLength": 2000, "description": "Optional completion summary for the reviewer."},
                                "mode": {"type": "string", "enum": ["summary", "close"], "default": "summary", "description": "Show the completion screen or close this review's owned window."}
                            },
                            "required": ["review_id"]
                        }
                    },
                    {
                        "name": "review_message",
                        "description": "Post a progress update or a question to the open review window. Progress must be one line, at most 60 characters, and must not end in a period. For questions, use wait_reply to receive the user's response.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "review_id": {"type": "string"},
                                "kind": {"type": "string", "enum": ["progress", "question"]},
                                "text": {"type": "string"}
                            },
                            "required": ["review_id", "kind", "text"]
                        }
                    },
                    {
                        "name": "wait_reply",
                        "description": "Wait for a question reply. Repeat only while pending. Stop on replied, chat (answer in the original chat), or cancelled (review cancelled).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "review_id": {"type": "string"},
                                "message_id": {"type": "string"},
                                "timeout_ms": {"type": "integer"}
                            },
                            "required": ["review_id", "message_id"]
                        }
                    }
                ]
            }),
            "tools/call" => {
                let tool = params["name"].as_str().unwrap_or("");
                let args = &params["arguments"];
                tool_result(match tool {
                    "open_review" => handle_open_review(service.clone(), args, base_url).await,
                    "update_review" => handle_update_review(service.clone(), args).await,
                    "review_message" => handle_review_message(service.clone(), args),
                    "finish_review" => handle_finish_review(&service, args).await,
                    _ => Err("unknown tool".into()),
                })
            }
            _ => json!({}),
        };

        let response = json!({ "jsonrpc": "2.0", "id": id, "result": resp });
        let out = serde_json::to_string(&response)? + "\n";
        stdout.write_all(out.as_bytes())?;
        stdout.flush()?;
    }
    Ok(())
}

fn tool_result(result: Result<Value, String>) -> Value {
    match result {
        Ok(v) => json!({"content": [{"type":"text", "text": v.to_string()}]}),
        Err(e) => json!({"isError": true, "content": [{"type":"text","text": e}]}),
    }
}

async fn handle_finish_review(service: &ReviewService, args: &Value) -> Result<Value, String> {
    let id = args["review_id"].as_str().ok_or("review_id required")?;
    let mode = match args.get("mode") {
        None => "summary",
        Some(value) if value == "summary" => "summary",
        Some(value) if value == "close" => "close",
        _ => return Err("mode must be summary or close".into()),
    };
    let message = args
        .get("message")
        .map(|value| value.as_str().ok_or("message must be text"))
        .transpose()?;
    service
        .finish_review(id, message)
        .map_err(|e| e.to_string())?;
    if mode == "close" {
        service.close_browser(id).await;
    }
    Ok(json!({"review_id": id, "status": "finished", "mode":mode}))
}

fn stdin_lines() -> mpsc::UnboundedReceiver<io::Result<String>> {
    let (sender, receiver) = mpsc::unbounded_channel();
    std::thread::spawn(move || {
        let stdin = io::stdin();
        forward_lines(stdin.lock(), sender);
    });
    receiver
}

fn forward_lines(reader: impl BufRead, sender: mpsc::UnboundedSender<io::Result<String>>) {
    for line in reader.lines() {
        let failed = line.is_err();
        if sender.send(line).is_err() || failed {
            break;
        }
    }
}

#[cfg(unix)]
async fn shutdown_signal() -> io::Result<&'static str> {
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    tokio::select! {
        result = tokio::signal::ctrl_c() => {
            result?;
            Ok("SIGINT")
        }
        _ = terminate.recv() => Ok("SIGTERM"),
    }
}

#[cfg(not(unix))]
async fn shutdown_signal() -> io::Result<&'static str> {
    tokio::signal::ctrl_c().await?;
    Ok("interrupt")
}

/// Locate assets next to an installed binary (`bin/retake` plus sibling asset
/// directories) or above a source build (`target/{debug,release}/retake`).
fn find_runtime_path(relative: &str, is_match: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let executable = executable.canonicalize().unwrap_or(executable);
    find_runtime_path_from(&executable, relative, is_match)
}

fn find_runtime_path_from(
    executable: &Path,
    relative: &str,
    is_match: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    executable
        .parent()?
        .ancestors()
        .take(4)
        .map(|directory| directory.join(relative))
        .find(|candidate| is_match(candidate))
}

async fn handle_open_review(
    service: Arc<ReviewService>,
    args: &Value,
    base_url: &str,
) -> Result<Value, String> {
    let title = args
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let targets = parse_targets(args)?;

    let (review_id, token) = service
        .open_review(title, targets)
        .await
        .map_err(|e| e.to_string())?;
    let url = format!("{}/review/{}#token={}", base_url, review_id, token);
    let open_browser = args
        .get("open_browser")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let browser_opened =
        if open_browser && std::env::var("RETAKE_OPEN_BROWSER").as_deref() != Ok("0") {
            // Only the dedicated window should start the completion countdown.
            // Keep this hint out of the review URL shared with the user.
            let owned_url = format!("{url}&owned=1");
            match service.open_browser(&review_id, &owned_url).await {
                Ok(()) => true,
                Err(err) => {
                    // The review remains usable through the URL when no GUI is available.
                    tracing::warn!("could not open dedicated browser: {}", err);
                    false
                }
            }
        } else {
            false
        };
    Ok(json!({
        "review_id": review_id,
        "review_url": url,
        "browser_opened": browser_opened,
        "next_action": "Immediately call wait_review for this review_id in the same assistant turn (timeout_ms: 600000); repeat while pending."
    }))
}

fn parse_targets(args: &Value) -> Result<Vec<Target>, String> {
    let targets_in = args
        .get("targets")
        .and_then(|v| v.as_array())
        .ok_or("targets required")?;
    let mut targets = vec![];
    for t in targets_in {
        let kind_str = t
            .get("type")
            .and_then(|v| v.as_str())
            .ok_or("type required")?;
        let kind = match kind_str {
            "image" => TargetKind::Image,
            "text" => TargetKind::Text,
            "markdown" => TargetKind::Markdown,
            "html" => TargetKind::Html,
            "web" => TargetKind::Web,
            "adb" => TargetKind::Adb,
            "code" => TargetKind::Code,
            "pdf" => TargetKind::Pdf,
            "pencil" => TargetKind::Pencil,
            "video" => TargetKind::Video,
            "macos_window" | "macos-window" => TargetKind::MacosWindow,
            _ => {
                return Err(format!(
                    "unknown target type '{kind_str}'; supported types: {TARGET_TYPES}"
                ))
            }
        };
        let path = t
            .get("path")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let url = t.get("url").and_then(|v| v.as_str()).map(|s| s.to_string());
        if kind == TargetKind::Web {
            let value = url.as_deref().ok_or("web requires an HTTP(S) URL in url")?;
            retake_renderers::web_renderer::validate_web_url(value)?;
        }
        let label = t
            .get("label")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let viewport = t.get("viewport").map(|v| Viewport {
            width: v.get("width").and_then(|x| x.as_u64()).unwrap_or(1280) as u32,
            height: v.get("height").and_then(|x| x.as_u64()).unwrap_or(800) as u32,
        });
        targets.push(Target {
            kind,
            path,
            url,
            label,
            viewport,
            metadata: t.get("metadata").cloned(),
        });
    }

    Ok(targets)
}

const MAX_UPDATE_MESSAGE: usize = 120;

// Checked before capturing, so a bad message never costs a finished capture.
fn update_message(args: &Value) -> Result<Option<String>, String> {
    let Some(value) = args.get("message").filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let text = value.as_str().ok_or("message must be text")?;
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() > MAX_UPDATE_MESSAGE {
        return Err(format!(
            "message must be at most {MAX_UPDATE_MESSAGE} characters"
        ));
    }
    Ok(Some(text).filter(|text| !text.is_empty()))
}

async fn handle_update_review(service: Arc<ReviewService>, args: &Value) -> Result<Value, String> {
    let review_id = args
        .get("review_id")
        .and_then(Value::as_str)
        .ok_or("review_id required")?;
    let targets = parse_targets(args)?;
    let message = update_message(args)?;
    let revision = service
        .update_review(review_id, targets, message.as_deref())
        .await
        .map_err(|e| e.to_string())?;
    let browser_focus_requested = service.focus_browser(review_id).await;
    Ok(json!({
        "review_id": review_id,
        "revision": revision,
        "browser_focus_requested": browser_focus_requested,
        "next_action": "Immediately call wait_review for this review_id in the same assistant turn (timeout_ms: 600000); repeat while pending. Never finish the turn after update_review."
    }))
}

fn handle_review_message(service: Arc<ReviewService>, args: &Value) -> Result<Value, String> {
    let review_id = args
        .get("review_id")
        .and_then(Value::as_str)
        .ok_or("review_id required")?;
    let kind = args
        .get("kind")
        .and_then(Value::as_str)
        .ok_or("kind required")?;
    let text = args
        .get("text")
        .and_then(Value::as_str)
        .ok_or("text required")?;
    let message_id = service
        .add_message(review_id, kind, text)
        .map_err(|e| e.to_string())?;
    Ok(json!({ "review_id": review_id, "message_id": message_id }))
}

async fn handle_wait_reply(service: Arc<ReviewService>, args: &Value) -> Result<Value, String> {
    let review_id = args
        .get("review_id")
        .and_then(Value::as_str)
        .ok_or("review_id required")?;
    let message_id = args
        .get("message_id")
        .and_then(Value::as_str)
        .ok_or("message_id required")?;
    let timeout_ms = args
        .get("timeout_ms")
        .and_then(Value::as_u64)
        .unwrap_or(20_000);
    let reply = service
        .wait_reply(review_id, message_id, timeout_ms)
        .await
        .map_err(|e| e.to_string())?;
    let (status, text) = match reply {
        crate::review_service::ReplyOutcome::Pending => ("pending", None),
        crate::review_service::ReplyOutcome::Chat => ("chat", None),
        crate::review_service::ReplyOutcome::Cancelled => ("cancelled", None),
        crate::review_service::ReplyOutcome::Replied(text) => ("replied", Some(text)),
    };
    Ok(json!({ "review_id": review_id, "message_id": message_id, "status": status, "reply": text }))
}

async fn handle_wait_review(service: Arc<ReviewService>, args: &Value) -> Result<Value, String> {
    let rid = args
        .get("review_id")
        .and_then(|v| v.as_str())
        .ok_or("review_id required")?
        .to_string();
    let to = args
        .get("timeout_ms")
        .and_then(|v| v.as_u64())
        .unwrap_or(20000);
    let res = service
        .wait_review(&rid, to)
        .await
        .map_err(|e| e.to_string())?;
    let mut response = serde_json::to_value(&res).unwrap();
    if res.status == "submitted" {
        service.mark_delivered(&rid).map_err(|e| e.to_string())?;
        response["next_action"] = json!("After changes call update_review and wait again. If no revision is needed, call finish_review with a short summary before ending your turn.");
    }
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::{
        find_runtime_path_from, forward_lines, handle_finish_review, handle_wait_review,
        parse_targets, target_schema, ReviewService,
    };
    use retake_core::TargetKind;
    use serde_json::json;
    use std::sync::Arc;
    use std::{fs, io::Cursor};
    use tokio::sync::mpsc;

    #[test]
    fn update_messages_are_single_line_and_bounded() {
        let parse = |message| super::update_message(&json!({ "message": message }));
        assert_eq!(super::update_message(&json!({})).unwrap(), None);
        assert_eq!(parse(json!(" \n ")).unwrap(), None);
        assert_eq!(
            parse(json!("Moved\n the title ")).unwrap().as_deref(),
            Some("Moved the title")
        );
        assert!(parse(json!("あ".repeat(120))).is_ok());
        assert!(parse(json!("あ".repeat(121))).is_err());
        assert!(parse(json!(1)).is_err());
    }

    #[tokio::test]
    async fn dropped_wait_releases_listener_and_next_wait_delivers_saved_feedback() {
        let store = Arc::new(retake_store::ReviewStore::new());
        let id = store
            .create_review(None, vec![], store.generate_token())
            .unwrap();
        let service = Arc::new(ReviewService::new(store.clone(), None));
        let args = json!({"review_id":id, "timeout_ms":600000});
        {
            let mut wait = Box::pin(handle_wait_review(service.clone(), &args));
            assert!(futures::poll!(&mut wait).is_pending());
            assert!(service.view(&id).unwrap().activity.waiting);
        }
        assert!(!service.view(&id).unwrap().activity.waiting);
        store
            .submit_review(
                &id,
                vec![],
                retake_core::Generation {
                    variants_enabled: false,
                    count: 1,
                    guides: vec![],
                },
            )
            .unwrap();
        let view = service.view(&id).unwrap();
        assert_eq!(view.result.status, "submitted");
        assert!(!view.activity.delivered);
        // Submission reserves an empty provisional revision until a real
        // revision or finish_review replaces it.
        assert_eq!(view.revisions.len(), 2);
        assert!(view.revisions[1].snapshots.is_empty());
        let result = handle_wait_review(service.clone(), &args).await.unwrap();
        assert_eq!(result["status"], "submitted");
        assert!(service.view(&id).unwrap().activity.delivered);
        assert!(
            handle_finish_review(&service, &json!({"review_id":id,"mode":"invalid"}))
                .await
                .is_err()
        );
        assert_eq!(service.view(&id).unwrap().result.status, "submitted");
        let result = handle_finish_review(&service, &json!({"review_id":id,"message":"Checked"}))
            .await
            .unwrap();
        assert_eq!(result["mode"], "summary");
        let closed = handle_finish_review(&service, &json!({"review_id":id,"mode":"close"}))
            .await
            .unwrap();
        assert_eq!(closed["mode"], "close");
        assert_eq!(
            service
                .view(&id)
                .unwrap()
                .activity
                .finish_message
                .as_deref(),
            Some("Checked")
        );
        assert_eq!(service.view(&id).unwrap().revisions.len(), 1);
        assert_eq!(
            handle_wait_review(service, &args).await.unwrap()["status"],
            "finished"
        );
    }

    #[test]
    fn finds_assets_beside_a_packaged_bin_directory() {
        let root = std::env::temp_dir().join(format!("retake-runtime-{}", uuid::Uuid::new_v4()));
        let executable = root.join("bin/retake");
        let index = root.join("ui/dist/index.html");
        fs::create_dir_all(index.parent().unwrap()).unwrap();
        fs::write(&index, "").unwrap();

        let result = find_runtime_path_from(&executable, "ui", |path| {
            path.join("dist/index.html").is_file()
        });

        assert_eq!(result, Some(root.join("ui")));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn parses_macos_window_target_aliases() {
        for kind in ["macos_window", "macos-window"] {
            let targets = parse_targets(&serde_json::json!({
                "targets": [{ "type": kind, "path": "Retake" }]
            }))
            .unwrap();
            assert_eq!(targets[0].kind, TargetKind::MacosWindow);
        }
    }

    #[test]
    fn web_requires_http_or_https_but_local_html_still_uses_path() {
        for url in [
            "https://example.com",
            "http://localhost:3000",
            "http://192.168.1.1",
        ] {
            let targets = parse_targets(&serde_json::json!({
                "targets": [{ "type": "web", "url": url }]
            }))
            .unwrap();
            assert_eq!(targets[0].kind, TargetKind::Web);
        }
        for url in [
            "file:///Users/example/page.html",
            "data:text/html,hello",
            "javascript:alert(1)",
        ] {
            let error = parse_targets(&serde_json::json!({
                "targets": [{ "type": "web", "url": url }]
            }))
            .unwrap_err();
            assert!(error.contains("HTTP(S)"));
        }
        assert!(parse_targets(&serde_json::json!({
            "targets": [{ "type": "web" }]
        }))
        .is_err());
        let targets = parse_targets(&serde_json::json!({
            "targets": [{ "type": "html", "path": "/Users/example/日本語 #1?.html" }]
        }))
        .unwrap();
        assert_eq!(targets[0].kind, TargetKind::Html);
        assert_eq!(
            targets[0].path.as_deref(),
            Some("/Users/example/日本語 #1?.html")
        );
    }

    #[test]
    fn target_schema_exposes_formats_and_fields() {
        let schema = target_schema();
        let types = schema["properties"]["type"]["enum"]
            .as_array()
            .expect("target type enum");
        assert!(types.iter().any(|kind| kind == "text"));
        assert!(types.iter().any(|kind| kind == "code"));
        assert!(schema["properties"]["path"].is_object());
        assert!(schema["properties"]["url"].is_object());
        assert!(schema["description"].as_str().unwrap().contains(".diff"));
    }

    #[test]
    fn unknown_target_error_lists_supported_types() {
        let error = parse_targets(&serde_json::json!({
            "targets": [{ "type": "diff", "path": "/tmp/change.diff" }]
        }))
        .unwrap_err();
        assert!(error.contains("unknown target type 'diff'"));
        assert!(error.contains("text"));
    }

    #[tokio::test]
    async fn stdin_forwarder_closes_channel_at_eof() {
        let (sender, mut receiver) = mpsc::unbounded_channel();
        forward_lines(Cursor::new("first\nsecond\n"), sender);

        assert_eq!(receiver.recv().await.unwrap().unwrap(), "first");
        assert_eq!(receiver.recv().await.unwrap().unwrap(), "second");
        assert!(receiver.recv().await.is_none());
    }

    #[cfg(unix)]
    #[test]
    fn converts_nonblocking_stdio_socket_to_blocking() {
        use super::set_fd_blocking;
        use std::os::{fd::AsRawFd, unix::net::UnixStream};

        let (socket, _peer) = UnixStream::pair().unwrap();
        socket.set_nonblocking(true).unwrap();
        set_fd_blocking(socket.as_raw_fd()).unwrap();

        let flags = unsafe { libc::fcntl(socket.as_raw_fd(), libc::F_GETFL) };
        assert_eq!(flags & libc::O_NONBLOCK, 0);
    }
}
