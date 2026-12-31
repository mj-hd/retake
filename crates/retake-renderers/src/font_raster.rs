//! Shared OpenType font metrics and grayscale rasterization for PNG renderers.

pub(crate) use swash::scale::ScaleContext;
use swash::{
    scale::{image::Image, Render, Scaler, Source},
    Charmap, FontRef, GlyphMetrics,
};

pub(crate) struct Font<'a>(FontRef<'a>);

impl<'a> Font<'a> {
    pub(crate) fn from_bytes(data: &'a [u8]) -> Option<Self> {
        FontRef::from_index(data, 0).map(Self)
    }

    pub(crate) fn scaled<'s>(&self, context: &'s mut ScaleContext, height: f32) -> ScaledFont<'s>
    where
        'a: 's,
    {
        let metrics = self.0.metrics(&[]);
        let font_height = metrics.ascent + metrics.descent;
        // The renderers specify the ascent-to-descent height, not the em size.
        let ppem = if font_height > 0.0 && metrics.units_per_em > 0 {
            height * f32::from(metrics.units_per_em) / font_height
        } else {
            height
        };
        ScaledFont {
            ascent: metrics.scale(ppem).ascent,
            charmap: self.0.charmap(),
            metrics: self.0.glyph_metrics(&[]).scale(ppem),
            scaler: context.builder(self.0).size(ppem).build(),
        }
    }
}

pub(crate) struct ScaledFont<'a> {
    pub(crate) ascent: f32,
    charmap: Charmap<'a>,
    metrics: GlyphMetrics<'a>,
    scaler: Scaler<'a>,
}

impl ScaledFont<'_> {
    pub(crate) fn advance(&self, ch: char) -> f32 {
        self.metrics.advance_width(self.charmap.map(ch))
    }

    pub(crate) fn bounds(&mut self, ch: char) -> Option<(f32, f32)> {
        let bounds = self.scaler.scale_outline(self.charmap.map(ch))?.bounds();
        Some((
            bounds.max.x.ceil() - bounds.min.x.floor(),
            bounds.max.y.ceil() - bounds.min.y.floor(),
        ))
    }

    pub(crate) fn rasterize(&mut self, ch: char) -> Option<GlyphMask> {
        Render::new(&[Source::Outline])
            .render(&mut self.scaler, self.charmap.map(ch))
            .map(GlyphMask)
    }
}

pub(crate) struct GlyphMask(Image);

impl GlyphMask {
    pub(crate) fn draw_at(&self, x: f32, baseline: f32, mut draw: impl FnMut(i32, i32, f32)) {
        let placement = self.0.placement;
        let width = placement.width as usize;
        if width == 0 {
            return;
        }
        // Swash's placement is relative to the baseline, with Y up.
        let x = x as i32 + placement.left;
        let y = baseline as i32 - placement.top;
        for (row, pixels) in self.0.data.chunks_exact(width).enumerate() {
            for (column, &alpha) in pixels.iter().enumerate() {
                if alpha != 0 {
                    draw(x + column as i32, y + row as i32, f32::from(alpha) / 255.0);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_font_data() {
        assert!(Font::from_bytes(b"not a font").is_none());
    }

    #[test]
    fn scales_and_draws_a_system_font_when_available() {
        let Some(data) = [
            "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/TTF/DejaVuSans.ttf",
        ]
        .into_iter()
        .find_map(|path| std::fs::read(path).ok()) else {
            return;
        };
        let font = Font::from_bytes(&data).unwrap();
        let mut context = ScaleContext::new();
        let mut scaled = font.scaled(&mut context, 24.0);
        assert!(scaled.advance(' ') > 0.0);
        let (width, height) = scaled.bounds('A').unwrap();
        assert!(width > 0.0 && height > 0.0);
        let mut pixels = Vec::new();
        scaled
            .rasterize('A')
            .unwrap()
            .draw_at(10.0, 32.0, |x, y, alpha| pixels.push((x, y, alpha)));
        assert!(!pixels.is_empty());
        assert!(pixels.iter().all(|&(x, y, alpha)| {
            (10..34).contains(&x) && (8..32).contains(&y) && (0.0..=1.0).contains(&alpha)
        }));
    }
}
