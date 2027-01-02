use caption_core::model::{Group, Word, WordsPerLine};
use caption_core::preset::{find_preset, Animation, Emphasis};
use caption_core::preset_render::{
    ass_color_from_hex, render_ass_with_preset, CaptionAlignment, CaptionPosition, PresetOptions,
    VideoGeometry,
};
use caption_core::validate_ass;

fn words_3() -> Vec<Group> {
    vec![Group {
        words: vec![
            Word {
                text: "satu".into(),
                start_ms: 1000,
                end_ms: 1500,
            },
            Word {
                text: "dua".into(),
                start_ms: 1500,
                end_ms: 2100,
            },
            Word {
                text: "tiga".into(),
                start_ms: 2100,
                end_ms: 2800,
            },
        ],
    }]
}

fn words_5() -> Vec<Group> {
    vec![Group {
        words: vec![
            Word {
                text: "a".into(),
                start_ms: 0,
                end_ms: 500,
            },
            Word {
                text: "b".into(),
                start_ms: 500,
                end_ms: 1000,
            },
            Word {
                text: "c".into(),
                start_ms: 1000,
                end_ms: 1500,
            },
            Word {
                text: "d".into(),
                start_ms: 1500,
                end_ms: 2000,
            },
            Word {
                text: "e".into(),
                start_ms: 2000,
                end_ms: 2500,
            },
        ],
    }]
}

fn portrait() -> VideoGeometry {
    VideoGeometry {
        width: 1080,
        height: 1920,
    }
}
fn landscape() -> VideoGeometry {
    VideoGeometry {
        width: 1920,
        height: 1080,
    }
}
fn small_portrait() -> VideoGeometry {
    VideoGeometry {
        width: 720,
        height: 1280,
    }
}

fn dialogue_lines(ass: &str) -> Vec<&str> {
    ass.lines().filter(|l| l.starts_with("Dialogue:")).collect()
}

#[test]
fn all_emphasis_renders_valid_ass() {
    for id in [
        "kata-tebal-putih",
        "baris-isi-kuning",
        "tekan-warna-kuning",
        "tekan-garis-bawah",
        "tekan-besar",
        "baris-neon-mint",
    ] {
        let p = find_preset(id).unwrap();
        let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
        let v = validate_ass(&ass);
        assert!(
            v.is_valid(),
            "preset {id} menghasilkan ASS tidak valid: {:?}",
            v.errors
        );
    }
}

#[test]
fn color_active_produces_one_event_per_word_contiguous() {
    let p = find_preset("tekan-warna-kuning").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 3, "harus 3 event (1 per kata)");
    // Kontigu: event[i].end == event[i+1].start, tanpa overlap
    let parse = |line: &str| {
        let parts: Vec<&str> = line.splitn(10, ',').collect();
        (parts[1].trim().to_string(), parts[2].trim().to_string())
    };
    let times: Vec<_> = events.iter().map(|e| parse(e)).collect();
    for w in times.windows(2) {
        assert_eq!(w[0].1, w[1].0, "event harus kontigu");
    }
    assert_eq!(times[0].0, "0:00:01.00");
    assert_eq!(times[2].1, "0:00:02.80");
}

#[test]
fn color_active_highlights_only_active_word() {
    let p = find_preset("tekan-warna-kuning").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let events = dialogue_lines(&ass);
    // Setiap event menampilkan SELURUH teks grup dengan kata aktif di-override.
    assert!(
        events[0].contains("{\\c&H004DE1FF&}SATU"),
        "dapat: {}",
        events[0]
    );
    assert_eq!(
        events[0].matches("\\c").count(),
        1,
        "hanya kata aktif yang diwarnai: {}",
        events[0]
    );
    assert!(
        events[1].contains("{\\c&H004DE1FF&}DUA"),
        "dapat: {}",
        events[1]
    );
}

#[test]
fn underline_active_has_u1_tag() {
    let p = find_preset("tekan-garis-bawah").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    for line in dialogue_lines(&ass) {
        assert!(line.contains("\\u1"), "event harus punya \\u1: {line}");
    }
}

#[test]
fn scale_active_has_fscx_fscy() {
    let p = find_preset("tekan-besar").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    for line in dialogue_lines(&ass) {
        assert!(
            line.contains("\\fscx118"),
            "event harus punya \\fscx118: {line}"
        );
        assert!(
            line.contains("\\fscy118"),
            "event harus punya \\fscy118: {line}"
        );
    }
}

#[test]
fn fill_mode_uses_kf_tags() {
    let p = find_preset("baris-isi-kuning").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 1, "fill = 1 event per grup");
    assert!(events[0].contains("\\kf"), "harus ada \\kf: {}", events[0]);
    assert!(
        !events[0].contains("\\c&H"),
        "fill tidak override warna per kata"
    );
}

#[test]
fn none_mode_has_no_override_tags() {
    let p = find_preset("kata-tebal-putih").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 3, "words_per_line=1 → 3 event");
    for e in &events {
        assert!(!e.contains("\\kf"), "none tidak pakai \\kf: {e}");
        assert!(!e.contains("\\c&H"), "none tidak override warna: {e}");
    }
}

#[test]
fn glow_adds_lower_layer_events() {
    let p = find_preset("baris-neon-mint").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let events = dialogue_lines(&ass);
    let glow_event = events
        .iter()
        .find(|e| e.starts_with("Dialogue: 0,"))
        .unwrap();
    let layer0 = events
        .iter()
        .filter(|e| e.starts_with("Dialogue: 0,"))
        .count();
    let layer1 = events
        .iter()
        .filter(|e| e.starts_with("Dialogue: 1,"))
        .count();
    assert_eq!(layer0, 1, "glow = 1 event layer 0");
    assert_eq!(layer1, 1, "teks utama = 1 event layer 1");
    assert!(glow_event.contains("\\bord12\\blur12"));
    assert!(glow_event.contains("\\c&H00C0FF5C&\\3c&H00C0FF5C&"));
}

#[test]
fn glow_radius_scales_for_720x1280_and_sets_secondary_color() {
    let p = find_preset("baris-neon-mint").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, small_portrait(), &PresetOptions::default());
    let glow_event = dialogue_lines(&ass)
        .into_iter()
        .find(|line| line.starts_with("Dialogue: 0,"))
        .unwrap();

    assert!(glow_event.contains("\\bord8\\blur8"), "{glow_event}");
    assert!(
        glow_event.contains("\\c&H00C0FF5C&\\3c&H00C0FF5C&"),
        "{glow_event}"
    );
}

#[test]
fn box_preset_sets_border_style_3() {
    let p = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|l| l.starts_with("Style: Default,"))
        .unwrap();
    let parts: Vec<&str> = style.splitn(23, ',').collect();
    assert_eq!(parts[15], "3", "BorderStyle harus 3 untuk kotak");
}

#[test]
fn kata_kotak_merah_uses_independent_vertical_box_padding() {
    let preset = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|line| line.starts_with("Style: Default,"))
        .unwrap();
    let fields: Vec<_> = style.splitn(23, ',').collect();

    assert_eq!(fields[16], "22", "padding horizontal dipertahankan");
    for event in dialogue_lines(&ass) {
        assert!(
            event.contains(r"{\ybord8}"),
            "setiap event harus memakai padding vertikal 8: {event}"
        );
    }
}

#[test]
fn no_box_preset_sets_border_style_1() {
    let p = find_preset("kata-tebal-putih").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|l| l.starts_with("Style: Default,"))
        .unwrap();
    let parts: Vec<&str> = style.splitn(23, ',').collect();
    assert_eq!(parts[15], "1", "BorderStyle harus 1 tanpa kotak");
}

#[test]
fn uppercase_is_applied() {
    let p = find_preset("kata-tebal-putih").unwrap(); // uppercase=true
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    assert!(ass.contains("SATU"), "harus uppercase: {ass}");
    assert!(!ass.contains("satu"), "tidak boleh lowercase");
}

#[test]
fn scaling_1080x1920_vs_720x1280() {
    let p = find_preset("kata-tebal-putih").unwrap();
    let big = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let small = render_ass_with_preset(&words_3(), &p, small_portrait(), &PresetOptions::default());
    let parse_font = |ass: &str| -> u32 {
        let style = ass
            .lines()
            .find(|l| l.starts_with("Style: Default,"))
            .unwrap();
        let parts: Vec<&str> = style.splitn(23, ',').collect();
        parts[2].parse().unwrap()
    };
    let f_big = parse_font(&big);
    let f_small = parse_font(&small);
    // Fontsize ASS diperbesar 1/0,61 (ass_glyph_scale Poppins)
    // supaya glyph render sama besar dengan pratinjau CSS:
    // 96/0,61 ≈ 157 di 1080, 64/0,61 ≈ 105 di 720.
    assert_eq!(f_big, 157, "font di 1080 harus 157");
    assert_eq!(f_small, 105, "font di 720 harus 105 (dibulatkan)");
}

#[test]
fn landscape_uses_8_percent_margin_v() {
    let p = find_preset("kata-tebal-putih").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, landscape(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|l| l.starts_with("Style: Default,"))
        .unwrap();
    let parts: Vec<&str> = style.splitn(23, ',').collect();
    let margin_v: u32 = parts[21].parse().unwrap();
    assert_eq!(margin_v, 86, "8% dari 1080 ≈ 86");
}

#[test]
fn ass_color_rrggbb() {
    assert_eq!(ass_color_from_hex("#FFD400").unwrap(), "&H0000D4FF&");
}

#[test]
fn ass_color_rrggbbaa_alpha_inverted() {
    // Input #RRGGBBAA: AA=FF (opak) → ASS 00 (opak)
    assert_eq!(ass_color_from_hex("#FF0000FF").unwrap(), "&H000000FF&");
    // AA=80 (semi) → ASS 7F
    assert_eq!(ass_color_from_hex("#FF000080").unwrap(), "&H7F0000FF&");
    // AA=00 (transparan) → ASS FF
    assert_eq!(ass_color_from_hex("#FF000000").unwrap(), "&HFF0000FF&");
}

#[test]
fn words_per_line_override_works() {
    let p = find_preset("kata-tebal-putih").unwrap(); // default 1
    let opts = PresetOptions {
        words_per_line: Some(WordsPerLine::Three),
        ..PresetOptions::default()
    };
    let ass = render_ass_with_preset(&words_5(), &p, portrait(), &opts);
    let events = dialogue_lines(&ass);
    // 5 kata → grup 3 + 2 = 2 event
    assert_eq!(events.len(), 2, "override words_per_line=3 → 2 event");
}

#[test]
fn custom_position_applies_to_glow_and_primary_events_at_playres_resolution() {
    let preset = find_preset("baris-neon-mint").unwrap();
    let geometry = small_portrait();
    let options = PresetOptions {
        caption_position: Some(CaptionPosition {
            x_percent: 25.0,
            y_percent: 75.0,
            alignment: CaptionAlignment::Tengah,
            scale_percent: 100.0,
        }),
        ..PresetOptions::default()
    };

    let ass = render_ass_with_preset(&words_3(), &preset, geometry, &options);
    let dialogues = dialogue_lines(&ass);
    assert!(dialogues
        .iter()
        .any(|line| line.starts_with("Dialogue: 0,") && line.contains("\\pos(180,960)")));
    assert!(dialogues
        .iter()
        .any(|line| line.starts_with("Dialogue: 1,") && line.contains("\\pos(180,960)")));
    assert!(dialogues
        .iter()
        .all(|line| line.contains("{\\an5\\pos(180,960)}")));
}

fn style_font_size(ass: &str) -> u32 {
    let style = ass
        .lines()
        .find(|line| line.starts_with("Style: Default,"))
        .expect("baris Style ada");
    style
        .split(',')
        .nth(2)
        .expect("kolom Fontsize ada")
        .parse()
        .expect("Fontsize berupa angka")
}

#[test]
fn manual_position_left_align_and_scale_enlarges_font() {
    // Posisi manual: x 25% dari 1080 = 270, y 70% dari 1920 = 1344,
    // rata kiri -> \an4, skala 150% -> font preset 96 jadi 144.
    let preset = find_preset("kata-tebal-putih").unwrap();
    let position = CaptionPosition {
        x_percent: 25.0,
        y_percent: 70.0,
        alignment: CaptionAlignment::parse("kiri").unwrap(),
        scale_percent: 150.0,
    };
    position.validate().expect("posisi manual valid");
    let options = PresetOptions {
        caption_position: Some(position),
        ..PresetOptions::default()
    };

    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &options);
    let dialogues = dialogue_lines(&ass);
    assert!(!dialogues.is_empty());
    assert!(
        dialogues
            .iter()
            .all(|line| line.contains("{\\an4\\pos(270,1344)}")),
        "semua event harus rata kiri di (270,1344): {dialogues:?}"
    );

    let baseline =
        render_ass_with_preset(&words_3(), &preset, portrait(), &PresetOptions::default());
    // 96/0,61 ≈ 157; skala 150% -> 144/0,61 ≈ 236.
    assert_eq!(style_font_size(&baseline), 157);
    assert_eq!(style_font_size(&ass), 236);
    assert!(style_font_size(&ass) > style_font_size(&baseline));
}

#[test]
fn alignment_names_map_to_ass_anchor_values() {
    assert_eq!(CaptionAlignment::parse("kiri").unwrap().ass_value(), 4);
    assert_eq!(CaptionAlignment::parse("tengah").unwrap().ass_value(), 5);
    assert_eq!(CaptionAlignment::parse("kanan").unwrap().ass_value(), 6);
    assert!(CaptionAlignment::parse("atas").is_err());
    assert!(CaptionAlignment::parse("").is_err());

    // Rata kanan menghasilkan \an6 di event.
    let preset = find_preset("kata-tebal-putih").unwrap();
    let options = PresetOptions {
        caption_position: Some(CaptionPosition {
            x_percent: 90.0,
            y_percent: 70.0,
            alignment: CaptionAlignment::Kanan,
            scale_percent: 100.0,
        }),
        ..PresetOptions::default()
    };
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &options);
    assert!(dialogue_lines(&ass)
        .iter()
        .all(|line| line.contains("{\\an6\\pos(972,1344)}")));
}

#[test]
fn caption_position_validate_rejects_bad_scale() {
    let base = CaptionPosition::default();
    assert!(base.validate().is_ok());
    for scale in [49.0, 250.1, f64::NAN, f64::INFINITY] {
        let position = CaptionPosition {
            scale_percent: scale,
            ..base
        };
        assert!(position.validate().is_err(), "skala {scale} harus ditolak");
    }
    for scale in [50.0, 250.0] {
        let position = CaptionPosition {
            scale_percent: scale,
            ..base
        };
        assert!(position.validate().is_ok(), "skala {scale} harus diterima");
    }
}

#[test]
fn playres_matches_geometry() {
    let p = find_preset("kata-tebal-putih").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    assert!(ass.contains("PlayResX: 1080"));
    assert!(ass.contains("PlayResY: 1920"));
}

#[test]
fn fontname_matches_preset() {
    let p = find_preset("kata-anton-kuning").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|l| l.starts_with("Style: Default,"))
        .unwrap();
    assert!(style.contains(",Anton,"), "Fontname harus Anton: {style}");
}

#[test]
fn kata_anton_kuning_style_and_pop_are_rendered() {
    let preset = find_preset("kata-anton-kuning").unwrap();
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|line| line.starts_with("Style: Default,"))
        .unwrap();
    let fields: Vec<_> = style.splitn(23, ',').collect();

    assert_eq!(fields[1], "Anton");
    assert_eq!(fields[2], "113"); // 98/0,87 ass_glyph_scale Anton
    assert_eq!(fields[3], ass_color_from_hex("#FFD400").unwrap());
    assert_eq!(fields[5], ass_color_from_hex("#000000").unwrap());
    assert_eq!(fields[6], ass_color_from_hex("#00000080").unwrap());
    assert_eq!(fields[7], "0");
    assert_eq!(fields[13], "1");
    assert_eq!(fields[16], "8");
    assert_eq!(fields[17], "7");
    assert_eq!(fields[18], "2");
    // Zona aman afiliasi: margin_lr 160 (tepi kanan 85,2%, rel kanan 14%
    // bebas), margin_v 700 (teks selesai 63,5%, di atas garis 65%).
    assert_eq!(fields[19], "160");
    assert_eq!(fields[20], "160");
    assert_eq!(fields[21], "700");

    let expected_pop = r"{\fscx85\fscy85\t(0,90,\fscx108\fscy108)\t(90,160,\fscx100\fscy100)}";
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 3);
    for event in events {
        assert!(
            event
                .splitn(10, ',')
                .nth(9)
                .unwrap()
                .starts_with(expected_pop),
            "setiap event Anton harus diawali tag pop: {event}"
        );
    }
    assert!(validate_ass(&ass).is_valid());
}

#[test]
fn pop_events_start_with_exact_tags_and_validate() {
    let preset = find_preset("kata-tebal-putih").unwrap();
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &PresetOptions::default());
    let expected = r"{\fscx85\fscy85\t(0,90,\fscx108\fscy108)\t(90,160,\fscx100\fscy100)}";
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 3);
    for event in events {
        let text = event.splitn(10, ',').nth(9).unwrap();
        assert!(
            text.starts_with(expected),
            "pop harus menjadi blok override pertama: {event}"
        );
    }
    assert!(validate_ass(&ass).is_valid());
}

#[test]
fn kata_kotak_merah_pop_and_box_shadow_are_rendered() {
    let preset = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &PresetOptions::default());
    let style = ass
        .lines()
        .find(|line| line.starts_with("Style: Default,"))
        .unwrap();
    let fields: Vec<_> = style.splitn(23, ',').collect();
    assert_eq!(fields[15], "3", "kotak harus memakai BorderStyle 3");
    assert_eq!(fields[17], "6", "Shadow harus 6");
    assert_eq!(
        fields[6],
        ass_color_from_hex("#000000A0").unwrap(),
        "BackColour harus berasal dari warna shadow preset"
    );

    let expected_pop = r"{\fscx85\fscy85\t(0,90,\fscx108\fscy108)\t(90,160,\fscx100\fscy100)}";
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 3);
    for event in events {
        let text = event.splitn(10, ',').nth(9).unwrap();
        assert!(
            text.starts_with(expected_pop),
            "setiap event kotak merah harus dimulai dengan tag pop: {event}"
        );
    }
}

#[test]
fn pop_tag_uses_event_duration_and_skips_short_events() {
    let preset = find_preset("kata-tebal-putih").unwrap();
    let render_duration = |duration_ms: u32| {
        let group = Group {
            words: vec![Word {
                text: "pop".into(),
                start_ms: 1000,
                end_ms: 1000 + duration_ms,
            }],
        };
        let ass = render_ass_with_preset(&[group], &preset, portrait(), &PresetOptions::default());
        dialogue_lines(&ass)[0].to_owned()
    };

    let hundred_ms = render_duration(100);
    assert!(hundred_ms
        .contains(r"{\fscx85\fscy85\t(0,56,\fscx108\fscy108)\t(56,100,\fscx100\fscy100)}"));
    let thirty_ms = render_duration(30);
    assert!(!thirty_ms.contains(r"\fscx85"));
}

#[test]
fn pop_is_disabled_for_non_pop_mult_word_and_scale_active_cases() {
    let words_two = vec![Group {
        words: vec![
            Word {
                text: "satu".into(),
                start_ms: 1000,
                end_ms: 1500,
            },
            Word {
                text: "dua".into(),
                start_ms: 1500,
                end_ms: 2100,
            },
        ],
    }];

    let mut no_animation = find_preset("kata-bangers").unwrap();
    no_animation.words_per_line = 1;
    let ass = render_ass_with_preset(
        &words_two,
        &no_animation,
        portrait(),
        &PresetOptions::default(),
    );
    assert!(dialogue_lines(&ass)
        .iter()
        .all(|event| !event.contains(r"\fscx85")));

    let pop = find_preset("kata-tebal-putih").unwrap();
    let override_two = PresetOptions {
        words_per_line: Some(WordsPerLine::Two),
        ..PresetOptions::default()
    };
    let ass = render_ass_with_preset(&words_two, &pop, portrait(), &override_two);
    assert!(dialogue_lines(&ass)
        .iter()
        .all(|event| !event.contains(r"\fscx85")));

    let mut scale_active = find_preset("tekan-besar").unwrap();
    scale_active.animation = Animation::Pop;
    let ass = render_ass_with_preset(
        &words_two,
        &scale_active,
        portrait(),
        &PresetOptions {
            words_per_line: Some(WordsPerLine::One),
            ..PresetOptions::default()
        },
    );
    assert!(dialogue_lines(&ass)
        .iter()
        .all(|event| !event.contains(r"\fscx85")));
    assert_eq!(scale_active.emphasis, Emphasis::ScaleActive);
}

#[test]
fn glow_and_primary_events_both_receive_pop_tags() {
    let mut preset = find_preset("baris-neon-mint").unwrap();
    preset.animation = Animation::Pop;
    let ass = render_ass_with_preset(
        &words_3(),
        &preset,
        portrait(),
        &PresetOptions {
            words_per_line: Some(WordsPerLine::One),
            ..PresetOptions::default()
        },
    );
    let expected_start = r"{\fscx85\fscy85\t(0,90,\fscx108\fscy108)\t(90,160,\fscx100\fscy100)}";
    let events = dialogue_lines(&ass);
    let layer0: Vec<_> = events
        .iter()
        .filter(|event| event.starts_with("Dialogue: 0,"))
        .collect();
    let layer1: Vec<_> = events
        .iter()
        .filter(|event| event.starts_with("Dialogue: 1,"))
        .collect();
    assert_eq!(layer0.len(), 3);
    assert_eq!(layer1.len(), 3);
    for event in layer0.into_iter().chain(layer1) {
        assert!(
            event
                .splitn(10, ',')
                .nth(9)
                .unwrap()
                .starts_with(expected_start),
            "tag pop harus mendahului tag layer lain: {event}"
        );
    }
}

#[test]
fn golden_preset_tekan_warna_kuning() {
    let p = find_preset("tekan-warna-kuning").unwrap();
    let ass = render_ass_with_preset(&words_3(), &p, portrait(), &PresetOptions::default());
    assert!(ass.starts_with("[Script Info]\n"));
    assert!(ass.contains("[V4+ Styles]"));
    assert!(ass.contains("[Events]"));
    let events = dialogue_lines(&ass);
    assert_eq!(events.len(), 3);
    assert_eq!(
        events[0],
        "Dialogue: 1,0:00:01.00,0:00:01.50,Default,,0,0,0,,{\\c&H004DE1FF&}SATU DUA"
    );
}


// --- Saklar model caption / animasi teks (kombinasi render) ---

fn saklar_options(use_model: bool, animation: Option<&str>) -> PresetOptions {
    PresetOptions {
        caption_position: Some(CaptionPosition {
            x_percent: 45.0,
            y_percent: 58.0,
            alignment: CaptionAlignment::Tengah,
            scale_percent: 100.0,
        }),
        use_model,
        text_animation: animation.map(str::to_string),
        ..PresetOptions::default()
    }
}

#[test]
fn saklar_keduanya_model_kotak_merah_mesin_tik_per_kata() {
    // Pilihan user: Kata Kotak Merah (1 kata/baris) + Mesin Tik.
    let preset = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(
        &words_3(),
        &preset,
        portrait(),
        &saklar_options(true, Some("typewriter")),
    );
    // Gaya model tetap: kotak merah BorderStyle 3 + huruf besar.
    assert!(ass.contains(",3,"), "kotak model harus tetap: {ass}");
    assert!(ass.contains("SATU"), "{ass}");
    // Mesin tik per kata: langkah ketik berkursor sebelum kata utuh.
    assert!(ass.contains("S|"), "langkah ketik pertama: {ass}");
    assert!(ass.contains("SAT|"), "{ass}");
    // Posisi manual dihormati: x 45% dari 1080 = 486, y 58% dari 1920 = 1114.
    assert!(ass.contains("\\pos(486,1114)"), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{:?}\n{ass}", validate_ass(&ass).errors);
}

#[test]
fn saklar_model_saja_tanpa_animasi_teks() {
    let preset = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &saklar_options(true, None));
    assert!(ass.contains(",3,"), "{ass}");
    assert!(!ass.contains("S|"), "tanpa langkah ketik: {ass}");
}

#[test]
fn saklar_animasi_saja_gaya_polos() {
    let preset = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(
        &words_3(),
        &preset,
        portrait(),
        &saklar_options(false, Some("typewriter")),
    );
    // Polos: tanpa kotak (BorderStyle 1), tidak huruf besar paksa,
    // 3 kata satu grup diketik sebagai kalimat.
    assert!(!ass.contains(",3,22,"), "kotak merah tidak boleh ikut: {ass}");
    assert!(ass.contains("satu dua tiga"), "{ass}");
    assert!(ass.contains("satu d|") || ass.contains("satu du|"), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{:?}\n{ass}", validate_ass(&ass).errors);
}

#[test]
fn saklar_polos_tanpa_model_tanpa_animasi() {
    let preset = find_preset("kata-kotak-merah").unwrap();
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &saklar_options(false, None));
    assert!(ass.contains("satu dua tiga"), "{ass}");
    assert!(!ass.contains("\\t("), "tanpa animasi: {ass}");
    assert!(ass.contains("\\pos(486,1114)"), "{ass}");
}

#[test]
fn saklar_semua_animasi_terwakili_ass() {
    let preset = find_preset("tekan-warna-kuning").unwrap();
    for id in [
        "pop", "bounce", "typewriter", "zoom-in", "slide-up", "highlight-kata", "fade",
        "slide-left", "slide-right", "drop-down", "wiggle", "pulse", "word-by-word",
        "kinetik", "underline-grow",
    ] {
        let ass = render_ass_with_preset(
            &words_3(),
            &preset,
            portrait(),
            &saklar_options(true, Some(id)),
        );
        assert!(ass.contains("Dialogue:"), "{id}: {ass}");
        assert!(validate_ass(&ass).is_valid(), "{id} ASS tidak valid: {:?}\n{ass}", validate_ass(&ass).errors);
    }
    // Penanda khas beberapa animasi.
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &saklar_options(true, Some("slide-up")));
    assert!(ass.contains("\\move("), "{ass}");
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &saklar_options(true, Some("highlight-kata")));
    assert!(ass.contains("\\kf"), "{ass}");
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &saklar_options(true, Some("underline-grow")));
    assert!(ass.contains("\\clip("), "{ass}");
}

fn kotak_options(box_animation: Option<&str>) -> PresetOptions {
    PresetOptions {
        box_animation: box_animation.map(str::to_string),
        ..saklar_options(true, None)
    }
}

#[test]
fn kotak_sorotan_berjalan_lompat_per_kata() {
    // Model baris berkotak: grup 3 kata, kotak layer 0 pindah per kata.
    let preset = find_preset("stabilo-lime").unwrap();
    let ass = render_ass_with_preset(
        &words_3(),
        &preset,
        portrait(),
        &kotak_options(Some("sorotan-berjalan")),
    );
    let layer0 = ass.matches("Dialogue: 0,").count();
    assert!(layer0 >= 3, "kotak per kata + jejak: {ass}");
    assert!(ass.contains("\\p1"), "{ass}");
    // Kotak BorderStyle bawaan dimatikan agar tidak dobel.
    assert!(!ass.contains(",3,16,"), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{:?}\n{ass}", validate_ass(&ass).errors);
}

#[test]
fn kotak_sapuan_dan_memanjang_clip_tumbuh() {
    let preset = find_preset("kotak-kaca").unwrap();
    for id in ["sapuan-masuk", "kotak-memanjang"] {
        let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &kotak_options(Some(id)));
        assert!(ass.contains("\\clip(") && ass.contains("\\t(0,"), "{id}: {ass}");
        assert!(validate_ass(&ass).is_valid(), "{id}: {:?}\n{ass}", validate_ass(&ass).errors);
    }
}

#[test]
fn kotak_berdenyut_dan_diam() {
    let preset = find_preset("neon-pink").unwrap();
    let ass = render_ass_with_preset(
        &words_3(),
        &preset,
        portrait(),
        &kotak_options(Some("kotak-berdenyut")),
    );
    assert!(ass.contains("\\fscx107\\fscy112"), "{ass}");
    assert!(validate_ass(&ass).is_valid(), "{:?}\n{ass}", validate_ass(&ass).errors);
    // Diam = perilaku lama, tanpa layer persegi.
    let preset = find_preset("stiker-putih").unwrap();
    let ass = render_ass_with_preset(
        &words_3(),
        &preset,
        portrait(),
        &kotak_options(Some("kotak-diam")),
    );
    assert!(!ass.contains("\\p1"), "{ass}");
    assert!(ass.contains(",3,"), "kotak model tetap: {ass}");
}

#[test]
fn enam_model_baru_render_valid() {
    for id in [
        "stiker-putih", "kotak-kaca", "stabilo-lime", "neon-pink", "bayangan-pop",
        "outline-komik",
    ] {
        let preset = find_preset(id).unwrap();
        let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &saklar_options(true, None));
        assert!(ass.contains("Dialogue:"), "{id}: {ass}");
        assert!(validate_ass(&ass).is_valid(), "{id}: {:?}\n{ass}", validate_ass(&ass).errors);
    }
}

#[test]
fn kotak_mengikuti_pop_teks_dari_jangkar() {
    // Pop teks mulai 40%: persegi kotak sorotan harus ikut mengecil
    // dan posisinya digeser mengikuti jangkar, bukan tampil ukuran
    // penuh di belakang teks kecil (mismatch pratinjau vs render).
    let preset = find_preset("stabilo-lime").unwrap();
    let options = PresetOptions {
        box_animation: Some("sorotan-berjalan".to_string()),
        ..saklar_options(true, Some("pop"))
    };
    let ass = render_ass_with_preset(&words_3(), &preset, portrait(), &options);
    let layer0: Vec<&str> = ass
        .lines()
        .filter(|line| line.starts_with("Dialogue: 0,"))
        .collect();
    assert!(
        layer0.iter().any(|line| line.contains("\\fscx40\\fscy40")),
        "kotak mulai 40% seperti teks: {ass}"
    );
    assert!(
        layer0.iter().any(|line| line.contains("\\move(")),
        "posisi kotak digeser mengikuti skala: {ass}"
    );
    assert!(validate_ass(&ass).is_valid(), "{:?}\n{ass}", validate_ass(&ass).errors);
}
