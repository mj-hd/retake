use crate::font_raster::{Font, ScaleContext};
use image::{ImageFormat, Rgb, RgbImage};
use retake_core::{
    RenderError, Renderer, ResolvedReference, Selection, SnapshotDraft, StoredSnapshot, Target,
    TargetKind,
};
use serde::{Deserialize, Serialize};
use std::io::Cursor;

const CHAR_W: f32 = 8.0;
const FONT_HEIGHT: f32 = 14.0;
const LINE_H: f32 = 18.0;
const MAX_WIDTH: f32 = 120.0 * CHAR_W;
const PADDING: f32 = 8.0;
const RASTER_SCALE: u32 = 2;

#[derive(Serialize, Deserialize)]
struct CharRect {
    #[serde(skip)]
    ch: char,
    start: usize,
    end: usize,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
}

#[derive(Deserialize)]
struct TextMap {
    char_rects: Vec<CharRect>,
}

// Layout, selection and the no-font fallback all share logical line boxes.
// Offsets come from the original string, not reconstructed line endings.
fn layout(content: &str, font: Option<&Font<'_>>) -> (Vec<CharRect>, u32, u32) {
    let mut context = ScaleContext::new();
    let mut scaled = font.map(|font| font.scaled(&mut context, FONT_HEIGHT));
    let mut rects = Vec::new();
    let (mut x, mut y) = (PADDING, PADDING);
    let mut right = PADDING;
    for (start, ch) in content.char_indices() {
        if ch == '\r' && content.as_bytes().get(start + 1) == Some(&b'\n') {
            continue;
        }
        if ch == '\n' {
            x = PADDING;
            y += LINE_H;
            continue;
        }
        let (advance, width) = if ch == '\t' {
            (CHAR_W * 4.0, CHAR_W * 4.0)
        } else if let Some(font) = &mut scaled {
            let advance = font.advance(ch);
            let width = font.bounds(ch).map_or(advance, |(w, _)| w.max(advance));
            (advance, width)
        } else {
            (CHAR_W, CHAR_W)
        };
        if x > PADDING && x + width > PADDING + MAX_WIDTH {
            y += LINE_H;
            x = PADDING;
        }
        rects.push(CharRect {
            ch,
            start,
            end: start + ch.len_utf8(),
            x,
            y,
            width,
            height: LINE_H,
        });
        right = right.max(x + width);
        x += advance;
    }
    if !content.ends_with('\n') {
        y += LINE_H;
    }
    (
        rects,
        (right + PADDING).ceil().max(20.0) as u32,
        (y + PADDING) as u32,
    )
}

fn render(
    content: &str,
    font: Option<&Font<'_>>,
    label: String,
) -> Result<SnapshotDraft, RenderError> {
    let (rects, width, height) = layout(content, font);
    let scale = RASTER_SCALE as f32;
    let mut img = RgbImage::from_pixel(width * RASTER_SCALE, height * RASTER_SCALE, Rgb([250; 3]));
    let mut context = ScaleContext::new();
    let mut raster = font.map(|font| font.scaled(&mut context, FONT_HEIGHT * scale));
    for rect in &rects {
        if rect.ch.is_whitespace() {
            continue;
        }
        let x = rect.x * scale;
        let y = rect.y * scale;
        if let Some(font) = &mut raster {
            let baseline = y + (LINE_H - FONT_HEIGHT) * scale / 2.0 + font.ascent;
            if let Some(mask) = font.rasterize(rect.ch) {
                mask.draw_at(x, baseline, |px, py, alpha| {
                    if let Some(pixel) = img.get_pixel_mut_checked(px as u32, py as u32) {
                        let old = pixel[0] as f32;
                        *pixel = Rgb([(old * (1.0 - alpha) + 20.0 * alpha) as u8; 3]);
                    }
                });
            }
        } else {
            for py in y as u32..(y + rect.height * scale) as u32 {
                for px in x as u32..(x + rect.width * scale) as u32 {
                    img.put_pixel(px, py, Rgb([40; 3]));
                }
            }
        }
    }
    let mut out = Vec::new();
    image::DynamicImage::ImageRgb8(img).write_to(&mut Cursor::new(&mut out), ImageFormat::Png)?;
    Ok(SnapshotDraft {
        width,
        height,
        mime_type: "image/png".into(),
        asset_bytes: out,
        mapping: serde_json::json!({"version": 1, "renderer": "text", "char_rects": rects}),
        source_label: label,
    })
}

pub struct TextRenderer;

impl TextRenderer {
    pub fn new() -> Self {
        Self
    }
}

impl Default for TextRenderer {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait::async_trait]
impl Renderer for TextRenderer {
    fn id(&self) -> &'static str {
        "text"
    }

    async fn capture(&self, target: &Target) -> Result<SnapshotDraft, RenderError> {
        if target.kind != TargetKind::Text {
            return Err(RenderError::Unsupported);
        }
        let path = target
            .path
            .as_ref()
            .ok_or_else(|| RenderError::Capture("no path".into()))?;
        let content = std::fs::read_to_string(path)?;
        let font_data = std::fs::read("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
            .or_else(|_| std::fs::read("/usr/share/fonts/TTF/DejaVuSans.ttf"))
            .or_else(|_| std::fs::read("/usr/share/fonts/truetype/freefont/FreeSans.ttf"))
            .or_else(|_| std::fs::read("/System/Library/Fonts/Supplemental/Arial Unicode.ttf"))
            .unwrap_or_default();
        let label = target.label.clone().unwrap_or_else(|| {
            std::path::Path::new(path)
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or("text".into())
        });
        render(&content, Font::from_bytes(&font_data).as_ref(), label)
    }

    fn resolve(
        &self,
        snapshot: &StoredSnapshot,
        selection: &Selection,
    ) -> Result<ResolvedReference, RenderError> {
        let TextMap { char_rects: rects } = serde_json::from_str(&snapshot.mapping_json)
            .map_err(|e| RenderError::Resolve(e.to_string()))?;
        let label = &snapshot.source_label;
        let (x, y, w, h) = match *selection {
            Selection::Point { x, y } => (x, y, 0.0, 0.0),
            Selection::Rect {
                x,
                y,
                width,
                height,
            } => (x, y, width, height),
        };
        let reference = |start, end, kind| ResolvedReference {
            description: format!("{label}: {kind} {start}–{end}"),
            anchor: serde_json::json!({"kind":"text_byte","range":[start,end]}),
        };
        if rects.is_empty() {
            return Ok(reference(0, 0, "blank text at byte offsets"));
        }
        if w > 0.0 && h > 0.0 {
            let mut hits = rects.iter().filter(|r| {
                f64::from(r.x + r.width) > x
                    && f64::from(r.x) < x + w
                    && f64::from(r.y + r.height) > y
                    && f64::from(r.y) < y + h
            });
            if let Some(first) = hits.next() {
                let last = hits.next_back().unwrap_or(first);
                return Ok(reference(first.start, last.end, "byte offset range"));
            }
        }
        // Points and selections in the margin refer to the nearest character box.
        let (cx, cy) = (x + w / 2.0, y + h / 2.0);
        let distance = |r: &CharRect| {
            let dx = (f64::from(r.x) - cx)
                .max(cx - f64::from(r.x + r.width))
                .max(0.0);
            let dy = (f64::from(r.y) - cy)
                .max(cy - f64::from(r.y + r.height))
                .max(0.0);
            dx * dx + dy * dy
        };
        let nearest = rects
            .iter()
            .min_by(|a, b| distance(a).total_cmp(&distance(b)))
            .unwrap();
        Ok(reference(nearest.start, nearest.end, "near byte offsets"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    async fn capture(text: &str) -> SnapshotDraft {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.txt");
        std::fs::write(&path, text).unwrap();
        let target = Target {
            kind: TargetKind::Text,
            path: Some(path.to_string_lossy().into_owned()),
            url: None,
            label: None,
            viewport: None,
            metadata: None,
        };
        TextRenderer.capture(&target).await.unwrap()
    }

    #[tokio::test]
    async fn text_png_is_twice_logical_size() {
        let draft = capture("retake test").await;
        let png = image::load_from_memory(&draft.asset_bytes).unwrap();
        assert_eq!(png.width(), draft.width * RASTER_SCALE);
        assert_eq!(png.height(), draft.height * RASTER_SCALE);
        assert!(!draft.mapping["char_rects"].as_array().unwrap().is_empty());
    }

    #[tokio::test]
    async fn visible_pixels_and_selections_agree_on_utf8_ranges_across_crlf() {
        let draft = capture("甲\r\n😀\r\n東").await;
        let png = image::load_from_memory(&draft.asset_bytes)
            .unwrap()
            .to_luma8();
        let snapshot = crate::test_snapshot(draft.mapping);
        for (row, expected) in [(0, [0, 3]), (1, [5, 9]), (2, [11, 14])] {
            let top = (PADDING + row as f32 * LINE_H) as u32 * RASTER_SCALE;
            let bottom = top + LINE_H as u32 * RASTER_SCALE;
            let (_, y, _) = png
                .enumerate_pixels()
                .find(|(_, y, pixel)| (top..bottom).contains(y) && pixel[0] < 160)
                .unwrap();
            let selection = Selection::Rect {
                x: 0.0,
                y: y as f64 / 2.0,
                width: draft.width as f64,
                height: 0.5,
            };
            let hit = TextRenderer.resolve(&snapshot, &selection).unwrap();
            assert_eq!(hit.anchor["range"], json!(expected));
        }
        let hit = TextRenderer
            .resolve(&snapshot, &Selection::Point { x: 10.0, y: 54.0 })
            .unwrap();
        assert_eq!(hit.anchor["range"], json!([11, 14]));
    }

    #[tokio::test]
    async fn wrap_does_not_clip_the_previous_row() {
        let draft = capture(&"W".repeat(135)).await;
        assert!(draft.height as f32 >= 2.0 * LINE_H + 2.0 * PADDING);
        assert!(draft.width > 900);
        for r in draft.mapping["char_rects"].as_array().unwrap() {
            assert!(
                r["x"].as_f64().unwrap() + r["width"].as_f64().unwrap() <= f64::from(draft.width)
            );
        }
        let (rects, width, _) = layout(&"\t".repeat(31), None);
        assert_eq!(rects.last().unwrap().y, PADDING + LINE_H);
        assert_eq!(width, (MAX_WIDTH + 2.0 * PADDING) as u32);
    }

    #[test]
    fn blank_documents_allow_both_points_and_rectangles() {
        for text in ["", "\r\n\n"] {
            let draft = render(text, None, "blank".into()).unwrap();
            let snapshot = crate::test_snapshot(draft.mapping);
            for selection in [
                Selection::Point { x: 5.0, y: 10.0 },
                Selection::Rect {
                    x: 5.0,
                    y: 10.0,
                    width: 6.0,
                    height: 7.0,
                },
            ] {
                let hit = TextRenderer.resolve(&snapshot, &selection).unwrap();
                assert_eq!(hit.anchor["range"], json!([0, 0]));
            }
        }
    }
}
