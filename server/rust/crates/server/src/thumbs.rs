//! Image work for inlays (wasm-vips replacement): 320 px WebP thumbnails
//! (`generateThumbnail`, server.cjs 4157-4201) and full-size WebP
//! re-encoding for `/api/inlays/compress` (8897-8970).
//!
//! Crates (PORTING.md 1.2): `image` (pure Rust decoders: png, zune-jpeg,
//! gif, image-webp) + `webp` (libwebp via `libwebp-sys`, C, built by `cc` —
//! the only lossy WebP encoder that is widely used; NDK clang builds it).
//! Output bytes differ from vips; the contract is the same format (WebP),
//! the same size rule and a valid image. Everything here is CPU-bound and
//! blocking: call it on the blocking pool.

pub const THUMB_MAX_SIDE: u32 = 320;
pub const THUMB_QUALITY: f32 = 75.0;

/// Thumbnail size like `vips_thumbnail(w = h = 320, size: down)`: fit inside
/// 320×320 keeping the aspect ratio, never upscale; the long side becomes
/// exactly 320 and the short side is rounded (at least 1).
pub fn thumb_dims(w: u32, h: u32) -> (u32, u32) {
    let max = THUMB_MAX_SIDE as f64;
    let shrink = (w as f64 / max).max(h as f64 / max);
    if shrink <= 1.0 {
        return (w, h);
    }
    let fit = |v: u32| ((v as f64 / shrink).round() as u32).clamp(1, THUMB_MAX_SIDE);
    if w >= h {
        (THUMB_MAX_SIDE, fit(h))
    } else {
        (fit(w), THUMB_MAX_SIDE)
    }
}

#[cfg(feature = "images")]
mod imp {
    use super::*;
    use image::{DynamicImage, ImageDecoder, ImageReader};
    use std::io::Cursor;

    /// Decode the first frame, EXIF orientation applied (vips autorotates
    /// thumbnails; for re-encoding it keeps the EXIF tag, which browsers
    /// honour — applying it to the pixels shows the same picture).
    fn decode(src: &[u8]) -> Result<DynamicImage, String> {
        let reader = ImageReader::new(Cursor::new(src)).with_guessed_format().map_err(|e| e.to_string())?;
        let fmt = reader.format().ok_or("unsupported image format")?;
        if !matches!(fmt, image::ImageFormat::Png | image::ImageFormat::Jpeg | image::ImageFormat::Gif | image::ImageFormat::WebP) {
            return Err(format!("unsupported image format {fmt:?}"));
        }
        let mut dec = reader.into_decoder().map_err(|e| e.to_string())?;
        let orientation = dec.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
        let mut img = DynamicImage::from_decoder(dec).map_err(|e| e.to_string())?;
        img.apply_orientation(orientation);
        Ok(img)
    }

    fn encode(img: &DynamicImage, quality: f32) -> Result<Vec<u8>, String> {
        let (w, h) = (img.width(), img.height());
        if w == 0 || h == 0 || w > 16383 || h > 16383 {
            return Err("image too large for WebP".into());
        }
        let out = if img.color().has_alpha() {
            let rgba = img.to_rgba8();
            webp::Encoder::from_rgba(rgba.as_raw(), w, h).encode_simple(false, quality).map_err(|e| format!("webp encode: {e:?}"))?.to_vec()
        } else {
            let rgb = img.to_rgb8();
            webp::Encoder::from_rgb(rgb.as_raw(), w, h).encode_simple(false, quality).map_err(|e| format!("webp encode: {e:?}"))?.to_vec()
        };
        Ok(out)
    }

    pub fn thumbnail_webp(src: &[u8]) -> Result<Vec<u8>, String> {
        let img = decode(src)?;
        let (tw, th) = thumb_dims(img.width(), img.height());
        let small = if (tw, th) == (img.width(), img.height()) {
            img
        } else if img.color().has_alpha() {
            DynamicImage::ImageRgba8(image::imageops::thumbnail(&img.to_rgba8(), tw, th))
        } else {
            DynamicImage::ImageRgb8(image::imageops::thumbnail(&img.to_rgb8(), tw, th))
        };
        encode(&small, THUMB_QUALITY)
    }

    pub fn reencode_webp(src: &[u8], quality: f32) -> Result<Vec<u8>, String> {
        encode(&decode(src)?, quality.clamp(0.0, 100.0))
    }
}

#[cfg(feature = "images")]
pub use imp::{reencode_webp, thumbnail_webp};

#[cfg(not(feature = "images"))]
pub fn thumbnail_webp(_src: &[u8]) -> Result<Vec<u8>, String> {
    Err("image support not built (feature \"images\")".into())
}
#[cfg(not(feature = "images"))]
pub fn reencode_webp(_src: &[u8], _q: f32) -> Result<Vec<u8>, String> {
    Err("image support not built (feature \"images\")".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dims() {
        assert_eq!(thumb_dims(100, 50), (100, 50));
        assert_eq!(thumb_dims(320, 320), (320, 320));
        assert_eq!(thumb_dims(640, 480), (320, 240));
        assert_eq!(thumb_dims(1000, 333), (320, 107));
        assert_eq!(thumb_dims(333, 1000), (107, 320));
        assert_eq!(thumb_dims(5000, 1), (320, 1));
    }
    #[cfg(feature = "images")]
    #[test]
    fn encode_roundtrip() {
        let mut img = image::RgbImage::new(800, 400);
        for (x, y, p) in img.enumerate_pixels_mut() {
            *p = image::Rgb([(x % 256) as u8, (y % 256) as u8, 128]);
        }
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let t = thumbnail_webp(&png).unwrap();
        assert_eq!(&t[0..4], b"RIFF");
        assert_eq!(&t[8..12], b"WEBP");
        let d = image::load_from_memory(&t).unwrap();
        assert_eq!((d.width(), d.height()), (320, 160));
        let full = reencode_webp(&png, 85.0).unwrap();
        let d = image::load_from_memory(&full).unwrap();
        assert_eq!((d.width(), d.height()), (800, 400));
        assert!(thumbnail_webp(b"BM not really").is_err());
    }
}
