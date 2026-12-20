//! Animasi teks mandiri (bukan caption kata-per-kata): satu teks utuh yang
//! muncul dengan animasi preset, dirender jadi file ASS utuh.
//!
//! Preset: `pop`, `bounce`, `typewriter`, `zoom-in`, `slide-up`,
//! `highlight-kata`, `fade`, `slide-left`, `slide-right`, `drop-down`,
//! `wiggle`, `pulse`, `word-by-word`, `underline-grow`, `kinetik` (15 preset).
//! Semua animasi memakai override tag ASS standar
//! (`\t`, `\fscx`/`\fscy`, `\move`, `\fad`, `\alpha`, `\frz`, `\clip`,
//! karaoke `\kf`)
//! sehingga hasilnya bisa dibakar FFmpeg/libass seperti ASS caption biasa.
//!
//! Posisi dasar: tengah horizontal, `y_percent` (bawaan 58%) dari tinggi
//! kanvas — aturan zona aman afiliasi (20 Des 2026): 35% terbawah kosong
//! untuk kartu produk Shopee/TikTok, jadi teks 2 baris harus selesai di
//! atas garis 65%; jangkar tengah 58% menyisakan ruang untuk itu.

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
    TextAnimationPreset {
        id: "fade",
        name: "Fade Halus",
        description: "Teks memudar masuk perlahan, lalu memudar keluar di akhir. Paling aman dan elegan.",
    },
    TextAnimationPreset {
        id: "slide-left",
        name: "Geser dari Kiri",
        description: "Teks meluncur masuk dari sisi kiri sambil memudar masuk.",
    },
    TextAnimationPreset {
        id: "slide-right",
        name: "Geser dari Kanan",
        description: "Teks meluncur masuk dari sisi kanan sambil memudar masuk.",
    },
    TextAnimationPreset {
        id: "drop-down",
        name: "Turun dari Atas",
        description: "Teks turun dari atas ke posisinya, tegas tanpa pantulan.",
    },
    TextAnimationPreset {
        id: "wiggle",
        name: "Goyang",
        description: "Teks bergoyang miring kiri-kanan beberapa kali, menarik perhatian.",
    },
    TextAnimationPreset {
        id: "pulse",
        name: "Berdenyut",
        description: "Teks membesar-mengecil berdenyut seperti detak, cocok untuk harga dan CTA.",
    },
    TextAnimationPreset {
        id: "word-by-word",
        name: "Muncul per Kata",
        description: "Kata bertambah satu per satu sampai kalimat utuh, lalu ditahan.",
    },
    TextAnimationPreset {
        id: "kinetik",
        name: "Kinetik",
        description: "Tipografi kinetik: kata masuk bergantian dengan pop dan geser, kata terakhir aksen kuning.",
    },
    TextAnimationPreset {
        id: "underline-grow",
        name: "Garis Bawah Tumbuh",
        description: "Teks muncul dengan garis kuning di bawahnya yang tumbuh memanjang.",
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
/// kanvas vertikal 1080x1920, posisi 58% dari atas (zona aman: di atas
/// garis 65%, 35% terbawah kosong untuk kartu produk Shopee/TikTok).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TextAnimationOptions {
    pub start_ms: u32,
    pub duration_ms: u32,
    pub canvas_width: u32,
    pub canvas_height: u32,
    /// Ukuran font dalam piksel kanvas; `None` = otomatis dari lebar kanvas.
    pub font_size: Option<u32>,
    /// Posisi vertikal titik jangkar teks, persen dari tinggi kanvas (0..=100).
    pub y_percent: f64,
    /// Posisi horizontal titik jangkar teks, persen dari lebar kanvas.
    pub x_percent: f64,
    /// Perataan ASS: 4 = tengah-kiri, 5 = tengah, 6 = tengah-kanan.
    pub align: u8,
    /// Rotasi teks derajat (-45..=45, positif berlawanan jarum jam ala ASS).
    pub rotation_deg: f64,
    /// Skala ukuran teks persen (50..=250).
    pub scale_percent: f64,
    /// Keluarga font ASS; `None` = Arial. Untuk burn-in dengan fontsdir
    /// pakai font yang dibundel, mis. "Poppins ExtraBold".
    pub font_family: Option<&'static str>,
}

impl Default for TextAnimationOptions {
    fn default() -> Self {
        Self {
            start_ms: 0,
            duration_ms: 3000,
            canvas_width: 1080,
            canvas_height: 1920,
            font_size: None,
            y_percent: 58.0,
            x_percent: 50.0,
            align: 5,
            rotation_deg: 0.0,
            scale_percent: 100.0,
            font_family: None,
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
        if !self.x_percent.is_finite() || !(0.0..=100.0).contains(&self.x_percent) {
            return Err(format!(
                "posisi horizontal harus 0..=100 persen, dapat {}",
                self.x_percent
            ));
        }
        if ![4, 5, 6].contains(&self.align) {
            return Err(format!("perataan harus 4, 5, atau 6, dapat {}", self.align));
        }
        if !self.rotation_deg.is_finite() || !(-45.0..=45.0).contains(&self.rotation_deg) {
            return Err(format!(
                "rotasi harus -45..=45 derajat, dapat {}",
                self.rotation_deg
            ));
        }
        if !self.scale_percent.is_finite() || !(50.0..=250.0).contains(&self.scale_percent) {
            return Err(format!(
                "skala teks harus 50..=250 persen, dapat {}",
                self.scale_percent
            ));
        }
        Ok(())
    }

    fn resolved_font_size(&self) -> u32 {
        let base = self.font_size.unwrap_or_else(|| {
            // 72px pada kanvas selebar 1080, diskalakan mengikuti sisi pendek.
            let short_side = self.canvas_width.min(self.canvas_height);
            (f64::from(short_side) * 72.0 / 1080.0).round().clamp(16.0, 200.0) as u32
        });
        ((f64::from(base) * self.scale_percent / 100.0).round() as u32).clamp(8, 600)
    }

    fn center_x(&self) -> u32 {
        (self.x_percent * f64::from(self.canvas_width) / 100.0).round() as u32
    }

    fn center_y(&self) -> u32 {
        (self.y_percent * f64::from(self.canvas_height) / 100.0).round() as u32
    }
}

/// Satu teks beranimasi pada linimasa (untuk render banyak scene,
/// mis. Animasi Produk: satu teks per foto dengan waktu mulai sendiri).
#[derive(Debug, Clone, Copy)]
pub struct TextAnimationEvent<'a> {
    pub preset_id: &'a str,
    pub text: &'a str,
    pub options: TextAnimationOptions,
}

/// Render satu teks beranimasi jadi dokumen ASS utuh.
///
/// `preset_id` salah satu id dari [`text_animation_presets`].
pub fn render_text_animation_ass(
    preset_id: &str,
    text: &str,
    options: &TextAnimationOptions,
) -> Result<String, String> {
    render_text_animation_timeline_ass(
        &[TextAnimationEvent {
            preset_id,
            text,
            options: *options,
        }],
        options.canvas_width,
        options.canvas_height,
    )
}

/// Render banyak teks beranimasi (beda preset/teks/waktu/posisi) jadi
/// satu dokumen ASS utuh di kanvas yang sama. Tiap event dapat style
/// sendiri (`TA0`, `TA1`, ...) karena ukuran font dan warna karaoke
/// bisa berbeda per event; event pertama juga memakai style `Default`
/// agar dokumen tetap akrab untuk pemakai satu teks.
pub fn render_text_animation_timeline_ass(
    events: &[TextAnimationEvent],
    canvas_width: u32,
    canvas_height: u32,
) -> Result<String, String> {
    if events.is_empty() {
        return Err("minimal satu teks animasi".into());
    }
    if events.len() > 200 {
        return Err("maksimal 200 teks animasi sekali render".into());
    }
    // Validasi semua dulu supaya tidak ada dokumen setengah jadi.
    let mut prepared = Vec::with_capacity(events.len());
    for event in events {
        let preset = find_text_animation_preset(event.preset_id).ok_or_else(|| {
            let known: Vec<&str> = PRESETS.iter().map(|p| p.id).collect();
            format!(
                "preset animasi teks '{}' tidak dikenal; pilihan: {}",
                event.preset_id,
                known.join(", ")
            )
        })?;
        let text = event.text.trim();
        if text.is_empty() {
            return Err("teks tidak boleh kosong".into());
        }
        if text.chars().count() > 500 {
            return Err("teks maksimal 500 karakter".into());
        }
        event.options.validate()?;
        prepared.push((preset, text, event.options));
    }

    let mut out = String::new();
    out.push_str("[Script Info]\n");
    out.push_str(&format!(
        "; Script generated by Lemo Studio (animasi teks: {})\n",
        prepared
            .iter()
            .map(|(preset, _, _)| preset.id)
            .collect::<Vec<_>>()
            .join(", ")
    ));
    out.push_str("ScriptType: v4.00+\n");
    out.push_str(&format!("PlayResX: {canvas_width}\n"));
    out.push_str(&format!("PlayResY: {canvas_height}\n"));
    out.push_str("WrapStyle: 0\n");
    out.push_str("ScaledBorderAndShadow: yes\n\n");
    out.push_str("[V4+ Styles]\n");
    out.push_str("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n");
    for (index, (preset, _, options)) in prepared.iter().enumerate() {
        out.push_str(&style_line(&style_name(index), preset.id, options));
        out.push('\n');
    }
    out.push_str("\n[Events]\n");
    out.push_str(
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );

    for (index, (preset, text, options)) in prepared.iter().enumerate() {
        let style = style_name(index);
        let escaped = escape_text(text);
        match preset.id {
            "pop" => event_pop(&mut out, &style, &escaped, options),
            "bounce" => event_bounce(&mut out, &style, &escaped, options),
            "typewriter" => event_typewriter(&mut out, &style, text, options),
            "zoom-in" => event_zoom_in(&mut out, &style, &escaped, options),
            "slide-up" => event_slide_up(&mut out, &style, &escaped, options),
            "highlight-kata" => event_highlight_words(&mut out, &style, text, options),
            "fade" => event_fade(&mut out, &style, &escaped, options),
            "slide-left" => event_slide_side(&mut out, &style, &escaped, options, true),
            "slide-right" => event_slide_side(&mut out, &style, &escaped, options, false),
            "drop-down" => event_drop_down(&mut out, &style, &escaped, options),
            "wiggle" => event_wiggle(&mut out, &style, &escaped, options),
            "pulse" => event_pulse(&mut out, &style, &escaped, options),
            "word-by-word" => event_word_by_word(&mut out, &style, text, options),
            "kinetik" => event_kinetic(&mut out, &style, text, options),
            "underline-grow" => event_underline_grow(&mut out, &style, text, options),
            _ => unreachable!("preset terdaftar tetapi renderer belum ada"),
        }
    }
    Ok(out)
}

/// Event pertama memakai `Default` (kompatibel dokumen satu teks lama),
/// berikutnya `TA1`, `TA2`, ...
fn style_name(index: usize) -> String {
    if index == 0 {
        "Default".to_string()
    } else {
        format!("TA{index}")
    }
}

fn style_line(name: &str, preset_id: &str, options: &TextAnimationOptions) -> String {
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
    // Font bundel seperti "Poppins ExtraBold" sudah tebal dari sananya;
    // Bold=-1 di atasnya membuat libass mensintesis ketebalan ganda.
    let (font, bold) = match options.font_family {
        Some(family) => (family, 0),
        None => ("Arial", -1),
    };
    format!(
        "Style: {name},{font},{},{primary},{secondary},&H00000000,&H80000000,{bold},0,0,0,100,100,0,{},1,{outline},{shadow},{},40,40,40,1",
        options.resolved_font_size(),
        options.rotation_deg,
        options.align
    )
}

fn dialogue(out: &mut String, style: &str, start_ms: u32, end_ms: u32, text: &str) {
    dialogue_layer(out, 0, style, start_ms, end_ms, text);
}

fn dialogue_layer(
    out: &mut String,
    layer: u32,
    style: &str,
    start_ms: u32,
    end_ms: u32,
    text: &str,
) {
    out.push_str(&format!(
        "Dialogue: {layer},{},{},{style},,0,0,0,,{text}\n",
        timestamp(start_ms),
        timestamp(end_ms)
    ));
}

/// Pop: skala 40% -> 112% (overshoot) -> 100%, lalu memudar keluar di akhir.
fn event_pop(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms / 2).min(320);
    let up = intro * 9 / 16; // ~180ms dari 320ms
    let fade_out = (o.duration_ms / 6).min(180);
    let tags = format!(
        "{{\\pos({},{})\\fad(0,{fade_out})\\fscx40\\fscy40\\t(0,{up},0.6,\\fscx112\\fscy112)\\t({up},{intro},\\fscx100\\fscy100)}}",
        o.center_x(),
        o.center_y()
    );
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Zoom masuk: skala 10% + transparan penuh -> 100% + opak.
fn event_zoom_in(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 2 / 5).min(600).max(50);
    let fade_out = (o.duration_ms / 6).min(180);
    let tags = format!(
        "{{\\pos({},{})\\fad(0,{fade_out})\\fscx10\\fscy10\\alpha&HFF&\\t(0,{intro},0.7,\\fscx100\\fscy100\\alpha&H00&)}}",
        o.center_x(),
        o.center_y()
    );
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Geser naik: `\move` dari bawah posisi akhir ke posisi akhir + fade-in.
fn event_slide_up(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 7 / 20).min(500).max(50);
    let fade_out = (o.duration_ms / 6).min(180);
    let offset = (f64::from(o.canvas_height) * 0.08).round() as u32;
    let (x, y) = (o.center_x(), o.center_y());
    let tags = format!(
        "{{\\move({x},{},{x},{y},0,{intro})\\fad({intro},{fade_out})}}",
        y + offset
    );
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Memantul: ASS hanya mendukung satu `\move` per event, jadi pantulan
/// dirangkai dari beberapa event berurutan (jatuh, memantul kecil, memantul
/// lebih kecil, lalu diam sampai akhir).
fn event_bounce(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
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
            "{{\\move({x},{y_from},{x},{y_to},0,{seg_ms})}}"
        );
        dialogue(out, style, cursor, cursor + seg_ms, &format!("{tags}{text}"));
        cursor += seg_ms;
    }
    let fade_out = (o.duration_ms / 6).min(180);
    let tags = format!(
        "{{\\move({x},{},{x},{y},0,{})\\fad(0,{fade_out})}}",
        y.saturating_sub(drop / 8),
        (intro / 8).max(20)
    );
    dialogue(out, style, cursor, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Mesin tik: satu event per langkah ketik dengan teks yang makin panjang
/// plus kursor `|`; event terakhir teks utuh tanpa kursor sampai akhir.
/// Langkah dikelompokkan agar jumlah event tidak meledak untuk teks panjang.
fn event_typewriter(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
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
                "{{\\pos({x},{y})\\fad(0,{fade_out})}}{}",
                escape_text(&prefix)
            )
        } else {
            format!("{{\\pos({x},{y})}}{}|", escape_text(&prefix))
        };
        dialogue(out, style, cursor, end, &body);
        cursor = end;
    }
}

/// Sorot kata: karaoke `\kf` per kata, durasi tiap kata sebanding panjangnya
/// sehingga total sorotan menghabiskan seluruh durasi event.
fn event_highlight_words(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let words: Vec<&str> = text.split_whitespace().collect();
    let total_cs = (o.duration_ms / 10).max(words.len() as u32);
    let weights: Vec<u32> = words
        .iter()
        .map(|word| word.chars().count() as u32 + 1)
        .collect();
    let weight_sum: u32 = weights.iter().sum();

    let mut body = format!(
        "{{\\pos({},{})\\fad(120,{})}}",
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
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &body);
}


fn fade_out_ms(o: &TextAnimationOptions) -> u32 {
    (o.duration_ms / 6).min(180)
}

/// Fade halus: memudar masuk lalu keluar, tanpa gerakan.
fn event_fade(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 2 / 5).min(600).max(50);
    let tags = format!(
        "{{\\pos({},{})\\fad({intro},{})}}",
        o.center_x(),
        o.center_y(),
        fade_out_ms(o)
    );
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Geser dari kiri/kanan: `\move` horizontal masuk ke posisi akhir.
fn event_slide_side(
    out: &mut String,
    style: &str,
    text: &str,
    o: &TextAnimationOptions,
    from_left: bool,
) {
    let intro = (o.duration_ms * 7 / 20).min(500).max(50);
    let offset = (f64::from(o.canvas_width) * 0.45).round() as i64;
    let (x, y) = (o.center_x() as i64, o.center_y());
    let x_from = if from_left { x - offset } else { x + offset };
    let tags = format!(
        "{{\\move({x_from},{y},{x},{y},0,{intro})\\fad({intro},{})}}",
        fade_out_ms(o)
    );
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Turun dari atas: `\move` vertikal panjang tanpa pantulan (beda dari
/// Memantul yang jatuh pendek lalu memantul).
fn event_drop_down(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 7 / 20).min(550).max(50);
    let offset = (f64::from(o.canvas_height) * 0.22).round() as u32;
    let (x, y) = (o.center_x(), o.center_y());
    let tags = format!(
        "{{\\move({x},{},{x},{y},0,{intro})\\fad({intro},{})}}",
        y.saturating_sub(offset),
        fade_out_ms(o)
    );
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Goyang: rotasi `\frz` berosilasi -4..4 derajat lewat rantai `\t`,
/// amplitudo mengecil lalu menetap 0 sebelum akhir.
fn event_wiggle(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let swing_ms = 160u32;
    let swings = ((o.duration_ms * 3 / 5) / swing_ms).clamp(2, 10);
    let mut tags = format!(
        "{{\\pos({},{})\\fad(80,{})\\frz-4",
        o.center_x(),
        o.center_y(),
        fade_out_ms(o)
    );
    for index in 0..swings {
        let from = index * swing_ms;
        let to = from + swing_ms;
        // Amplitudo menyusut: 4, 3.2, 2.4, ... derajat bergantian tanda.
        let amplitude = 4.0 * (1.0 - f64::from(index) / f64::from(swings + 1));
        let angle = if index % 2 == 0 { amplitude } else { -amplitude };
        tags.push_str(&format!("\\t({from},{to},\\frz{angle:.1})"));
    }
    let settle_from = swings * swing_ms;
    tags.push_str(&format!(
        "\\t({settle_from},{},\\frz0)}}",
        settle_from + swing_ms
    ));
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Berdenyut: skala naik-turun berulang (100 -> 114 -> 100) lewat
/// rantai `\t`, berhenti di 100 sebelum fade-out.
fn event_pulse(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let beat_ms = 420u32;
    let beats = ((o.duration_ms.saturating_sub(200)) / beat_ms).clamp(1, 12);
    let mut tags = format!(
        "{{\\pos({},{})\\fad(80,{})\\fscx100\\fscy100",
        o.center_x(),
        o.center_y(),
        fade_out_ms(o)
    );
    for index in 0..beats {
        let from = index * beat_ms;
        let peak = from + beat_ms / 2;
        let to = from + beat_ms;
        tags.push_str(&format!(
            "\\t({from},{peak},\\fscx114\\fscy114)\\t({peak},{to},\\fscx100\\fscy100)"
        ));
    }
    tags.push('}');
    dialogue(out, style, o.start_ms, o.start_ms + o.duration_ms, &format!("{tags}{text}"));
}

/// Muncul per kata: satu event per kata dengan teks kumulatif, kata
/// terakhir ditahan sampai akhir durasi.
fn event_word_by_word(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let words: Vec<&str> = text.split_whitespace().collect();
    let total = words.len().max(1);
    // Kata bertambah selama 70% durasi; sisanya kalimat utuh ditahan.
    let reveal_ms = (o.duration_ms * 70 / 100).max(50);
    let step_ms = (reveal_ms / total as u32).max(20);
    let (x, y) = (o.center_x(), o.center_y());
    let mut cursor = o.start_ms;
    for index in 0..total {
        let shown = escape_text(&words[..=index].join(" "));
        let is_last = index + 1 == total;
        let end = if is_last {
            o.start_ms + o.duration_ms
        } else {
            (cursor + step_ms).min(o.start_ms + o.duration_ms)
        };
        let body = if is_last {
            format!("{{\\pos({x},{y})\\fad(0,{})}}{shown}", fade_out_ms(o))
        } else {
            format!("{{\\pos({x},{y})}}{shown}")
        };
        dialogue(out, style, cursor, end, &body);
        cursor = end;
        if cursor >= o.start_ms + o.duration_ms {
            break;
        }
    }
}

/// Kinetik: kata masuk bergantian, tiap langkah kalimat mem-pop dan kata
/// yang baru masuk berwarna aksen kuning; langkah terakhir kata kunci
/// (kata terakhir) tetap aksen. Gaya kinetic typography untuk hook/CTA.
fn event_kinetic(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let words: Vec<&str> = text.split_whitespace().collect();
    let total = words.len().max(1);
    let reveal_ms = (o.duration_ms * 65 / 100).max(50);
    let step_ms = (reveal_ms / total as u32).max(20);
    let (x, y) = (o.center_x(), o.center_y());
    let mut cursor = o.start_ms;
    for index in 0..total {
        let is_last = index + 1 == total;
        let end = if is_last { o.start_ms + o.duration_ms } else { (cursor + step_ms).min(o.start_ms + o.duration_ms) };
        let mut shown = escape_text(&words[..index].join(" "));
        if index > 0 { shown.push(' '); }
        // Kata baru: aksen kuning #FFD400 (&H00D4FF BGR), kata lama putih.
        shown.push_str(&format!("{{\\1c&H00D4FF&}}{}{{\\1c&HFFFFFF&}}", escape_text(words[index])));
        let pop_ms = step_ms.min(220);
        let body = format!(
            "{{\\pos({x},{y})\\fad(0,{})\\fscx82\\fscy82\\t(0,{pop_ms},0.55,\\fscx108\\fscy108)\\t({pop_ms},{},\\fscx100\\fscy100)}}{shown}",
            if is_last { fade_out_ms(o) } else { 0 },
            pop_ms + 120
        );
        dialogue(out, style, cursor, end, &body);
        cursor = end;
        if cursor >= o.start_ms + o.duration_ms { break; }
    }
}

/// Garis bawah tumbuh: teks memudar masuk, plus event gambar (layer 1)
/// berupa persegi kuning di bawah teks yang lebarnya tumbuh lewat
/// `\clip` teranimasi. Lebar teks diperkirakan dari jumlah karakter
/// (libass tidak memberi tahu lebar render ke kita); dibatasi margin
/// kanvas supaya tidak keluar frame.
fn event_underline_grow(out: &mut String, style: &str, text: &str, o: &TextAnimationOptions) {
    let intro = (o.duration_ms * 2 / 5).min(600).max(50);
    let (x, y) = (o.center_x(), o.center_y());
    let tags = format!(
        "{{\\pos({x},{y})\\fad({intro},{})}}",
        fade_out_ms(o)
    );
    dialogue(
        out,
        style,
        o.start_ms,
        o.start_ms + o.duration_ms,
        &format!("{tags}{}", escape_text(text)),
    );

    let font_size = f64::from(o.resolved_font_size());
    // Estimasi lebar per kelas karakter (fraksi ukuran font), dikalibrasi
    // dari render libass nyata Poppins ExtraBold 76px: teks 27 karakter
    // campuran terukur 601px. Perkiraan, bukan pengukuran persis.
    let estimate_em = |line: &str| -> f64 {
        line.chars()
            .map(|c| match c {
                ' ' => 0.18,
                c if c.is_ascii_digit() => 0.38,
                c if c.is_uppercase() => 0.45,
                c if c.is_alphabetic() => 0.30,
                _ => 0.20,
            })
            .sum()
    };
    let longest_em = text.lines().map(estimate_em).fold(0.0f64, f64::max);
    let max_width = f64::from(o.canvas_width) - 160.0;
    let width = (longest_em * font_size).clamp(80.0, max_width.max(80.0));
    let height = (font_size * 0.14).clamp(6.0, 24.0);
    let left = f64::from(x) - width / 2.0;
    let top = f64::from(y) + font_size * 0.72;
    let grow_ms = (o.duration_ms / 2).min(700).max(80);
    // Gambar persegi selebar `width`; \clip awal lebar 0 di tepi kiri,
    // teranimasi membuka sampai lebar penuh.
    let body = format!(
        "{{\\an7\\pos({left:.0},{top:.0})\\p1\\bord0\\shad0\\1c&H0000D4FF&\\alpha&H00&\
         \\clip({left:.0},{top:.0},{left:.0},{:.0})\
         \\t(0,{grow_ms},\\clip({left:.0},{top:.0},{:.0},{:.0}))\
         \\fad(0,{})}}m 0 0 l {width:.0} 0 l {width:.0} {height:.0} l 0 {height:.0}{{\\p0}}",
        top + height,
        left + width,
        top + height,
        fade_out_ms(o)
    );
    dialogue_layer(out, 1, style, o.start_ms, o.start_ms + o.duration_ms, &body);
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
