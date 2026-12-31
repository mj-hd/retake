use retake_core::{
    RenderError, Renderer, ResolvedReference, RuntimePaths, Selection, SnapshotDraft,
    StoredSnapshot, Target, TargetKind,
};
use std::fs;
use std::process::Stdio;
use tempfile::TempDir;
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::time::{timeout, Duration};

#[derive(Default)]
pub struct WebRenderer {
    worker_path: String, // path to node script e.g. workers/web-capture/index.js
}

impl WebRenderer {
    pub fn new(worker_path: impl Into<String>) -> Self {
        Self {
            worker_path: worker_path.into(),
        }
    }
}

/// Validate only the web entry point's scheme, not its host or IP address.
/// Local HTML is a separate target and must remain renderable via file URLs.
pub fn validate_web_url(value: &str) -> Result<(), String> {
    let url = reqwest::Url::parse(value)
        .map_err(|_| "web requires an HTTP(S) URL; use html with path for local HTML".to_owned())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("web requires an HTTP(S) URL; use html with path for local HTML".to_owned());
    }
    Ok(())
}

#[async_trait::async_trait]
impl Renderer for WebRenderer {
    fn id(&self) -> &'static str {
        "web"
    }

    async fn capture(&self, target: &Target) -> Result<SnapshotDraft, RenderError> {
        if target.kind != TargetKind::Web
            && target.kind != TargetKind::Html
            && target.kind != TargetKind::Markdown
        {
            return Err(RenderError::Unsupported);
        }
        let is_web = target.kind == TargetKind::Web;
        let is_markdown = target.kind == TargetKind::Markdown;
        let url_or_path = if is_web {
            target
                .url
                .clone()
                .ok_or_else(|| RenderError::Capture("no url".into()))?
        } else {
            target
                .path
                .clone()
                .ok_or_else(|| RenderError::Capture("no path".into()))?
        };
        if is_web {
            validate_web_url(&url_or_path).map_err(RenderError::Capture)?;
        }
        let viewport = target.viewport.clone().unwrap_or(retake_core::Viewport {
            width: 1280,
            height: 800,
        });

        let tmp = TempDir::new()?;
        let out_dir = tmp.path().to_path_buf();
        let req = serde_json::json!({
            "version": 1,
            "kind": if is_web { "web" } else if is_markdown { "markdown" } else { "html" },
            // The worker converts local paths with pathToFileURL, so spaces,
            // Unicode, '#' and '?' in HTML filenames are not URL syntax.
            "url": if is_web { Some(url_or_path.clone()) } else { None },
            "path": if !is_web { Some(url_or_path.clone()) } else { None },
            "viewport": { "width": viewport.width, "height": viewport.height },
            "output_dir": out_dir.to_string_lossy().to_string(),
        });

        let req_path = out_dir.join("request.json");
        fs::write(&req_path, serde_json::to_string(&req).unwrap())?;

        // spawn node worker (async)
        let runtime = RuntimePaths::discover();
        let mut command = Command::new(runtime.node_executable());
        runtime.configure_worker_command(&mut command);
        let mut child = command
            .arg(&self.worker_path)
            .arg(req_path.to_string_lossy().to_string())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| RenderError::Capture(format!("spawn worker: {}", e)))?;

        // wait with inner timeout so we can kill on expiry
        let wait_res = timeout(Duration::from_secs(30), child.wait()).await;
        let status = match wait_res {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => return Err(RenderError::Capture(e.to_string())),
            Err(_) => {
                // timeout, kill
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Err(RenderError::Capture(
                    "web capture timeout, process killed".into(),
                ));
            }
        };
        if !status.success() {
            let err = if let Some(mut stderr) = child.stderr.take() {
                let mut b = vec![];
                let _ = stderr.read_to_end(&mut b).await;
                String::from_utf8_lossy(&b).to_string()
            } else {
                String::new()
            };
            return Err(RenderError::Capture(format!("worker failed: {}", err)));
        }

        let resp_path = out_dir.join("response.json");
        let resp: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&resp_path).unwrap_or_default())
                .map_err(|e| RenderError::Capture(format!("bad resp: {}", e)))?;

        let png_path = resp["png_path"]
            .as_str()
            .ok_or_else(|| RenderError::Capture("no png".into()))?
            .to_string();
        let png_bytes = fs::read(&png_path)?;
        let w = resp["width"].as_u64().unwrap_or(1280) as u32;
        let h = resp["height"].as_u64().unwrap_or(800) as u32;
        let final_url = resp["final_url"]
            .as_str()
            .unwrap_or(&url_or_path)
            .to_string();
        let title = resp["title"].as_str().unwrap_or("").to_string();

        let nodes = resp.get("nodes").cloned().unwrap_or(serde_json::json!([]));

        let mapping = serde_json::json!({
            "version": 1,
            "renderer": "web",
            "kind": if is_markdown { "markdown" } else if is_web { "web" } else { "html" },
            "final_url": final_url,
            "title": title,
            "viewport": {"width": w, "height": h},
            "nodes": nodes,
        });

        let label = target.label.clone().unwrap_or_else(|| {
            if is_markdown {
                std::path::Path::new(&url_or_path)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "markdown".to_owned())
            } else {
                final_url.clone()
            }
        });

        Ok(SnapshotDraft {
            width: w,
            height: h,
            mime_type: "image/png".to_string(),
            asset_bytes: png_bytes,
            mapping,
            source_label: label,
        })
    }

    fn resolve(
        &self,
        snapshot: &StoredSnapshot,
        selection: &Selection,
    ) -> Result<ResolvedReference, RenderError> {
        let mapping: serde_json::Value = serde_json::from_str(&snapshot.mapping_json)
            .map_err(|e| RenderError::Resolve(e.to_string()))?;
        let nodes = mapping["nodes"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        let label = &snapshot.source_label;

        // find hit candidates
        let (sx, sy, sw, sh) = match selection {
            Selection::Point { x, y } => (*x, *y, 0.0, 0.0),
            Selection::Rect {
                x,
                y,
                width,
                height,
            } => (*x, *y, *width, *height),
        };
        let (cx, cy) = (sx + sw / 2.0, sy + sh / 2.0);
        let mut candidates = vec![];
        for n in nodes {
            if let (Some(rx), Some(ry), Some(rw), Some(rh)) = (
                n["rect"]["x"].as_f64(),
                n["rect"]["y"].as_f64(),
                n["rect"]["width"].as_f64(),
                n["rect"]["height"].as_f64(),
            ) {
                let intersects = if sw == 0.0 && sh == 0.0 {
                    sx >= rx && sx <= rx + rw && sy >= ry && sy <= ry + rh
                } else {
                    !(rx + rw < sx || rx > sx + sw || ry + rh < sy || ry > sy + sh)
                };
                if intersects {
                    let centered = cx >= rx && cx < rx + rw && cy >= ry && cy < ry + rh;
                    let depth = n["depth"].as_u64().unwrap_or_default();
                    candidates.push((centered, depth, rw * rh, n));
                }
            }
        }
        // Prefer the deepest element at the selection center over its wrappers
        // (e.g. a table row over the entire table, or a button over <html>).
        candidates.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)).then(a.2.total_cmp(&b.2)));
        let candidates: Vec<_> = candidates.into_iter().map(|(_, _, _, node)| node).collect();

        let markdown_line = if mapping["kind"] == "markdown" {
            candidates
                .iter()
                .find_map(|candidate| {
                    candidate["attributes"]["data-source-line"]
                        .as_str()?
                        .parse::<usize>()
                        .ok()
                })
                .or_else(|| {
                    // A click on whitespace between blocks still refers to
                    // the closest rendered Markdown block.
                    nodes
                        .iter()
                        .filter_map(|node| {
                            let line = node["attributes"]["data-source-line"]
                                .as_str()?
                                .parse::<usize>()
                                .ok()?;
                            let x = node["rect"]["x"].as_f64()?;
                            let y = node["rect"]["y"].as_f64()?;
                            let w = node["rect"]["width"].as_f64()?;
                            let h = node["rect"]["height"].as_f64()?;
                            let dx = (x - cx).max(cx - x - w).max(0.0);
                            let dy = (y - cy).max(cy - y - h).max(0.0);
                            Some((dx * dx + dy * dy, line))
                        })
                        .min_by(|a, b| a.0.total_cmp(&b.0))
                        .map(|(_, line)| line)
                })
        } else {
            None
        };
        let desc = if let Some(line) = markdown_line {
            format!("{}: Markdown near line {}", label, line)
        } else if let Some(c) = candidates.first() {
            let tag = c["tag"].as_str().unwrap_or("element");
            let text = c["text"].as_str().unwrap_or("");
            let xpath = c["xpath"].as_str().unwrap_or("");
            format!("{}: {} ({}) {}", label, tag, text, xpath)
        } else {
            format!("{}: viewport area ({:.0},{:.0})", label, sx, sy)
        };

        Ok(ResolvedReference {
            description: desc,
            anchor: serde_json::json!({ "kind": "web_dom", "selection": selection, "candidates": candidates.iter().take(3).collect::<Vec<_>>() }),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{validate_web_url, WebRenderer};
    use retake_core::{Renderer, Selection, Target, TargetKind};
    use serde_json::json;

    #[test]
    fn markdown_prefers_the_selected_list_item_or_table_row_to_its_parent() {
        let renderer = WebRenderer::default();
        for (parent, child) in [("ul", "li"), ("table", "tr")] {
            let snapshot = crate::test_snapshot(json!({
                "kind": "markdown", "nodes": [
                    {"tag":parent, "depth":3, "attributes":{"data-source-line":"3"},
                     "rect":{"x":0,"y":0,"width":120,"height":100}},
                    {"tag":child, "depth":4, "attributes":{"data-source-line":"4"},
                     "rect":{"x":10,"y":10,"width":100,"height":20}},
                    {"tag":child, "depth":4, "attributes":{"data-source-line":"5"},
                     "rect":{"x":10,"y":30,"width":100,"height":20}},
                    {"tag":"span", "depth":5, "rect":{"x":10,"y":30,"width":100,"height":20}}
                ]
            }));
            for selection in [
                Selection::Point { x: 40.0, y: 40.0 },
                Selection::Rect {
                    x: 10.0,
                    y: 29.0,
                    width: 60.0,
                    height: 18.0,
                },
            ] {
                let hit = renderer.resolve(&snapshot, &selection).unwrap();
                assert!(hit.description.ends_with("Markdown near line 5"));
            }
        }
    }

    #[test]
    fn web_click_identifies_the_button_inside_html() {
        let snapshot = crate::test_snapshot(json!({
            "kind": "html", "nodes": [
                {"tag":"html", "depth":0, "rect":{"x":0,"y":0,"width":800,"height":600}},
                {"tag":"main", "depth":2, "rect":{"x":0,"y":0,"width":500,"height":400}},
                {"tag":"button", "depth":3, "text":"保存", "xpath":"//*[@id=\"save\"]",
                 "rect":{"x":10,"y":30,"width":100,"height":20}}
            ]
        }));
        let hit = WebRenderer::default()
            .resolve(&snapshot, &Selection::Point { x: 40.0, y: 40.0 })
            .unwrap();
        assert!(hit.description.contains("button (保存) //*[@id=\"save\"]"));
        assert_eq!(hit.anchor["candidates"][0]["tag"], "button");
    }

    #[test]
    fn accepts_http_and_https_without_ip_restrictions() {
        for url in [
            "https://example.com/page",
            "HTTP://example.com/",
            "http://localhost:3000/",
            "http://127.0.0.1/",
            "http://192.168.1.1/",
            "http://169.254.169.254/",
            "http://[::1]/",
        ] {
            assert!(validate_web_url(url).is_ok(), "{url}");
        }
    }

    #[test]
    fn rejects_non_http_web_urls() {
        for url in [
            "file:///Users/example/page.html",
            "data:text/html,<h1>hello</h1>",
            "javascript:alert(1)",
            "about:blank",
            "ftp://example.com/file",
            "/Users/example/page.html",
            "//example.com/page",
            "https://",
            "",
        ] {
            assert!(
                validate_web_url(url).unwrap_err().contains("use html"),
                "{url}"
            );
        }
    }

    #[tokio::test]
    async fn rejects_invalid_web_url_before_spawning_a_worker() {
        let target = Target {
            kind: TargetKind::Web,
            path: None,
            url: Some("file:///Users/example/page.html".into()),
            label: None,
            viewport: None,
            metadata: None,
        };
        let result = WebRenderer::new("/nonexistent-worker.js")
            .capture(&target)
            .await;
        assert!(result.err().unwrap().to_string().contains("use html"));
    }
}
