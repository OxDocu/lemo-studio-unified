//! Renderer ASS berbasis preset gaya.
//!
//! Tidak mengubah `ass.rs` lama: modul ini menyediakan jalur baru
//! `render_ass_with_preset` untuk mode emphasis dan fitur preset.
//! Semua ukuran preset dalam piksel acuan sisi pendek 1080.

use crate::model::{Group, WordsPerLine};
use crate::preset::{
    Animation, Emphasis, PresetBox, PresetCategory, PresetColors, PresetFont, StylePreset,
};

const POP_START_SCALE: u32 = 85;
const POP_OVERSHOOT_SCALE: u32 = 108;
const POP_UP_MS: u32 = 90;
const POP_TOTAL_MS: u32 = 160;
const POP_MIN_DURATION_MS: u32 = 40;

/// Perataan horizontal caption terhadap titik jangkar posisinya.
///
/// Baris tengah vertikal ASS: kiri = `\an4` (jangkar di tepi kiri teks),
/// tengah = `\an5` (jangkar di tengah teks), kanan = `\an6` (jangkar di
/// tepi kanan teks).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum CaptionAlignment {
    Kiri,
    #[default]
    Tengah,
    Kanan,
}

impl CaptionAlignment {
    /// Parse nama perataan dari UI: "kiri" | "tengah" | "kanan".
    pub fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "kiri" => Ok(Self::Kiri),
            "tengah" => Ok(Self::Tengah),
            "kanan" => Ok(Self::Kanan),
            other => Err(format!(
                "perataan caption harus \"kiri\", \"tengah\", atau \"kanan\", dapat \"{other}\""
            )),
        }
    }

    /// Nilai alignment ASS untuk `\an<n>`.
    pub fn ass_value(self) -> u8 {
        match self {
            Self::Kiri => 4,
            Self::Tengah => 5,
            Self::Kanan => 6,
        }
    }
}

/// Posisi bebas caption sebagai persentase dari PlayRes, beserta perataan
/// terhadap titik jangkar dan skala ukuran font terhadap preset.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CaptionPosition {
    pub x_percent: f64,
    pub y_percent: f64,
    pub alignment: CaptionAlignment,
    /// Skala ukuran font style dalam persen (50..=250); 100 = ukuran preset.
    pub scale_percent: f64,
}

impl Default for CaptionPosition {
    fn default() -> Self {
        Self {
            x_percent: 50.0,
            // 58% = zona aman afiliasi (teks selesai di atas kartu produk).
            y_percent: 58.0,
            alignment: CaptionAlignment::Tengah,
            scale_percent: 100.0,
        }
    }
}

impl CaptionPosition {
    pub fn validate(self) -> Result<(), String> {
        if !self.x_percent.is_finite()
            || !self.y_percent.is_finite()
            || !(0.0..=100.0).contains(&self.x_percent)
            || !(0.0..=100.0).contains(&self.y_percent)
        {
            return Err(
                "posisi caption harus berupa persentase finite dalam rentang 0..=100".into(),
            );
        }
        if !self.scale_percent.is_finite() || !(50.0..=250.0).contains(&self.scale_percent) {
            return Err(format!(
                "skala caption harus 50..=250 persen, dapat {}",
                self.scale_percent
            ));
        }
        Ok(())
    }

    /// Skala aman untuk render: pemanggil seharusnya `validate()` dulu,
    /// tetapi render tidak boleh menghasilkan ukuran font 0/absurd.
    fn effective_scale_percent(self) -> f64 {
        if self.scale_percent.is_finite() {
            self.scale_percent.clamp(50.0, 250.0)
        } else {
            100.0
        }
    }

    fn ass_override(self, geometry: &VideoGeometry) -> String {
        let x = (self.x_percent * f64::from(geometry.width) / 100.0).round() as u32;
        let y = (self.y_percent * f64::from(geometry.height) / 100.0).round() as u32;
        format!("{{\\an{}\\pos({x},{y})}}", self.alignment.ass_value())
    }
}

/// Geometri video sebenarnya (setelah rotasi).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VideoGeometry {
    pub width: u32,
    pub height: u32,
}

impl VideoGeometry {
    /// Skala terhadap acuan sisi pendek 1080.
    pub fn scale(&self) -> f64 {
        f64::from(self.width.min(self.height)) / 1080.0
    }
    pub fn is_portrait(&self) -> bool {
        self.height > self.width
    }
}

/// Opsi tambahan untuk render preset.
#[derive(Debug, Clone)]
pub struct PresetOptions {
    /// Override `words_per_line` dari preset (None = pakai preset).
    pub words_per_line: Option<WordsPerLine>,
    /// Posisi anchor tengah caption; None mempertahankan alignment dan margin preset.
    pub caption_position: Option<CaptionPosition>,
    /// Saklar model caption: false = gaya polos (lihat
    /// [`plain_caption_preset`]), preset terpilih diabaikan gayanya.
    pub use_model: bool,
    /// Saklar animasi teks: id preset animasi (lihat
    /// `text_animation::text_animation_presets`) yang dibakar ke tiap
    /// grup caption; None = tanpa animasi teks.
    pub text_animation: Option<String>,
    /// Animasi kotak di belakang teks: "sorotan-berjalan" |
    /// "kotak-berdenyut" | "sapuan-masuk" | "kotak-memanjang" |
    /// "kotak-diam" / None = kotak model apa adanya.
    pub box_animation: Option<String>,
}

impl Default for PresetOptions {
    fn default() -> Self {
        Self {
            words_per_line: None,
            caption_position: None,
            use_model: true,
            text_animation: None,
            box_animation: None,
        }
    }
}

/// Gaya polos saat saklar model caption mati: Poppins ExtraBold putih
/// outline hitam tipis, tanpa kotak/glow/penekanan, 3 kata per baris.
/// Font-nya termasuk yang dibundel untuk burn-in.
pub fn plain_caption_preset() -> StylePreset {
    StylePreset {
        id: "polos".into(),
        name: "Polos".into(),
        category: PresetCategory::BarisBergaya,
        font: PresetFont {
            family: "Poppins ExtraBold".into(),
            file: "Poppins-ExtraBold.ttf".into(),
            size: 72,
            bold: false,
            italic: false,
            uppercase: false,
            letter_spacing: 0,
        },
        colors: PresetColors {
            text: "#FFFFFF".into(),
            highlight: "#FFD400".into(),
            outline: "#000000".into(),
            shadow: "#000000A0".into(),
        },
        outline: 6,
        shadow: 2,
        blur: 0,
        box_: None::<PresetBox>,
        glow: None,
        emphasis: Emphasis::None,
        emphasis_scale: None,
        animation: Animation::None,
        words_per_line: 3,
        alignment: 2,
        margin_v: 700,
        margin_lr: 160,
    }
}

/// Karakter teks yang harus di-escape di ASS.
fn escape_text(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('{', "\\{")
        .replace('}', "\\}")
        .replace('\n', "\\N")
}

/// Konversi "#RRGGBB" / "#RRGGBBAA" ke `&HAABBGGRR&`.
/// Alpha ASS terbalik: input AA (0=transparan..FF=opak) → ASS AA (00=opak..FF=transparan).
pub fn ass_color_from_hex(hex: &str) -> Result<String, String> {
    let h = hex.strip_prefix('#').unwrap_or(hex);
    let (rgb, aa) = match h.len() {
        6 => (h, "FF"),
        8 => (&h[..6], &h[6..]),
        _ => return Err(format!("warna tidak valid: {hex}")),
    };
    let r = u8::from_str_radix(&rgb[0..2], 16).map_err(|_| format!("warna tidak valid: {hex}"))?;
    let g = u8::from_str_radix(&rgb[2..4], 16).map_err(|_| format!("warna tidak valid: {hex}"))?;
    let b = u8::from_str_radix(&rgb[4..6], 16).map_err(|_| format!("warna tidak valid: {hex}"))?;
    let a_in = u8::from_str_radix(aa, 16).map_err(|_| format!("warna tidak valid: {hex}"))?;
    let a_ass = 255 - a_in;
    Ok(format!("&H{a_ass:02X}{b:02X}{g:02X}{r:02X}&"))
}

/// Format timestamp ASS `H:MM:SS.cc`.
fn timestamp(ms: u32) -> String {
    let cs = ms / 10;
    let h = cs / 360_000;
    let m = (cs % 360_000) / 6_000;
    let s = (cs % 6_000) / 100;
    let centi = cs % 100;
    format!("{h}:{m:02}:{s:02}.{centi:02}")
}

fn pop_tags(preset: &StylePreset, group: &Group, start_ms: u32, end_ms: u32) -> String {
    let duration_ms = end_ms.saturating_sub(start_ms);
    if preset.animation != Animation::Pop
        || group.words.len() != 1
        || preset.emphasis == Emphasis::ScaleActive
        || duration_ms < POP_MIN_DURATION_MS
    {
        return String::new();
    }

    let total_ms = duration_ms.min(POP_TOTAL_MS);
    let up_ms =
        (f64::from(total_ms) * f64::from(POP_UP_MS) / f64::from(POP_TOTAL_MS)).round() as u32;
    format!(
        "{{\\fscx{POP_START_SCALE}\\fscy{POP_START_SCALE}\\t(0,{up_ms},\\fscx{POP_OVERSHOOT_SCALE}\\fscy{POP_OVERSHOOT_SCALE})\\t({up_ms},{total_ms},\\fscx100\\fscy100)}}"
    )
}

/// Bangun teks satu grup dengan seluruh kata, kata ke-`active` diberi override.
fn build_group_text(preset: &StylePreset, group: &Group, active: Option<usize>) -> String {
    let mut out = String::new();
    for (i, w) in group.words.iter().enumerate() {
        if i > 0 {
            out.push(' ');
        }
        let text = if preset.font.uppercase {
            w.text.to_uppercase()
        } else {
            w.text.clone()
        };
        let text = escape_text(&text);
        match active {
            Some(a) if a == i => {
                let mut tags = String::new();
                match preset.emphasis {
                    Emphasis::ColorActive => {
                        let c = ass_color_from_hex(&preset.colors.highlight).unwrap_or_default();
                        tags.push_str(&format!("\\c{c}"));
                    }
                    Emphasis::UnderlineActive => {
                        let c = ass_color_from_hex(&preset.colors.highlight).unwrap_or_default();
                        tags.push_str(&format!("\\c{c}\\u1"));
                    }
                    Emphasis::ScaleActive => {
                        let c = ass_color_from_hex(&preset.colors.highlight).unwrap_or_default();
                        let s = preset.emphasis_scale.unwrap_or(100);
                        tags.push_str(&format!("\\c{c}\\fscx{s}\\fscy{s}"));
                    }
                    _ => {}
                }
                out.push_str(&format!("{{{tags}}}{text}"));
            }
            _ => out.push_str(&text),
        }
    }
    out
}

/// Gaya global dari preset (dipakai di baris Style).
/// `font_scale_percent` mengalikan ukuran font preset (100 = apa adanya);
/// outline/shadow/margin tetap mengikuti skala geometri saja.
/// Rasio ukuran glyph ASS terhadap CSS pada Fontsize yang sama.
/// libass menskala font menurut metrik garis font, jadi Fontsize 58
/// Poppins ExtraBold hanya setinggi cap ~26px di render sedangkan
/// pratinjau CSS 58px cap-nya ~42px — hasil MP4 jauh lebih kecil
/// dari pratinjau. Fontsize ASS dibagi faktor ini supaya glyph
/// render sama besar dengan pratinjau yang dilihat pengguna.
/// Dikalibrasi dari frame burn nyata per keluarga font.
fn ass_glyph_scale(family: &str) -> f64 {
    match family {
        "Anton" => 0.87,
        "Bangers" => 0.84,
        _ => 0.61,
    }
}

fn build_style_line(
    preset: &StylePreset,
    geom: &VideoGeometry,
    font_scale_percent: f64,
    text_animation: Option<&str>,
) -> String {
    let scale = geom.scale();
    let font_size = (f64::from(preset.font.size) * scale * font_scale_percent / 100.0
        / ass_glyph_scale(&preset.font.family))
    .round() as u32;
    let font_size = font_size.max(1);
    let outline = (f64::from(preset.outline) * scale).round() as u32;
    let shadow = (f64::from(preset.shadow) * scale).round() as u32;
    let margin_v = if geom.is_portrait() {
        (f64::from(preset.margin_v) * scale).round() as u32
    } else {
        (f64::from(geom.height) * 0.08).round() as u32
    };
    let margin_lr = (f64::from(preset.margin_lr) * scale).round() as u32;
    // Sorot Kata (karaoke \kf) mengisi dari SecondaryColour ke
    // PrimaryColour: kata tersorot = warna highlight model, belum
    // tersorot = warna teks model.
    let (primary, secondary) = if text_animation == Some("highlight-kata") {
        (
            ass_color_from_hex(&preset.colors.highlight).unwrap_or("&H0000D4FF&".into()),
            ass_color_from_hex(&preset.colors.text).unwrap_or("&H00FFFFFF&".into()),
        )
    } else {
        let primary = ass_color_from_hex(&preset.colors.text).unwrap_or("&H00FFFFFF&".into());
        let secondary = primary.clone();
        (primary, secondary)
    };
    let (border_style, outline_color, outline_thickness) = if let Some(b) = &preset.box_ {
        let c = ass_color_from_hex(&b.color).unwrap_or("&H00000000&".into());
        (3u32, c, (f64::from(b.padding) * scale).round() as u32)
    } else {
        let c = ass_color_from_hex(&preset.colors.outline).unwrap_or("&H00000000&".into());
        (1u32, c, outline)
    };
    let back = ass_color_from_hex(&preset.colors.shadow).unwrap_or("&H80000000&".into());
    let bold = if preset.font.bold { -1 } else { 0 };
    let italic = if preset.font.italic { -1 } else { 0 };
    let spacing = (f64::from(preset.font.letter_spacing) * scale).round() as i32;
    format!(
        "Style: Default,{},{},{},{},{},{},{bold},{italic},0,0,100,100,{spacing},0,{border_style},{outline_thickness},{shadow},{},{},{},{},1",
        preset.font.family,
        font_size,
        primary,
        secondary,
        outline_color,
        back,
        preset.alignment,
        margin_lr,
        margin_lr,
        margin_v
    )
}

fn box_vertical_padding_override(preset: &StylePreset, geom: &VideoGeometry) -> String {
    preset
        .box_
        .as_ref()
        .and_then(|box_| box_.padding_vertical)
        .map(|padding| {
            let scaled_padding = (f64::from(padding) * geom.scale()).round() as u32;
            format!("{{\\ybord{scaled_padding}}}")
        })
        .unwrap_or_default()
}

/// Render ASS lengkap berdasarkan preset.
///
/// Saklar di [`PresetOptions`]: `use_model=false` memakai gaya polos,
/// `text_animation=Some(id)` membakar animasi teks ke tiap grup caption
/// (gaya model tetap dipakai). Animasi yang mengubah teks bertahap
/// (mesin tik, muncul per kata, kinetik, sorot kata) dirender per grup
/// utuh sehingga penekanan kata aktif model tidak ikut pada animasi itu;
/// animasi gerak lain diterapkan pada kemunculan grup.
pub fn render_ass_with_preset(
    groups: &[Group],
    preset: &StylePreset,
    geometry: VideoGeometry,
    options: &PresetOptions,
) -> String {
    let plain;
    let preset = if options.use_model {
        preset
    } else {
        plain = plain_caption_preset();
        &plain
    };
    let animation = options.text_animation.as_deref();
    let box_animation = options
        .box_animation
        .as_deref()
        .filter(|id| *id != "kotak-diam");
    // Kotak hidup digambar sebagai layer persegi terpisah di belakang
    // teks, jadi kotak BorderStyle bawaan model dimatikan agar tidak
    // dobel. Pengecualian: Kotak Memanjang + Mesin Tik pada model
    // berkotak sudah memanjang sendiri mengikuti ketikan.
    let box_rect_opaque = preset.box_.is_some();
    let box_rect_color = preset
        .box_
        .as_ref()
        .map(|b| b.color.clone())
        .or_else(|| preset.glow.as_ref().map(|g| g.color.clone()))
        .unwrap_or_else(|| preset.colors.highlight.clone());
    let box_self_elongates =
        box_animation == Some("kotak-memanjang") && animation == Some("typewriter") && preset.box_.is_some();
    let boxless;
    let preset = if box_animation.is_some() && !box_self_elongates && preset.box_.is_some() {
        boxless = {
            let mut clone = preset.clone();
            clone.box_ = None;
            // Outline model berkotak biasanya sewarna kotak; tanpa
            // BorderStyle ia jadi blob di sekeliling huruf.
            clone.outline = 0;
            clone
        };
        &boxless
    } else {
        preset
    };
    let per_line = options.words_per_line.or(preset.words_per_line_enum().ok());

    let regrouped: Vec<Group> = match per_line {
        Some(WordsPerLine::Sentence) => groups.to_vec(),
        Some(per_line) => groups
            .iter()
            .flat_map(|g| g.words.iter().cloned())
            .collect::<Vec<_>>()
            .chunks(per_line.get())
            .map(|chunk| Group {
                words: chunk.to_vec(),
            })
            .collect(),
        None => Vec::new(),
    };

    let mut out = String::new();
    out.push_str("[Script Info]\n");
    out.push_str("; Script generated by Caption Maker (preset)\n");
    out.push_str("ScriptType: v4.00+\n");
    out.push_str(&format!("PlayResX: {}\n", geometry.width));
    out.push_str(&format!("PlayResY: {}\n", geometry.height));
    out.push_str("WrapStyle: 0\n");
    out.push_str("ScaledBorderAndShadow: yes\n\n");
    out.push_str("[V4+ Styles]\n");
    out.push_str("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n");
    let font_scale_percent = options
        .caption_position
        .map(|position| position.effective_scale_percent())
        .unwrap_or(100.0);
    out.push_str(&build_style_line(
        preset,
        &geometry,
        font_scale_percent,
        animation,
    ));
    out.push('\n');
    out.push_str("\n[Events]\n");
    out.push_str(
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );

    let anchor = caption_anchor(preset, &geometry, options, font_scale_percent);
    let box_vertical_padding = box_vertical_padding_override(preset, &geometry);
    let ctx = CaptionAnimCtx {
        preset,
        geometry: &geometry,
        anchor,
        font_scale_percent,
        box_vertical_padding: &box_vertical_padding,
        static_prefix: options
            .caption_position
            .map(|position| position.ass_override(&geometry))
            .unwrap_or_default(),
        box_animation,
        text_animation: animation,
        box_rect_color: &box_rect_color,
        box_self_elongates,
        box_rect_opaque,
    };

    for group in &regrouped {
        if group.words.is_empty() {
            continue;
        }
        render_box_animation(&mut out, group, &ctx);
        // Animasi teks bertahap: satu grup utuh, teks berubah per langkah.
        if let Some(id) = animation {
            if matches!(id, "typewriter" | "word-by-word" | "kinetik" | "highlight-kata") {
                render_group_text_animation(&mut out, id, group, &ctx);
                continue;
            }
        }
        match preset.emphasis {
            Emphasis::None | Emphasis::Fill => {
                let text = match preset.emphasis {
                    Emphasis::Fill => build_fill_text(preset, group, &geometry),
                    _ => build_group_text(preset, group, None),
                };
                render_caption_event(
                    &mut out,
                    group,
                    group.start_ms(),
                    group.end_ms(),
                    &text,
                    animation,
                    &ctx,
                );
            }
            Emphasis::ColorActive | Emphasis::UnderlineActive | Emphasis::ScaleActive => {
                for (i, _) in group.words.iter().enumerate() {
                    let start = group.words[i].start_ms;
                    let end = if i + 1 < group.words.len() {
                        group.words[i + 1].start_ms
                    } else {
                        group.words.last().unwrap().end_ms
                    };
                    let text = build_group_text(preset, group, Some(i));
                    // Animasi gerak hanya pada kemunculan grup (kata
                    // pertama); kata berikutnya diam di posisi akhir.
                    let event_animation = if i == 0 { animation } else { None };
                    render_caption_event(&mut out, group, start, end, &text, event_animation, &ctx);
                }
            }
        }
    }
    out
}

/// Titik jangkar caption (piksel PlayRes + alignment ASS) untuk animasi.
/// Dengan posisi bebas mengikuti pilihan pengguna persis; tanpa posisi
/// bebas, tengah horizontal dan tengah vertikal teks di atas margin preset.
fn caption_anchor(
    preset: &StylePreset,
    geometry: &VideoGeometry,
    options: &PresetOptions,
    font_scale_percent: f64,
) -> (i64, i64, u8) {
    if let Some(position) = options.caption_position {
        let x = (position.x_percent * f64::from(geometry.width) / 100.0).round() as i64;
        let y = (position.y_percent * f64::from(geometry.height) / 100.0).round() as i64;
        return (x, y, position.alignment.ass_value());
    }
    let font_size = f64::from(preset.font.size) * geometry.scale() * font_scale_percent / 100.0;
    let margin_v = if geometry.is_portrait() {
        f64::from(preset.margin_v) * geometry.scale()
    } else {
        f64::from(geometry.height) * 0.08
    };
    let x = i64::from(geometry.width) / 2;
    let y = (f64::from(geometry.height) - margin_v - font_size / 2.0).round() as i64;
    (x, y, 5)
}

struct CaptionAnimCtx<'a> {
    preset: &'a StylePreset,
    geometry: &'a VideoGeometry,
    anchor: (i64, i64, u8),
    font_scale_percent: f64,
    box_vertical_padding: &'a str,
    /// Prefix posisi statis (kosong bila memakai margin preset).
    static_prefix: String,
    box_animation: Option<&'a str>,
    text_animation: Option<&'a str>,
    box_rect_color: &'a str,
    box_self_elongates: bool,
    box_rect_opaque: bool,
}

impl CaptionAnimCtx<'_> {
    fn font_size_px(&self) -> f64 {
        f64::from(self.preset.font.size) * self.geometry.scale() * self.font_scale_percent
            / 100.0
    }

    fn dialogue(&self, out: &mut String, layer: u32, start: u32, end: u32, body: &str) {
        if end <= start {
            return;
        }
        out.push_str(&format!(
            "Dialogue: {layer},{},{},Default,,0,0,0,,{body}\n",
            timestamp(start),
            timestamp(end)
        ));
    }

    /// Layer glow model (bila ada) dengan prefix yang sama agar ikut bergerak.
    fn glow(&self, out: &mut String, start: u32, end: u32, prefix: &str, group: &Group) {
        let Some(g) = &self.preset.glow else { return };
        let c = ass_color_from_hex(&g.color).unwrap_or("&H00000000&".into());
        let r = (f64::from(g.radius) * self.geometry.scale()).round() as u32;
        let text = build_group_text(self.preset, group, None);
        let body = format!(
            "{prefix}{{\\bord{r}\\blur{r}\\c{c}\\3c{c}}}{}{text}",
            self.box_vertical_padding
        );
        self.dialogue(out, 0, start, end, &body);
    }
}

/// Satu event caption (satu grup / satu kata aktif) dengan animasi gerak
/// opsional. Tanpa animasi perilakunya sama seperti sebelumnya, termasuk
/// pop bawaan preset kata-per-kata.
fn render_caption_event(
    out: &mut String,
    group: &Group,
    start: u32,
    end: u32,
    text: &str,
    animation: Option<&str>,
    ctx: &CaptionAnimCtx,
) {
    let duration = end.saturating_sub(start);
    let Some(id) = animation else {
        let pop = pop_tags(ctx.preset, group, start, end);
        let prefix = format!("{pop}{}", ctx.static_prefix);
        ctx.glow(out, start, end, &prefix, group);
        let body = format!("{prefix}{}{text}", ctx.box_vertical_padding);
        ctx.dialogue(out, 1, start, end, &body);
        return;
    };
    for (offset_start, offset_end, prefix) in animation_prefixes(id, duration, ctx) {
        let seg_start = start + offset_start;
        let seg_end = start + offset_end;
        ctx.glow(out, seg_start, seg_end, &prefix, group);
        let body = format!("{prefix}{}{text}", ctx.box_vertical_padding);
        ctx.dialogue(out, 1, seg_start, seg_end, &body);
    }
    if id == "underline-grow" {
        render_underline_event(out, group, start, end, ctx);
    }
}

/// Prefix tag animasi gerak sebagai segmen (offset mulai, offset selesai,
/// prefix) relatif ke awal event. Kebanyakan satu segmen; Memantul
/// dirangkai beberapa `\move` karena ASS hanya mendukung satu per event.
/// Durasi intro dibatasi 45% durasi event agar caption pendek tetap
/// sempat terbaca diam.
fn animation_prefixes(id: &str, duration: u32, ctx: &CaptionAnimCtx) -> Vec<(u32, u32, String)> {
    let (x, y, an) = ctx.anchor;
    let intro = ((duration as f64 * 0.45) as u32).clamp(50, 600).min(duration.max(50));
    let single = |tags: String| vec![(0, duration, tags)];
    match id {
        "pop" => {
            let up = intro * 9 / 16;
            single(format!(
                "{{\\an{an}\\pos({x},{y})\\fscx40\\fscy40\\t(0,{up},0.6,\\fscx112\\fscy112)\\t({up},{intro},\\fscx100\\fscy100)}}"
            ))
        }
        "zoom-in" => single(format!(
            "{{\\an{an}\\pos({x},{y})\\fscx10\\fscy10\\alpha&HFF&\\t(0,{intro},0.7,\\fscx100\\fscy100\\alpha&H00&)}}"
        )),
        "fade" => single(format!("{{\\an{an}\\pos({x},{y})\\fad({intro},0)}}")),
        "slide-up" => {
            let offset = (f64::from(ctx.geometry.height) * 0.08).round() as i64;
            single(format!(
                "{{\\an{an}\\move({x},{},{x},{y},0,{intro})\\fad({intro},0)}}",
                y + offset
            ))
        }
        "slide-left" | "slide-right" => {
            let offset = (f64::from(ctx.geometry.width) * 0.25).round() as i64;
            let x_from = if id == "slide-left" { x - offset } else { x + offset };
            single(format!(
                "{{\\an{an}\\move({x_from},{y},{x},{y},0,{intro})\\fad({intro},0)}}"
            ))
        }
        "drop-down" => {
            let offset = (f64::from(ctx.geometry.height) * 0.22).round() as i64;
            single(format!(
                "{{\\an{an}\\move({x},{},{x},{y},0,{intro})\\fad({intro},0)}}",
                y - offset
            ))
        }
        "bounce" => {
            let drop = (f64::from(ctx.geometry.height) * 0.09).round() as i64;
            // (fraksi intro, y awal, y akhir) per segmen pantulan.
            let segments: [(u32, i64, i64); 5] = [
                (40, y - drop, y),
                (25, y, y - drop / 3),
                (20, y - drop / 3, y),
                (15, y, y - drop / 8),
                (0, y - drop / 8, y),
            ];
            let settle = (intro / 8).max(20);
            let mut out = Vec::new();
            let mut cursor = 0u32;
            for (index, (percent, y_from, y_to)) in segments.iter().enumerate() {
                let seg = if index + 1 == segments.len() {
                    settle
                } else {
                    (intro * percent / 100).max(20)
                };
                let seg_end = if index + 1 == segments.len() {
                    duration
                } else {
                    (cursor + seg).min(duration)
                };
                if seg_end > cursor {
                    out.push((
                        cursor,
                        seg_end,
                        format!("{{\\an{an}\\move({x},{y_from},{x},{y_to},0,{seg})}}"),
                    ));
                }
                cursor = seg_end;
                if cursor >= duration {
                    break;
                }
            }
            if out.is_empty() {
                single(format!("{{\\an{an}\\pos({x},{y})}}"))
            } else {
                out
            }
        }
        "wiggle" => {
            let swing = 140u32;
            let swings = ((duration * 3 / 5) / swing).clamp(2, 8);
            let mut tags = format!("{{\\an{an}\\pos({x},{y})\\frz-4");
            for index in 0..swings {
                let from = index * swing;
                let to = from + swing;
                let amplitude = 4.0 * (1.0 - f64::from(index) / f64::from(swings + 1));
                let angle = if index % 2 == 0 { amplitude } else { -amplitude };
                tags.push_str(&format!("\\t({from},{to},\\frz{angle:.1})"));
            }
            let settle_from = swings * swing;
            tags.push_str(&format!("\\t({settle_from},{},\\frz0)}}", settle_from + swing));
            single(tags)
        }
        "pulse" => {
            let beat = 420u32;
            let beats = ((duration.saturating_sub(120)) / beat).clamp(1, 10);
            let mut tags = format!("{{\\an{an}\\pos({x},{y})\\fscx100\\fscy100");
            for index in 0..beats {
                let from = index * beat;
                let peak = from + beat / 2;
                let to = from + beat;
                tags.push_str(&format!(
                    "\\t({from},{peak},\\fscx114\\fscy114)\\t({peak},{to},\\fscx100\\fscy100)"
                ));
            }
            tags.push('}');
            single(tags)
        }
        // underline-grow: teksnya sendiri fade masuk; garisnya event gambar.
        "underline-grow" => single(format!("{{\\an{an}\\pos({x},{y})\\fad({intro},0)}}")),
        // Id tidak dikenal: diam di posisi jangkar (validasi id di pemanggil).
        _ => single(format!("{{\\an{an}\\pos({x},{y})}}")),
    }
}

/// Garis kuning tumbuh di bawah teks grup (event gambar layer 2).
/// Lebar teks diperkirakan dari karakter (libass tidak melaporkan lebar
/// render); dibatasi margin kanvas.
fn render_underline_event(
    out: &mut String,
    group: &Group,
    start: u32,
    end: u32,
    ctx: &CaptionAnimCtx,
) {
    let (x, y, an) = ctx.anchor;
    let font_size = ctx.font_size_px();
    let text: String = group
        .words
        .iter()
        .map(|word| {
            if ctx.preset.font.uppercase {
                word.text.to_uppercase()
            } else {
                word.text.clone()
            }
        })
        .collect::<Vec<_>>()
        .join(" ");
    let estimate_em: f64 = text
        .chars()
        .map(|c| match c {
            ' ' => 0.18,
            c if c.is_ascii_digit() => 0.38,
            c if c.is_uppercase() => 0.45,
            c if c.is_alphabetic() => 0.30,
            _ => 0.20,
        })
        .sum();
    let max_width = f64::from(ctx.geometry.width) - 80.0;
    let width = (estimate_em * font_size).clamp(60.0, max_width.max(60.0));
    let height = (font_size * 0.14).clamp(5.0, 24.0);
    let left = match an {
        4 => x as f64,
        6 => x as f64 - width,
        _ => x as f64 - width / 2.0,
    };
    let top = y as f64 + font_size * 0.62;
    let grow = ((end - start) / 2).clamp(80, 700);
    let body = format!(
        "{{\\an7\\pos({left:.0},{top:.0})\\p1\\bord0\\shad0\\1c&H0000D4FF&\\alpha&H00&\
         \\clip({left:.0},{top:.0},{left:.0},{:.0})\
         \\t(0,{grow},\\clip({left:.0},{top:.0},{:.0},{:.0}))}}\
         m 0 0 l {width:.0} 0 l {width:.0} {height:.0} l 0 {height:.0}{{\\p0}}",
        top + height,
        left + width,
        top + height
    );
    ctx.dialogue(out, 2, start, end, &body);
}

/// Animasi teks bertahap per grup utuh: mesin tik, muncul per kata,
/// kinetik, sorot kata. Gaya model (font/warna/kotak/huruf besar) tetap
/// dipakai; penekanan kata aktif model tidak ikut pada animasi ini.
fn render_group_text_animation(
    out: &mut String,
    id: &str,
    group: &Group,
    ctx: &CaptionAnimCtx,
) {
    let (x, y, an) = ctx.anchor;
    let start = group.start_ms();
    let end = group.end_ms();
    let duration = end.saturating_sub(start).max(1);
    let words: Vec<String> = group
        .words
        .iter()
        .map(|word| {
            if ctx.preset.font.uppercase {
                word.text.to_uppercase()
            } else {
                word.text.clone()
            }
        })
        .collect();
    let prefix = format!("{{\\an{an}\\pos({x},{y})}}");
    let body = |text: &str| format!("{prefix}{}{text}", ctx.box_vertical_padding);

    match id {
        "typewriter" => {
            // Ketik selama 65% durasi grup; grup 1 kata = ketik per kata
            // mengikuti timing kata itu, sisanya kata utuh ditahan.
            let full = words.join(" ");
            let chars: Vec<char> = full.chars().collect();
            let typing = (duration * 65 / 100).max(50).min(duration);
            let steps = chars
                .len()
                .min(60)
                .min((typing / 20).max(1) as usize)
                .max(1);
            let step_ms = (typing / steps as u32).max(1);
            let mut cursor = start;
            for step in 1..=steps {
                let shown = (chars.len() * step).div_ceil(steps);
                let partial: String = chars[..shown].iter().collect();
                let is_last = step == steps;
                let seg_end = if is_last { end } else { (cursor + step_ms).min(end) };
                let text = if is_last {
                    escape_text(&partial)
                } else {
                    format!("{}|", escape_text(&partial))
                };
                ctx.glow(out, cursor, seg_end, &prefix, group);
                ctx.dialogue(out, 1, cursor, seg_end, &body(&text));
                cursor = seg_end;
                if cursor >= end {
                    break;
                }
            }
        }
        "word-by-word" | "kinetik" => {
            // Kata bertambah mengikuti waktu mulai kata aslinya.
            let highlight =
                ass_color_from_hex(&ctx.preset.colors.highlight).unwrap_or("&H0000D4FF&".into());
            let text_color =
                ass_color_from_hex(&ctx.preset.colors.text).unwrap_or("&H00FFFFFF&".into());
            for index in 0..words.len() {
                let seg_start = group.words[index].start_ms.max(start);
                let seg_end = if index + 1 < words.len() {
                    group.words[index + 1].start_ms
                } else {
                    end
                };
                if seg_end <= seg_start {
                    continue;
                }
                let mut shown = escape_text(&words[..index].join(" "));
                if index > 0 {
                    shown.push(' ');
                }
                if id == "kinetik" {
                    shown.push_str(&format!(
                        "{{\\1c{highlight}}}{}{{\\1c{text_color}}}",
                        escape_text(&words[index])
                    ));
                    let pop = ((seg_end - seg_start) as f64 * 0.6) as u32;
                    let pop = pop.clamp(40, 220);
                    let kinetik_prefix = format!(
                        "{{\\an{an}\\pos({x},{y})\\fscx82\\fscy82\\t(0,{pop},0.55,\\fscx108\\fscy108)\\t({pop},{},\\fscx100\\fscy100)}}",
                        pop + 120
                    );
                    let text = format!("{kinetik_prefix}{}{shown}", ctx.box_vertical_padding);
                    ctx.dialogue(out, 1, seg_start, seg_end, &text);
                } else {
                    shown.push_str(&escape_text(&words[index]));
                    ctx.glow(out, seg_start, seg_end, &prefix, group);
                    ctx.dialogue(out, 1, seg_start, seg_end, &body(&shown));
                }
            }
        }
        "highlight-kata" => {
            // Karaoke \kf mengikuti timing kata asli (jeda antar kata = \k).
            let mut text = String::new();
            let mut cumulative_cs = 0_i64;
            let group_start = i64::from(start);
            for (index, word) in group.words.iter().enumerate() {
                let gap_cs = (i64::from(word.start_ms) - group_start).max(0) / 10 - cumulative_cs;
                if gap_cs > 0 {
                    text.push_str(&format!("{{\\k{gap_cs}}}"));
                    cumulative_cs += gap_cs;
                }
                let end_cs = (i64::from(word.end_ms) - group_start).max(0) / 10;
                let word_cs = (end_cs - cumulative_cs).max(1);
                if index > 0 {
                    text.push(' ');
                }
                text.push_str(&format!("{{\\kf{word_cs}}}{}", escape_text(&words[index])));
                cumulative_cs += word_cs;
            }
            ctx.dialogue(out, 1, start, end, &body(&text));
        }
        _ => unreachable!("animasi bertahap tidak dikenal"),
    }
}


/// Perkiraan lebar teks dalam em (libass tidak melaporkan lebar render).
/// Faktor per keluarga font dibundel; cukup untuk kotak latar, bukan
/// untuk tata letak presisi.
fn estimate_text_em(preset: &StylePreset, text: &str) -> f64 {
    // Faktor dikalibrasi dari metrik font bundel: advance asli
    // "di rumah" Poppins ExtraBold 4,745em vs estimasi karakter
    // 3,51em; Anton "DI RUMAH" 3,568em vs 3,61em; Bangers 3,194em.
    let family_factor = match preset.font.family.as_str() {
        "Anton" => 1.0,
        "Bangers" => 0.885,
        "Poppins" => 1.24,
        _ => 1.35,
    };
    let em: f64 = text
        .chars()
        .map(|c| match c {
            ' ' => 0.25,
            'i' | 'l' | 'j' | 'I' | '.' | ',' | '\'' | '|' | '!' => 0.28,
            'm' | 'w' | 'M' | 'W' => 0.78,
            c if c.is_ascii_digit() => 0.55,
            c if c.is_uppercase() => 0.46,
            c if c.is_alphabetic() => 0.44,
            _ => 0.38,
        })
        .sum();
    em * family_factor
}

fn group_display_words(preset: &StylePreset, group: &Group) -> Vec<String> {
    group
        .words
        .iter()
        .map(|word| {
            if preset.font.uppercase {
                word.text.to_uppercase()
            } else {
                word.text.clone()
            }
        })
        .collect()
}


/// Tag agar persegi kotak mengikuti transform animasi teks yang sama
/// (pop membesar, geser, memudar, berputar) terhadap jangkar caption.
/// Tanpa ini kotak tampil ukuran penuh sementara teks masih 40% di
/// awal pop, sehingga hasil render tidak sama dengan pratinjau.
/// Hasil mengikuti animasi teks: tag tambahan, geser awal untuk
/// \\move, dan keyframe skala (offset dari awal grup, skala, accel).
/// Skala gambar ASS berpusat di \\pos (\\org diabaikan libass untuk
/// gambar), jadi pemanggil memecah event per fase skala dan menggeser
/// posisi persegi mengikuti jangkar caption.
struct BoxFollow {
    tags: String,
    move_from: Option<(i64, i64, u32)>,
    scale: Option<(f64, Vec<(u32, f64, Option<&'static str>)>)>,
}

impl BoxFollow {
    fn none() -> Self {
        Self { tags: String::new(), move_from: None, scale: None }
    }
    fn tags(tags: String) -> Self {
        Self { tags, move_from: None, scale: None }
    }
}

fn box_follow_tags(
    ctx: &CaptionAnimCtx,
    group: &Group,
    seg_start: u32,
    seg_end: u32,
) -> BoxFollow {
    let (x, y, _an) = ctx.anchor;
    let start = group.start_ms();
    let duration = group.end_ms().saturating_sub(start).max(1);
    let offset = seg_start.saturating_sub(start);
    let intro = ((duration as f64 * 0.45) as u32).clamp(50, 600).min(duration.max(50));
    let org = format!("\\org({x},{y})");
    let scale_follow = |initial: f64, keys: Vec<(u32, f64, Option<&'static str>)>| -> BoxFollow {
        BoxFollow { tags: String::new(), move_from: None, scale: Some((initial, keys)) }
    };
    let pop_scale_at = |elapsed: u32| -> f64 {
        let up = intro * 9 / 16;
        if elapsed < up {
            0.4 + 0.72 * (f64::from(elapsed) / f64::from(up.max(1))).powf(0.6)
        } else if elapsed < intro {
            1.12 - 0.12 * f64::from(elapsed - up) / f64::from((intro - up).max(1))
        } else {
            1.0
        }
    };
    match ctx.text_animation {
        Some("pop") => {
            if offset >= intro {
                return BoxFollow::none();
            }
            let up = intro * 9 / 16;
            let mut keys = Vec::new();
            if offset < up {
                keys.push((up, 1.12, Some("0.6")));
            }
            keys.push((intro, 1.0, None));
            scale_follow(pop_scale_at(offset), keys)
        }
        Some("zoom-in") => {
            if offset >= intro {
                return BoxFollow::none();
            }
            let t = (f64::from(offset) / f64::from(intro)).powf(0.7);
            let initial = 0.1 + 0.9 * t;
            let alpha = (255.0 * (1.0 - t)).round() as u32;
            let mut follow = scale_follow(initial, vec![(intro, 1.0, Some("0.7"))]);
            follow.tags = format!(
                "\\alpha&H{alpha:02X}&\\t(0,{},0.7,\\alpha&H00&)",
                intro - offset
            );
            follow
        }
        Some("fade") | Some("underline-grow") => {
            if offset >= intro {
                BoxFollow::none()
            } else {
                BoxFollow::tags(format!("\\fad({},0)", intro - offset))
            }
        }
        Some("slide-up") | Some("slide-left") | Some("slide-right") | Some("drop-down") => {
            if offset >= intro {
                return BoxFollow::none();
            }
            let progress = f64::from(offset) / f64::from(intro);
            let (dx, dy) = match ctx.text_animation {
                Some("slide-up") => (
                    0,
                    (f64::from(ctx.geometry.height) * 0.08 * (1.0 - progress)).round() as i64,
                ),
                Some("slide-left") => (
                    -(f64::from(ctx.geometry.width) * 0.25 * (1.0 - progress)).round() as i64,
                    0,
                ),
                Some("slide-right") => (
                    (f64::from(ctx.geometry.width) * 0.25 * (1.0 - progress)).round() as i64,
                    0,
                ),
                _ => (
                    0,
                    -(f64::from(ctx.geometry.height) * 0.22 * (1.0 - progress)).round() as i64,
                ),
            };
            BoxFollow {
                tags: format!("\\fad({},0)", intro - offset),
                move_from: Some((dx, dy, intro - offset)),
                scale: None,
            }
        }
        Some("bounce") => {
            let drop = (f64::from(ctx.geometry.height) * 0.09).round() as i64;
            let segments: [(u32, i64, i64); 5] = [
                (40, -drop, 0),
                (25, 0, -drop / 3),
                (20, -drop / 3, 0),
                (15, 0, -drop / 8),
                (0, -drop / 8, 0),
            ];
            let settle = (intro / 8).max(20);
            let mut cursor = 0u32;
            for (index, (percent, y_from, y_to)) in segments.iter().enumerate() {
                let seg = if index + 1 == segments.len() {
                    settle
                } else {
                    (intro * percent / 100).max(20)
                };
                if offset < cursor + seg {
                    let t = f64::from(offset - cursor) / f64::from(seg);
                    let dy = (*y_from as f64 + (*y_to - *y_from) as f64 * t).round() as i64;
                    let remaining = (cursor + seg - offset).min(seg_end - seg_start);
                    // \\move berakhir di posisi akhir segmen pantulan;
                    // event kotak berikutnya melanjutkan segmen sesudahnya.
                    return BoxFollow { tags: String::new(), move_from: Some((0, dy, remaining)), scale: None };
                }
                cursor += seg;
            }
            BoxFollow::none()
        }
        Some("wiggle") => {
            let swing = 140u32;
            let swings = ((duration * 3 / 5) / swing).clamp(2, 8);
            if offset >= swings * swing + swing {
                return BoxFollow::none();
            }
            let angle_at = |index: u32| -> f64 {
                if index >= swings {
                    0.0
                } else {
                    let amplitude = 4.0 * (1.0 - f64::from(index) / f64::from(swings + 1));
                    if index % 2 == 0 { amplitude } else { -amplitude }
                }
            };
            let index = (offset / swing).min(swings);
            let from_angle = if index == 0 {
                -4.0
            } else {
                angle_at(index - 1)
            };
            let to_angle = angle_at(index);
            let t = f64::from(offset - index * swing) / f64::from(swing);
            let initial = from_angle + (to_angle - from_angle) * t;
            let mut tags = format!("{org}\\frz{initial:.1}");
            let mut from = 0u32;
            for step in index..=swings {
                let at = (step + 1) * swing;
                if at <= offset {
                    continue;
                }
                tags.push_str(&format!(
                    "\\t({},{},\\frz{:.1})",
                    from,
                    at - offset,
                    angle_at(step)
                ));
                from = at - offset;
            }
            BoxFollow::tags(tags)
        }
        Some("pulse") => {
            let beat = 420u32;
            let beats = ((duration.saturating_sub(120)) / beat).clamp(1, 10);
            if offset >= beats * beat {
                return BoxFollow::none();
            }
            let phase = f64::from(offset % beat) / f64::from(beat);
            let initial = if phase < 0.5 {
                1.0 + 0.14 * phase * 2.0
            } else {
                1.14 - 0.14 * (phase - 0.5) * 2.0
            };
            let mut keys = Vec::new();
            for beat_index in 0..beats {
                keys.push((beat_index * beat + beat / 2, 1.14, None));
                keys.push(((beat_index + 1) * beat, 1.0, None));
            }
            scale_follow(initial, keys)
        }
        Some("kinetik") => {
            // Segmen kotak sorotan mulai bersama kata aktifnya.
            let seg_duration = seg_end.saturating_sub(seg_start).max(1);
            let pop = ((seg_duration as f64 * 0.6) as u32).clamp(40, 220);
            scale_follow(
                0.82,
                vec![
                    (seg_start - start + pop, 1.08, Some("0.55")),
                    (seg_start - start + pop + 120, 1.0, None),
                ],
            )
        }
        None if ctx.preset.animation == Animation::Pop && group.words.len() == 1 => {
            let total = duration.min(POP_TOTAL_MS);
            if duration < POP_MIN_DURATION_MS || offset >= total {
                return BoxFollow::none();
            }
            let up = (f64::from(total) * f64::from(POP_UP_MS) / f64::from(POP_TOTAL_MS))
                .round() as u32;
            let initial = if offset < up {
                0.85 + 0.23 * f64::from(offset) / f64::from(up.max(1))
            } else {
                1.08 - 0.08 * f64::from(offset - up) / f64::from((total - up).max(1))
            };
            let mut keys = Vec::new();
            if offset < up {
                keys.push((up, 1.08, None));
            }
            keys.push((total, 1.0, None));
            scale_follow(initial, keys)
        }
        _ => BoxFollow::none(),
    }
}

/// Layer persegi kotak hidup di belakang teks (layer 0).
/// Sorotan Berjalan lompat per kata mengikuti timing kata asli;
/// Sapuan Masuk / Kotak Memanjang membuka clip kotak dari kiri;
/// Kotak Berdenyut membesar-mengecil halus di sekitar jangkar.
fn render_box_animation(out: &mut String, group: &Group, ctx: &CaptionAnimCtx) {
    let Some(id) = ctx.box_animation else { return };
    if ctx.box_self_elongates {
        return;
    }
    let (x, y, an) = ctx.anchor;
    let font_size = ctx.font_size_px();
    let words = group_display_words(ctx.preset, group);
    let full = words.join(" ");
    let pad_x = font_size * 0.30;
    let height = font_size * 1.34;
    let top = y as f64 - height / 2.0;
    let text_width = estimate_text_em(ctx.preset, &full) * font_size
        + f64::from(ctx.preset.font.letter_spacing) * ctx.geometry.scale()
            * full.chars().count() as f64;
    let full_width = text_width + pad_x * 2.0;
    let left = match an {
        4 => x as f64,
        6 => x as f64 - full_width,
        _ => x as f64 - full_width / 2.0,
    };
    // Kotak tanpa warna kotak model (neon/polos) dibuat agak tembus
    // agar teks tetap dominan.
    let rect_hex = if ctx.box_rect_opaque || ctx.box_rect_color.len() == 9 {
        ctx.box_rect_color.to_string()
    } else {
        format!("{}66", ctx.box_rect_color)
    };
    let color = ass_color_from_hex(&rect_hex).unwrap_or("&H00000000&".into());
    // Alpha warna gambar ASS tidak selalu dihormati libass; tegaskan
    // lewat \1a (00=opak, FF=transparan).
    let rect_alpha = if rect_hex.len() == 9 {
        let a_in = u8::from_str_radix(&rect_hex[7..9], 16).unwrap_or(255);
        format!("\\1a&H{:02X}&", 255 - a_in)
    } else {
        String::new()
    };
    let start = group.start_ms();
    let end = group.end_ms();
    let duration = end.saturating_sub(start).max(1);

    // Persegi kotak mengikuti transform animasi teks (pop/geser/dll.)
    // pada rentang event-nya, sama seperti pratinjau. Skala gambar
    // ASS berpusat di posisi persegi, jadi event dipecah per fase
    // skala dan posisinya digeser mengikuti jangkar caption.
    let emit_rect = |out: &mut String,
                     left: f64,
                     width: f64,
                     extra: &str,
                     seg_start: u32,
                     seg_end: u32| {
        let follow = box_follow_tags(ctx, group, seg_start, seg_end);
        let body = |position: String, tags: &str| -> String {
            format!(
                "{{\\an7{position}\\p1\\bord0\\shad0\\1c{color}{rect_alpha}{tags}{extra}}}\
                 m 0 0 l {width:.0} 0 l {width:.0} {height:.0} l 0 {height:.0}{{\\p0}}"
            )
        };
        match follow.scale {
            None => {
                let position = match follow.move_from {
                    Some((dx, dy, move_ms)) => format!(
                        "\\move({:.0},{:.0},{left:.0},{top:.0},0,{move_ms})",
                        left + dx as f64,
                        top + dy as f64
                    ),
                    None => format!("\\pos({left:.0},{top:.0})"),
                };
                let text = body(position, &follow.tags);
                ctx.dialogue(out, 0, seg_start, seg_end, &text);
            }
            Some((initial, keys)) => {
                let group_start = group.start_ms();
                let mut phases: Vec<(u32, u32, f64, f64, Option<&str>)> = Vec::new();
                let mut cursor = seg_start;
                let mut scale_from = initial;
                for (at, scale_to, accel) in keys {
                    let at_abs = group_start + at;
                    if at_abs <= seg_start {
                        scale_from = scale_to;
                        continue;
                    }
                    if at_abs >= seg_end {
                        phases.push((cursor, seg_end, scale_from, scale_to, accel));
                        cursor = seg_end;
                        scale_from = scale_to;
                        break;
                    }
                    phases.push((cursor, at_abs, scale_from, scale_to, accel));
                    cursor = at_abs;
                    scale_from = scale_to;
                }
                if cursor < seg_end {
                    phases.push((cursor, seg_end, scale_from, scale_from, None));
                }
                for (phase_start, phase_end, s_from, s_to, accel) in phases {
                    if phase_end <= phase_start {
                        continue;
                    }
                    let pos_from = (
                        x as f64 + (left - x as f64) * s_from,
                        y as f64 + (top - y as f64) * s_from,
                    );
                    let pos_to = (
                        x as f64 + (left - x as f64) * s_to,
                        y as f64 + (top - y as f64) * s_to,
                    );
                    let phase_ms = phase_end - phase_start;
                    let position = if (pos_from.0 - pos_to.0).abs() > 0.5
                        || (pos_from.1 - pos_to.1).abs() > 0.5
                    {
                        format!(
                            "\\move({:.0},{:.0},{:.0},{:.0},0,{phase_ms})",
                            pos_from.0, pos_from.1, pos_to.0, pos_to.1
                        )
                    } else {
                        format!("\\pos({:.0},{:.0})", pos_from.0, pos_from.1)
                    };
                    let accel = accel.map(|a| format!(",{a}")).unwrap_or_default();
                    let tags = format!(
                        "{}\\fscx{:.0}\\fscy{:.0}\\t(0,{phase_ms}{accel},\\fscx{:.0}\\fscy{:.0})",
                        follow.tags,
                        s_from * 100.0,
                        s_from * 100.0,
                        s_to * 100.0,
                        s_to * 100.0
                    );
                    let text = body(position, &tags);
                    ctx.dialogue(out, 0, phase_start, phase_end, &text);
                }
            }
        }
    };

    match id {
        "sorotan-berjalan" => {
            // Jejak kata sebelumnya memudar: event alpha rendah.
            for index in 0..words.len() {
                let seg_start = group.words[index].start_ms.max(start);
                let seg_end = if index + 1 < words.len() {
                    group.words[index + 1].start_ms
                } else {
                    end
                };
                if seg_end <= seg_start {
                    continue;
                }
                let prefix_text = if index == 0 {
                    String::new()
                } else {
                    format!("{} ", words[..index].join(" "))
                };
                let word_left = left + pad_x
                    + estimate_text_em(ctx.preset, &prefix_text) * font_size
                    - pad_x * 0.55;
                let word_width =
                    estimate_text_em(ctx.preset, &words[index]) * font_size + pad_x * 1.1;
                if index > 0 {
                    let prev_prefix = if index == 1 {
                        String::new()
                    } else {
                        format!("{} ", words[..index - 1].join(" "))
                    };
                    let prev_left = left + pad_x
                        + estimate_text_em(ctx.preset, &prev_prefix) * font_size
                        - pad_x * 0.55;
                    let prev_width =
                        estimate_text_em(ctx.preset, &words[index - 1]) * font_size + pad_x * 1.1;
                    let fade = (seg_end - seg_start).min(280);
                    emit_rect(
                        out,
                        prev_left,
                        prev_width,
                        &format!("\\alpha&H70&\\t(0,{fade},\\alpha&HFF&)"),
                        seg_start,
                        seg_end,
                    );
                }
                emit_rect(out, word_left, word_width, "", seg_start, seg_end);
            }
        }
        "sapuan-masuk" | "kotak-memanjang" => {
            // Sapuan cepat dengan easing; memanjang mengikuti ketikan
            // (65% durasi grup, sama seperti Mesin Tik).
            let (grow, accel) = if id == "sapuan-masuk" {
                (((duration as f64 * 0.45) as u32).clamp(80, 600), ",0.6")
            } else {
                (((duration as f64 * 0.65) as u32).clamp(80, 4000), "")
            };
            let extra = format!(
                "\\clip({left:.0},{top:.0},{left:.0},{:.0})\
                 \\t(0,{grow}{accel},\\clip({left:.0},{top:.0},{:.0},{:.0}))",
                top + height,
                left + full_width,
                top + height
            );
            emit_rect(out, left, full_width, &extra, start, end);
        }
        "kotak-berdenyut" => {
            // Denyut kotak 107% x 112% tiap 460ms. Bila animasi teks
            // juga berskala (pop/zoom/pulse), skala teks yang menang
            // supaya kotak dan teks membesar bersama dari jangkar.
            let follow = box_follow_tags(ctx, group, start, end);
            if follow.scale.is_some() {
                emit_rect(out, left, full_width, "", start, end);
            } else {
                let beat = 460u32;
                let beats = (duration / beat).clamp(1, 12);
                let mut extra = String::from("\\fscx100\\fscy100");
                for index in 0..beats {
                    let from = index * beat;
                    let peak = from + beat / 2;
                    let to = from + beat;
                    extra.push_str(&format!(
                        "\\t({from},{peak},\\fscx107\\fscy112)\\t({peak},{to},\\fscx100\\fscy100)"
                    ));
                }
                emit_rect(out, left, full_width, &extra, start, end);
            }
        }
        _ => {}
    }
}

fn build_fill_text(preset: &StylePreset, group: &Group, _geom: &VideoGeometry) -> String {
    let mut out = String::new();
    let mut cumulative_cs = 0_i64;
    let group_start = i64::from(group.start_ms());
    for w in &group.words {
        let start = i64::from(w.start_ms);
        let end = i64::from(w.end_ms);
        let gap_cs = (start - group_start).max(0) / 10 - cumulative_cs;
        if gap_cs > 0 {
            out.push_str(&format!("{{\\k{gap_cs}}}"));
            cumulative_cs += gap_cs;
        }
        let end_cs = (end - group_start).max(0) / 10;
        let word_cs = (end_cs - cumulative_cs).max(0);
        out.push_str(&format!("{{\\kf{word_cs}}}"));
        let text = if preset.font.uppercase {
            w.text.to_uppercase()
        } else {
            w.text.clone()
        };
        out.push_str(&escape_text(&text));
        out.push(' ');
        cumulative_cs += word_cs;
    }
    out.trim_end().to_owned()
}

