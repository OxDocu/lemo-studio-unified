//! Animasi teks mandiri (bukan caption kata-per-kata): satu teks utuh yang
//! muncul dengan animasi preset, dirender jadi file ASS utuh.
//!
//! Preset: `pop`, `bounce`, `typewriter`, `zoom-in`, `slide-up`,
//! `highlight-kata`. Semua animasi memakai override tag ASS standar
//! (`\t`, `\fscx`/`\fscy`, `\move`, `\fad`, `\alpha`, karaoke `\kf`)
//! sehingga hasilnya bisa dibakar FFmpeg/libass seperti ASS caption biasa.
//!
//! Posisi dasar: tengah horizontal, `y_percent` (bawaan 78%) dari tinggi
//! kanvas — sepertiga bawah, wajar untuk video vertikal 1080x1920 dan
//! tidak menabrak area tombol TikTok/Reels di paling bawah.

use serde::Serialize;

/// Satu preset animasi teks yang bisa dipilih pengguna.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct TextAnimationPreset {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
}

const PRESETS: &[TextAnimationPreset] = &[
    TextAnimationPreset {
        id: "pop",
        name: "Pop",
        description: "Teks muncul membesar cepat lalu menetap, seperti stiker ditempel.",
    },
    TextAnimationPreset {
        id: "bounce",
        name: "Memantul",
        description: "Teks jatuh dari atas dan memantul beberapa kali sebelum diam.",
    },
    TextAnimationPreset {
        id: "typewriter",
        name: "Mesin Tik",
        description: "Huruf muncul satu per satu seperti sedang diketik, lengkap dengan kursor.",
    },
    TextAnimationPreset {
        id: "zoom-in",
        name: "Zoom Masuk",
        description: "Teks membesar perlahan dari kecil sambil memudar masuk.",
    },
    TextAnimationPreset {
        id: "slide-up",
        name: "Geser Naik",
        description: "Teks meluncur naik dari bawah sambil memudar masuk.",
    },
    TextAnimationPreset {
        id: "highlight-kata",
        name: "Sorot Kata",
        description: "Kata tersorot kuning satu per satu mengikuti durasi, gaya karaoke.",
    },
];

/// Daftar semua preset animasi teks bawaan.
pub fn text_animation_presets() -> &'static [TextAnimationPreset] {
    PRESETS
}

/// Cari preset berdasarkan id.
pub fn find_text_animation_preset(id: &str) -> Option<&'static TextAnimationPreset> {
    PRESETS.iter().find(|preset| preset.id == id)
}

/// Opsi render animasi teks. `Default` = mulai 0 ms, durasi 3 detik,
/// kanvas vertikal 1080x1920, posisi 78% dari atas.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TextAnimationOptions {
    pub start_ms: u32,
    pub duration_ms: u32,
    pub canvas_width: u32,
    pub canvas_height: u32,
    /// Ukuran font dalam piksel kanvas; `None` = otomatis dari lebar kanvas.
    pub font_size: Option<u32>,
    /// Posisi vertikal titik tengah teks, persen dari tinggi kanvas (0..=100).
    pub y_percent: f64,
}

impl Default for TextAnimationOptions {
    fn default() -> Self {
        Self {
            start_ms: 0,
            duration_ms: 3000,
            canvas_width: 1080,
            canvas_height: 1920,
            font_size: None,
            y_percent: 78.0,
        }
    }
}

impl TextAnimationOptions {
    fn validate(&self) -> Result<(), String> {
        if !(200..=60_000).contains(&self.duration_ms) {
            return Err(format!(
                "durasi harus 200..=60000 ms, dapat {} ms",
                self.duration_ms
            ));
        }
        if self.start_ms > 3_600_000 {
            return Err(format!(
                "waktu mulai harus 0..=3600000 ms, dapat {} ms",
                self.start_ms
            ));
        }
        if !(16..=7680).contains(&self.canvas_width)
            || !(16..=7680).contains(&self.canvas_height)
        {
            return Err(format!(
                "ukuran kanvas harus 16..=7680 piksel, dapat {}x{}",
                self.canvas_width, self.canvas_height
            ));
        }
        if let Some(size) = self.font_size {
            if !(8..=400).contains(&size) {
                return Err(format!("ukuran font harus 8..=400, dapat {size}"));
            }
        }
        if !self.y_percent.is_finite() || !(0.0..=100.0).contains(&self.y_percent) {
            return Err(format!(
                "posisi vertikal harus 0..=100 persen, dapat {}",
                self.y_percent
            ));
        }
        Ok(())
    }

    fn resolved_font_size(&self) -> u32 {
        self.font_size.unwrap_or_else(|| {
            // 72px pada kanvas selebar 1080, diskalakan mengikuti sisi pendek.
            let short_side = self.canvas_width.min(self.canvas_height);
            (f64::from(short_side) * 72.0 / 1080.0).round().clamp(16.0, 200.0) as u32
        })
    }

    fn center_x(&self) -> u32 {
        self.canvas_width / 2
    }

    fn center_y(&self) -> u32 {
        (self.y_percent * f64::from(self.canvas_height) / 100.0).round() as u32
    }
}

/// Render satu teks beranimasi jadi dokumen ASS utuh.
///
/// `preset_id` salah satu id dari [`text_animation_presets`].
pub fn render_text_animation_ass(
    preset_id: &str,
    text: &str,
    options: &TextAnimationOptions,
) -> Result<String, String> {
    let preset = find_text_animation_preset(preset_id).ok_or_else(|| {
        let known: Vec<&str> = PRESETS.iter().map(|p| p.id).collect();
        format!(
            "preset animasi teks '{preset_id}' tidak dikenal; pilihan: {}",
            known.join(", ")
        )
    })?;
    let text = text.trim();
    if text.is_empty() {
        return Err("teks tidak boleh kosong".into());
    }
    if text.chars().count() > 500 {
        return Err("teks maksimal 500 karakter".into());
    }
    options.validate()?;

    let mut out = String::new();
    out.push_str("[Script Info]\n");
    out.push_str(&format!(
        "; Script generated by Lemo Studio (animasi teks: {})\n",
        preset.id
    ));
    out.push_str("ScriptType: v4.00+\n");
    out.push_str(&format!("PlayResX: {}\n", options.canvas_width));
    out.push_str(&format!("PlayResY: {}\n", options.canvas_height));
    out.push_str("WrapStyle: 0\n");
    out.push_str("ScaledBorderAndShadow: yes\n\n");
    out.push_str("[V4+ Styles]\n");
    out.push_str("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n");
    out.push_str(&style_line(preset.id, options));
    out.push_str("\n\n[Events]\n");
    out.push_str(
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );

    let escaped = escape_text(text);
    match preset.id {
        "pop" => event_pop(&mut out, &escaped, options),
        "bounce" => event_bounce(&mut out, &escaped, options),
        "typewriter" => event_typewriter(&mut out, text, options),
        "zoom-in" => event_zoom_in(&mut out, &escaped, options),
        "slide-up" => event_slide_up(&mut out, &escaped, options),
        "highlight-kata" => event_highlight_words(&mut out, text, options),
        _ => unreachable!("preset terdaftar tetapi renderer belum ada"),
    }
    Ok(out)
}

fn style_line(preset_id: &str, options: &TextAnimationOptions) -> String {
    // Karaoke mengisi dari SecondaryColour ke PrimaryColour, jadi untuk
    // highlight-kata warna utama kuning (sudah tersorot) dan sekunder putih
    // (belum tersorot). Preset lain putih penuh.
    let (primary, secondary) = if preset_id == "highlight-kata" {
        ("&H0000D4FF", "&H00FFFFFF") // kuning #FFD400, putih (format &HBBGGRR)
    } else {
        ("&H00FFFFFF", "&H00FFFFFF")
    };
    let scale = f64::from(options.canvas_width.min(options.canvas_height)) / 1080.0;
    let outline = (4.0 * scale).round().max(1.0) as u32;
    let shadow = (2.0 * scale).round() as u32;
    format!(
        "Style: Default,Arial,{},{primary},{secondary},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,{outline},{shadow},5,40,40,40,1",
        options.resolved_font_size()
    )
}

fn dialogue(out: &mut String, start_ms: u32, end_ms: u32, text: &str) {
    out.push_str(&format!(
        "Dialogue: 0,{},{},Default,,0,0,0,,{text}\n",
        timestamp(start_ms),
        timestamp(end_ms)
    ));
}

/// Pop: skala 40% -> 112% (overshoot) -> 100%, lalu memudar keluar di akhir.
fn event_pop(out: &mut String, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms / 2).min(320);
    let up = intro * 9 / 16; // ~180ms dari 320ms
    let fade_out = (o.duration_ms / 6).min(180);
    let tags = format!(
        "{{\\an5\\pos({},{})\\fad(0,{fade_out})\\fscx40\\fscy40\\t(0,{up},0.6,\\fscx112\\fscy112)\\t({up},{intro},\\fscx100\\fscy100)}}",
        o.center_x(),
        o.center_y()
    );
    dialogue(out, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Zoom masuk: skala 10% + transparan penuh -> 100% + opak.
fn event_zoom_in(out: &mut String, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 2 / 5).min(600).max(50);
    let fade_out = (o.duration_ms / 6).min(180);
    let tags = format!(
        "{{\\an5\\pos({},{})\\fad(0,{fade_out})\\fscx10\\fscy10\\alpha&HFF&\\t(0,{intro},0.7,\\fscx100\\fscy100\\alpha&H00&)}}",
        o.center_x(),
        o.center_y()
    );
    dialogue(out, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Geser naik: `\move` dari bawah posisi akhir ke posisi akhir + fade-in.
fn event_slide_up(out: &mut String, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 7 / 20).min(500).max(50);
    let fade_out = (o.duration_ms / 6).min(180);
    let offset = (f64::from(o.canvas_height) * 0.08).round() as u32;
    let (x, y) = (o.center_x(), o.center_y());
    let tags = format!(
        "{{\\an5\\move({x},{},{x},{y},0,{intro})\\fad({intro},{fade_out})}}",
        y + offset
    );
    dialogue(out, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Memantul: ASS hanya mendukung satu `\move` per event, jadi pantulan
/// dirangkai dari beberapa event berurutan (jatuh, memantul kecil, memantul
/// lebih kecil, lalu diam sampai akhir).
fn event_bounce(out: &mut String, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms / 2).min(800);
    let (x, y) = (o.center_x(), o.center_y());
    let drop = (f64::from(o.canvas_height) * 0.09).round() as u32; // ~173px @1920
    // (fraksi durasi intro, y awal, y akhir) per segmen pantulan.
    let segments: [(u32, u32, u32); 4] = [
        (40, y.saturating_sub(drop), y),
        (25, y, y.saturating_sub(drop / 3)),
        (20, y.saturating_sub(drop / 3), y),
        (15, y, y.saturating_sub(drop / 8)),
    ];
    let mut cursor = o.start_ms;
    let mut elapsed = 0u32;
    for (index, (percent, y_from, y_to)) in segments.iter().enumerate() {
        let seg_ms = if index + 1 == segments.len() {
            intro - elapsed
        } else {
            intro * percent / 100
        };
        elapsed += seg_ms;
        // Segmen terakhir pantulan turun kembali ke y lewat event diam di bawah.
        let tags = format!(
            "{{\\an5\\move({x},{y_from},{x},{y_to},0,{seg_ms})}}"
        );
        dialogue(out, cursor, cursor + seg_ms, &format!("{tags}{text}"));
        cursor += seg_ms;
    }
    let fade_out = (o.duration_ms / 6).min(180);
    let tags = format!(
        "{{\\an5\\move({x},{},{x},{y},0,{})\\fad(0,{fade_out})}}",
        y.saturating_sub(drop / 8),
        (intro / 8).max(20)
    );
    dialogue(out, cursor, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Mesin tik: satu event per langkah ketik dengan teks yang makin panjang
/// plus kursor `|`; event terakhir teks utuh tanpa kursor sampai akhir.
/// Langkah dikelompokkan agar jumlah event tidak meledak untuk teks panjang.
fn event_typewriter(out: &mut String, text: &str, o: &TextAnimationOptions) {
    let chars: Vec<char> = text.chars().collect();
    let total = chars.len();
    // Mengetik memakai paling banyak 65% durasi; sisanya teks utuh ditahan.
    let typing_ms = (o.duration_ms * 65 / 100).max(50);
    // Tiap langkah minimal 20 ms agar timestamp centidetiknya berbeda;
    // teks panjang/durasi pendek berarti lebih banyak huruf per langkah.
    let steps = total.min(60).min((typing_ms / 20).max(1) as usize);
    let step_ms = typing_ms / steps as u32;
    let (x, y) = (o.center_x(), o.center_y());
    let fade_out = (o.duration_ms / 6).min(180);

    let mut cursor = o.start_ms;
    for step in 1..=steps {
        let shown = (total * step).div_ceil(steps);
        let prefix: String = chars[..shown].iter().collect();
        let is_last_step = step == steps;
        let end = if is_last_step {
            o.start_ms + o.duration_ms
        } else {
            cursor + step_ms
        };
        let body = if is_last_step {
            format!(
                "{{\\an5\\pos({x},{y})\\fad(0,{fade_out})}}{}",
                escape_text(&prefix)
            )
        } else {
            format!("{{\\an5\\pos({x},{y})}}{}|", escape_text(&prefix))
        };
        dialogue(out, cursor, end, &body);
        cursor = end;
    }
}

/// Sorot kata: karaoke `\kf` per kata, durasi tiap kata sebanding panjangnya
/// sehingga total sorotan menghabiskan seluruh durasi event.
fn event_highlight_words(out: &mut String, text: &str, o: &TextAnimationOptions) {
    let words: Vec<&str> = text.split_whitespace().collect();
    let total_cs = (o.duration_ms / 10).max(words.len() as u32);
    let weights: Vec<u32> = words
        .iter()
        .map(|word| word.chars().count() as u32 + 1)
        .collect();
    let weight_sum: u32 = weights.iter().sum();

    let mut body = format!(
        "{{\\an5\\pos({},{})\\fad(120,{})}}",
        o.center_x(),
        o.center_y(),
        (o.duration_ms / 6).min(180)
    );
    let mut assigned = 0u32;
    for (index, word) in words.iter().enumerate() {
        let word_cs = if index + 1 == words.len() {
            total_cs - assigned
        } else {
            (total_cs * weights[index] / weight_sum).max(1)
        };
        assigned += word_cs;
        if index > 0 {
            body.push(' ');
        }
        body.push_str(&format!("{{\\kf{word_cs}}}{}", escape_text(word)));
    }
    dialogue(out, o.start_ms, o.start_ms + o.duration_ms, &body);
}

/// Escape teks pengguna agar tidak ditafsirkan sebagai override tag ASS.
/// Mengikuti pendekatan `ass.rs`: kurung kurawal diganti kurung biasa,
/// backslash diganti karakter mirip agar `\N` ketikan pengguna tidak
/// berubah jadi baris baru, dan newline asli menjadi `\N`.
fn escape_text(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n");
    let mut escaped = String::with_capacity(normalized.len());
    for character in normalized.chars() {
        match character {
            '{' => escaped.push('('),
            '}' => escaped.push(')'),
            '\\' => escaped.push('\u{29f5}'),
            '\n' | '\r' => escaped.push_str("\\N"),
            _ => escaped.push(character),
        }
    }
    escaped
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
