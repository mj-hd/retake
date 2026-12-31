pub mod adb_renderer;
pub mod code_renderer;
mod font_raster;
pub mod image_renderer;
pub mod macos_window_renderer;
pub mod pdf_renderer;
pub mod pencil_renderer;
pub mod text_renderer;
pub mod video_renderer;
pub mod web_renderer;

pub use adb_renderer::AdbRenderer;
pub use code_renderer::CodeRenderer;
pub use image_renderer::ImageRenderer;
pub use macos_window_renderer::MacosWindowRenderer;
pub use pdf_renderer::PdfRenderer;
pub use pencil_renderer::PencilRenderer;
pub use text_renderer::TextRenderer;
pub use video_renderer::VideoRenderer;
pub use web_renderer::WebRenderer;

#[cfg(test)]
fn test_snapshot(mapping: serde_json::Value) -> retake_core::StoredSnapshot {
    retake_core::StoredSnapshot {
        id: "snapshot".into(),
        review_id: "review".into(),
        position: 0,
        renderer_id: mapping["renderer"].as_str().unwrap_or_default().into(),
        mapping_version: 1,
        width: 1280,
        height: 800,
        mime_type: "image/png".into(),
        asset_path: String::new(),
        source_label: "sample".into(),
        mapping_json: mapping.to_string(),
    }
}
