use caption_core::{
    render_text_animation_ass, render_text_animation_timeline_ass, text_animation_presets,
    validate_ass, TextAnimationEvent, TextAnimationOptions,
};

const TEXT: &str = "sepatu kotor jadi bersih";

fn render(preset_id: &str) -> String {
    render_text_animation_ass(preset_id, TEXT, &TextAnimationOptions::default())
        .unwrap_or_else(|error| panic!("render {preset_id} gagal: {error}"))
}

fn dialogues(ass: &str) -> Vec<&str> {
    ass.lines()
        .filter(|line| line.starts_with("Dialogue: "))
        .collect()
}

#[test]
fn daftar_preset_lengkap_dan_unik() {
    let presets = text_animation_presets();
    let ids: Vec<&str> = presets.iter().map(|preset| preset.id).collect();
    assert_eq!(
        ids,
        [
            "pop",
            "bounce",
            "typewriter",
            "zoom-in",
            "slide-up",
            "highlight-kata",
            "fade",
            "slide-left",
            "slide-right",
            "drop-down",
            "wiggle",
            "pulse",
            "word-by-word",
            "kinetik",
            "underline-grow",
        ]
    );
    for preset in presets {
        assert!(!preset.name.is_empty(), "nama preset {} kosong", preset.id);
        assert!(
            !preset.description.is_empty(),
            "deskripsi preset {} kosong",
            preset.id
        );
    }
}

#[test]
fn semua_preset_menghasilkan_ass_valid() {
    for preset in text_animation_presets() {
        let ass = render(preset.id);
        assert!(ass.contains("[Script Info]"), "{}", preset.id);
        assert!(ass.contains("PlayResX: 1080"), "{}", preset.id);
        assert!(ass.contains("PlayResY: 1920"), "{}", preset.id);
        assert!(ass.contains("[V4+ Styles]"), "{}", preset.id);
        assert!(ass.contains("Style: Default,Arial,72,"), "{}", preset.id);
        assert!(ass.contains("[Events]"), "{}", preset.id);
        assert!(!dialogues(&ass).is_empty(), "{}", preset.id);
        // Semua kata harus muncul (highlight-kata menyisipkan tag \kf
        // antar kata, jadi cek per kata, bukan teks utuh).
        for word in TEXT.split_whitespace() {
            assert!(ass.contains(word), "{}: kata '{word}' hilang", preset.id);
        }
        let validation = validate_ass(&ass);
        assert!(
            validation.is_valid(),
            "{}: ASS tidak valid: {:?}",
            preset.id,
            validation.errors
        );
    }
}

#[test]
fn pop_memakai_transform_skala_overshoot() {
    let ass = render("pop");
    assert!(ass.contains("\\fscx40\\fscy40"), "{ass}");
    assert!(ass.contains("\\t(0,180,0.6,\\fscx112\\fscy112)"), "{ass}");
    assert!(ass.contains("\\t(180,320,\\fscx100\\fscy100)"), "{ass}");
    assert!(ass.contains("\\pos(540,1114)"), "{ass}"); // bawaan 58% zona aman
    assert!(ass.contains("\\fad(0,180)"), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
    assert!(ass.contains("Dialogue: 0,0:00:00.00,0:00:03.00,Default"), "{ass}");
}

#[test]
fn bounce_memakai_rangkaian_move_memantul() {
    let ass = render("bounce");
    let events = dialogues(&ass);
    // 4 segmen pantulan + 1 event diam penutup.
    assert_eq!(events.len(), 5, "{ass}");
    assert!(events.iter().all(|line| line.contains("\\move(")), "{ass}");
    // Jatuh dari atas posisi akhir (1114 = 58% zona aman) ke posisi akhir...
    assert!(ass.contains("\\move(540,941,540,1114,0,320)"), "{ass}");
    // ...lalu memantul naik lagi (y mengecil) sebelum diam.
    assert!(ass.contains("\\move(540,1114,540,1057,0,200)"), "{ass}");
    // Event terakhir berakhir tepat di akhir durasi.
    assert!(events[4].contains(",0:00:03.00,Default"), "{ass}");
}

#[test]
fn typewriter_menampilkan_huruf_bertahap_dengan_kursor() {
    let ass = render("typewriter");
    let events = dialogues(&ass);
    // Satu event per karakter (25 karakter) untuk durasi bawaan 3 detik.
    assert_eq!(events.len(), TEXT.chars().count(), "{ass}");
    assert!(events[0].ends_with("}s|"), "{}", events[0]);
    assert!(events[1].ends_with("}se|"), "{}", events[1]);
    // Event terakhir: teks utuh tanpa kursor, ditahan sampai akhir durasi.
    assert!(events.last().unwrap().ends_with(TEXT), "{ass}");
    assert!(!events.last().unwrap().contains('|'), "{ass}");
    assert!(events.last().unwrap().contains(",0:00:03.00,Default"), "{ass}");
}

#[test]
fn typewriter_teks_panjang_durasi_pendek_tetap_valid() {
    let options = TextAnimationOptions {
        duration_ms: 200,
        ..TextAnimationOptions::default()
    };
    let long_text = "kata ".repeat(80); // 400 karakter
    let ass = render_text_animation_ass("typewriter", long_text.trim(), &options).unwrap();
    assert!(validate_ass(&ass).is_valid(), "{ass}");
    assert!(dialogues(&ass).len() <= 60, "{ass}");
}

#[test]
fn zoom_in_memakai_skala_dan_alpha() {
    let ass = render("zoom-in");
    assert!(ass.contains("\\fscx10\\fscy10\\alpha&HFF&"), "{ass}");
    assert!(ass.contains("\\t(0,600,0.7,\\fscx100\\fscy100\\alpha&H00&)"), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
}

#[test]
fn slide_up_memakai_move_dari_bawah_dan_fad() {
    let ass = render("slide-up");
    // Dari y 1114+154=1268 naik ke 1114 (58%) dalam 500 ms, fade-in mengikuti.
    assert!(ass.contains("\\move(540,1268,540,1114,0,500)"), "{ass}");
    assert!(ass.contains("\\fad(500,180)"), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
}

#[test]
fn highlight_kata_memakai_karaoke_per_kata() {
    let ass = render("highlight-kata");
    // Warna utama kuning, sekunder putih: karaoke mengisi putih -> kuning.
    assert!(ass.contains("Style: Default,Arial,72,&H0000D4FF,&H00FFFFFF"), "{ass}");
    let kf_count = ass.matches("\\kf").count();
    assert_eq!(kf_count, 4, "{ass}");
    // Total centidetik karaoke = durasi 3000 ms = 300 cs.
    let total_cs: u32 = ass
        .split("\\kf")
        .skip(1)
        .map(|rest| {
            rest.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse::<u32>()
                .unwrap()
        })
        .sum();
    assert_eq!(total_cs, 300, "{ass}");
    assert!(ass.contains("}sepatu "), "{ass}");
    assert!(ass.trim_end().ends_with("bersih"), "{ass}");
}

#[test]
fn timing_dan_kanvas_kustom_dihormati() {
    let options = TextAnimationOptions {
        start_ms: 1500,
        duration_ms: 2000,
        canvas_width: 720,
        canvas_height: 1280,
        font_size: Some(48),
        y_percent: 50.0,
        font_family: None,
        ..TextAnimationOptions::default()
    };
    let ass = render_text_animation_ass("pop", TEXT, &options).unwrap();
    assert!(ass.contains("PlayResX: 720"), "{ass}");
    assert!(ass.contains("PlayResY: 1280"), "{ass}");
    assert!(ass.contains("Style: Default,Arial,48,"), "{ass}");
    assert!(ass.contains("\\pos(360,640)"), "{ass}");
    assert!(ass.contains("Dialogue: 0,0:00:01.50,0:00:03.50,Default"), "{ass}");
}

#[test]
fn teks_pengguna_diescape_dari_override_tag() {
    let ass = render_text_animation_ass(
        "pop",
        "{\\pos(0,0)}halo\\Ndunia",
        &TextAnimationOptions::default(),
    )
    .unwrap();
    assert!(!ass.contains("{\\pos(0,0)}halo"), "{ass}");
    assert!(ass.contains("(⧵pos(0,0))halo⧵Ndunia"), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{ass}");
}

#[test]
fn input_tidak_valid_ditolak() {
    let default = TextAnimationOptions::default();
    assert!(render_text_animation_ass("tidak-ada", TEXT, &default).is_err());
    assert!(render_text_animation_ass("pop", "   ", &default).is_err());
    assert!(render_text_animation_ass("pop", &"a".repeat(501), &default).is_err());
    for options in [
        TextAnimationOptions { duration_ms: 100, ..default },
        TextAnimationOptions { duration_ms: 61_000, ..default },
        TextAnimationOptions { canvas_width: 0, ..default },
        TextAnimationOptions { canvas_height: 99_999, ..default },
        TextAnimationOptions { font_size: Some(4), ..default },
        TextAnimationOptions { y_percent: 101.0, ..default },
        TextAnimationOptions { y_percent: f64::NAN, ..default },
    ] {
        assert!(
            render_text_animation_ass("pop", TEXT, &options).is_err(),
            "{options:?} seharusnya ditolak"
        );
    }
}


#[test]
fn fade_memakai_fad_tanpa_gerakan() {
    let ass = render("fade");
    assert!(ass.contains("\\pos(540,1114)\\fad(600,180)"), "{ass}");
    assert!(!ass.contains("\\move("), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
}

#[test]
fn geser_dari_kiri_dan_kanan_memakai_move_horizontal() {
    // Offset 45% lebar kanvas 1080 = 486 px dari tengah 540.
    let left = render("slide-left");
    assert!(left.contains("\\move(54,1114,540,1114,0,500)"), "{left}");
    let right = render("slide-right");
    assert!(right.contains("\\move(1026,1114,540,1114,0,500)"), "{right}");
}

#[test]
fn turun_dari_atas_memakai_move_vertikal_panjang() {
    let ass = render("drop-down");
    // Offset 22% tinggi 1920 = 422 px di atas posisi akhir 1114.
    assert!(ass.contains("\\move(540,692,540,1114,0,550)"), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
}

#[test]
fn goyang_memakai_rotasi_frz_berosilasi() {
    let ass = render("wiggle");
    assert!(ass.contains("\\frz-4"), "{ass}");
    assert!(ass.matches("\\frz").count() >= 4, "{ass}");
    assert!(ass.contains("\\frz0)}"), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
}

#[test]
fn berdenyut_memakai_skala_naik_turun_berulang() {
    let ass = render("pulse");
    assert!(ass.matches("\\fscx114\\fscy114").count() >= 3, "{ass}");
    assert!(ass.contains("\\fscx100\\fscy100"), "{ass}");
    assert_eq!(dialogues(&ass).len(), 1);
}

#[test]
fn muncul_per_kata_kumulatif() {
    let ass = render("word-by-word");
    let events = dialogues(&ass);
    assert_eq!(events.len(), 4, "{ass}"); // sepatu/kotor/jadi/bersih
    assert!(events[0].ends_with("}sepatu"), "{}", events[0]);
    assert!(events[1].ends_with("}sepatu kotor"), "{}", events[1]);
    assert!(events.last().unwrap().ends_with(TEXT), "{ass}");
    assert!(events.last().unwrap().contains(",0:00:03.00,Default"), "{ass}");
}

#[test]
fn garis_bawah_tumbuh_memakai_gambar_clip_teranimasi() {
    let ass = render("underline-grow");
    let events = dialogues(&ass);
    assert_eq!(events.len(), 2, "{ass}");
    // Event gambar di layer 1 dengan \p1 dan \clip yang membuka.
    assert!(events[1].starts_with("Dialogue: 1,"), "{}", events[1]);
    assert!(ass.contains("\\p1"), "{ass}");
    assert!(ass.contains("\\clip("), "{ass}");
    assert!(ass.contains("\\t(0,700,\\clip("), "{ass}");
    assert!(ass.contains("m 0 0 l "), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{ass}");
}

#[test]
fn linimasa_banyak_event_satu_dokumen() {
    let base = TextAnimationOptions {
        font_family: Some("Poppins ExtraBold"),
        ..TextAnimationOptions::default()
    };
    let events = [
        TextAnimationEvent {
            preset_id: "pop",
            text: "hook pertama",
            options: TextAnimationOptions {
                start_ms: 0,
                duration_ms: 3000,
                y_percent: 22.0,
                ..base
            },
        },
        TextAnimationEvent {
            preset_id: "underline-grow",
            text: "keunggulan produk",
            options: TextAnimationOptions {
                start_ms: 3000,
                duration_ms: 3000,
                y_percent: 58.0, // posisi "bawah" zona aman
                ..base
            },
        },
        TextAnimationEvent {
            preset_id: "pulse",
            text: "cek keranjang kuning",
            options: TextAnimationOptions {
                start_ms: 6000,
                duration_ms: 2500,
                y_percent: 50.0,
                ..base
            },
        },
    ];
    let ass = render_text_animation_timeline_ass(&events, 1080, 1920).unwrap();
    assert!(ass.contains("Style: Default,Poppins ExtraBold,72,"), "{ass}");
    assert!(ass.contains("Style: TA1,Poppins ExtraBold,72,"), "{ass}");
    assert!(ass.contains("Style: TA2,Poppins ExtraBold,72,"), "{ass}");
    assert!(ass.contains("hook pertama"), "{ass}");
    assert!(ass.contains("keunggulan produk"), "{ass}");
    assert!(ass.contains("cek keranjang kuning"), "{ass}");
    // Event kedua mulai tepat di 3 detik dengan style TA1.
    assert!(ass.contains("Dialogue: 0,0:00:03.00,0:00:06.00,TA1"), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{:?}", validate_ass(&ass).errors);
    // Linimasa kosong / preset salah ditolak.
    assert!(render_text_animation_timeline_ass(&[], 1080, 1920).is_err());
    let bad = [TextAnimationEvent {
        preset_id: "tidak-ada",
        text: "halo",
        options: base,
    }];
    assert!(render_text_animation_timeline_ass(&bad, 1080, 1920).is_err());
}

#[test]
fn free_text_position_align_rotation_scale_reach_ass() {
    // x=25%, y=70% on 1080x1920 -> \pos(270,1344), align left (4),
    // rotation 12deg in style Angle, scale 150% of 76px font -> 114.
    let options = TextAnimationOptions {
        font_size: Some(76),
        x_percent: 25.0,
        y_percent: 70.0,
        align: 4,
        rotation_deg: 12.0,
        scale_percent: 150.0,
        ..TextAnimationOptions::default()
    };
    let ass = render_text_animation_ass("pop", "Posisi bebas", &options).unwrap();
    assert!(ass.contains("\\pos(270,1344)"), "{ass}");
    assert!(ass.contains(",114,"), "font terskala: {ass}");
    assert!(ass.contains(",12,1,"), "angle rotasi: {ass}");
    assert!(ass.contains(",4,40,40,40,1"), "alignment kiri: {ass}");
    let bad = TextAnimationOptions { x_percent: 101.0, ..options };
    assert!(render_text_animation_ass("pop", "x", &bad).is_err());
}

#[test]
fn kinetik_kata_aksen_dan_pop() {
    let ass = render("kinetik");
    assert!(ass.contains("\\1c&H00D4FF&"), "{ass}");
    assert!(ass.contains("\\fscx82"), "{ass}");
    assert_eq!(ass.matches("Dialogue:").count(), 4, "{ass}");
}
