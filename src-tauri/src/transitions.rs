//! Sambung Klip + transisi: gabungkan beberapa klip jadi satu video
//! vertikal 1080x1920 dengan transisi antar klip (FFmpeg xfade untuk
//! video, acrossfade untuk audio; "none" = potong langsung via concat).
//!
//! Pemetaan jenis transisi UI -> xfade FFmpeg (nama diverifikasi dari
//! `ffmpeg -h filter=xfade`, FFmpeg 8.1.2):
//! - `none`   -> concat (potong langsung, tanpa overlap)
//! - `fade`   -> `fade`
//! - `slide`  -> `slideleft`
//! - `zoom`   -> `zoomin`
//! - `whip`   -> `smoothleft` (pan cepat halus; xfade tidak punya
//!   whip-pan ber-motion-blur sejati, ini padanan terdekatnya)
//! - `glitch` -> `pixelize` (xfade tidak punya glitch/RGB-split sejati;
//!   pixelize memberi kesan digital rusak yang paling dekat)
//! - `blur`   -> `hblur`
//!
//! Normalisasi tiap klip: crop-fill ke 1080x1920 (scale menutupi frame
//! lalu crop tengah; tidak ada bar hitam, sisi klip landscape terpotong),
//! fps 30, yuv420p; audio 44100 Hz stereo (klip tanpa audio diberi
//! anullsrc sepanjang klipnya).
//!
//! FFmpeg/ffprobe dicari dari env `LEMO_FFMPEG` / `LEMO_FFPROBE` dulu,
//! lalu PATH. Semua pesan error bahasa Indonesia.

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

pub const OUTPUT_WIDTH: u32 = 1080;
pub const OUTPUT_HEIGHT: u32 = 1920;
pub const OUTPUT_FPS: u32 = 30;
pub const OUTPUT_SAMPLE_RATE: u32 = 44100;
const DEFAULT_TRANSITION_SECONDS: f64 = 0.5;
const MIN_TRANSITION_SECONDS: f64 = 0.1;
const MAX_TRANSITION_SECONDS: f64 = 5.0;
const MAX_CLIPS: usize = 50;

/// Jenis transisi yang dikenal UI, urut seperti ditampilkan.
pub const TRANSITION_KINDS: [&str; 7] = [
    "none", "fade", "slide", "zoom", "whip", "glitch", "blur",
];

/// Nama transisi xfade FFmpeg untuk satu jenis; `None` berarti potong
/// langsung (concat). Jenis tak dikenal juga `None` di sini — validasi
/// jenis dilakukan di `resolve_transitions` supaya errornya jelas.
pub fn xfade_name(kind: &str) -> Option<&'static str> {
    match kind {
        "fade" => Some("fade"),
        "slide" => Some("slideleft"),
        "zoom" => Some("zoomin"),
        "whip" => Some("smoothleft"),
        "glitch" => Some("pixelize"),
        "blur" => Some("hblur"),
        _ => None,
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinTransition {
    pub kind: String,
    #[serde(default)]
    pub duration_seconds: Option<f64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinClipsRequest {
    pub clip_paths: Vec<String>,
    /// Transisi per sambungan: kosong = semua fade 0,5 detik, satu =
    /// dipakai di semua sambungan, atau tepat `clip_paths.len() - 1`.
    #[serde(default)]
    pub transitions: Vec<JoinTransition>,
    pub output_path: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinClipsResult {
    pub ok: bool,
    pub output_path: String,
    pub clip_count: usize,
    pub duration_seconds: f64,
    pub width: u32,
    pub height: u32,
}

/// Info satu klip hasil ffprobe yang dibutuhkan filtergraph.
#[derive(Clone, Copy, Debug)]
pub struct ClipInfo {
    pub duration_seconds: f64,
    pub has_audio: bool,
}

/// Transisi yang sudah divalidasi dan siap masuk filtergraph.
#[derive(Clone, Copy, Debug)]
pub struct ResolvedTransition {
    /// `None` = potong langsung (concat), `Some` = nama xfade.
    pub xfade: Option<&'static str>,
    /// Durasi overlap; 0 untuk potong langsung.
    pub duration_seconds: f64,
}

fn fmt_id(seconds: f64) -> String {
    format!("{seconds:.2}").replace('.', ",")
}

fn fmt_graph(seconds: f64) -> String {
    format!("{seconds:.3}")
}

/// Perluas daftar transisi request jadi tepat satu per sambungan dan
/// validasi jenis + rentang durasinya (belum terhadap durasi klip).
pub fn resolve_transitions(
    request: &JoinClipsRequest,
) -> Result<Vec<ResolvedTransition>, String> {
    let junctions = request.clip_paths.len().saturating_sub(1);
    let raw: Vec<JoinTransition> = match request.transitions.len() {
        0 => (0..junctions)
            .map(|_| JoinTransition {
                kind: "fade".to_string(),
                duration_seconds: None,
            })
            .collect(),
        1 => vec![request.transitions[0].clone(); junctions],
        count if count == junctions => request.transitions.clone(),
        count => {
            return Err(format!(
                "Jumlah transisi ({count}) tidak cocok: untuk {} klip perlu \
                 {junctions} transisi (atau 1 untuk semua sambungan).",
                request.clip_paths.len()
            ));
        }
    };
    let mut resolved = Vec::with_capacity(junctions);
    for (index, transition) in raw.iter().enumerate() {
        let kind = transition.kind.trim().to_ascii_lowercase();
        if !TRANSITION_KINDS.contains(&kind.as_str()) {
            return Err(format!(
                "Jenis transisi {:?} di sambungan {} tidak dikenal. \
                 Pilihan: {}.",
                transition.kind,
                index + 1,
                TRANSITION_KINDS.join(", ")
            ));
        }
        if kind == "none" {
            resolved.push(ResolvedTransition {
                xfade: None,
                duration_seconds: 0.0,
            });
            continue;
        }
        let duration = transition
            .duration_seconds
            .unwrap_or(DEFAULT_TRANSITION_SECONDS);
        if !(MIN_TRANSITION_SECONDS..=MAX_TRANSITION_SECONDS).contains(&duration) {
            return Err(format!(
                "Durasi transisi di sambungan {} harus antara {} dan {} detik.",
                index + 1,
                fmt_id(MIN_TRANSITION_SECONDS),
                fmt_id(MAX_TRANSITION_SECONDS)
            ));
        }
        resolved.push(ResolvedTransition {
            xfade: xfade_name(&kind),
            duration_seconds: duration,
        });
    }
    Ok(resolved)
}

/// Durasi transisi harus lebih pendek dari klip terpendek, kalau tidak
/// offset xfade/acrossfade jadi negatif atau overlap-nya mustahil.
pub fn validate_transition_durations(
    transitions: &[ResolvedTransition],
    clips: &[ClipInfo],
) -> Result<(), String> {
    let shortest = clips
        .iter()
        .map(|clip| clip.duration_seconds)
        .fold(f64::INFINITY, f64::min);
    for (index, transition) in transitions.iter().enumerate() {
        if transition.xfade.is_some() && transition.duration_seconds >= shortest {
            return Err(format!(
                "Durasi transisi di sambungan {} ({} detik) harus lebih \
                 pendek dari klip terpendek ({} detik). Kecilkan durasi \
                 transisinya atau pakai klip yang lebih panjang.",
                index + 1,
                fmt_id(transition.duration_seconds),
                fmt_id(shortest)
            ));
        }
    }
    Ok(())
}

/// Total durasi hasil: jumlah klip dikurangi overlap tiap transisi.
pub fn total_duration(clips: &[ClipInfo], transitions: &[ResolvedTransition]) -> f64 {
    clips.iter().map(|clip| clip.duration_seconds).sum::<f64>()
        - transitions
            .iter()
            .map(|transition| transition.duration_seconds)
            .sum::<f64>()
}

/// Bangun filtergraph FFmpeg lengkap. Fungsi murni (tanpa I/O) supaya
/// bisa di-unit-test dan dicetak untuk harness uji.
///
/// `transitions.len()` harus `clips.len() - 1`. Offset xfade dihitung
/// dari durasi kumulatif: offset sambungan ke-i = durasi gabungan
/// sebelum klip i+1 masuk, dikurangi durasi transisinya.
pub fn build_filtergraph(clips: &[ClipInfo], transitions: &[ResolvedTransition]) -> String {
    let mut parts: Vec<String> = Vec::new();
    for (index, clip) in clips.iter().enumerate() {
        parts.push(format!(
            "[{index}:v]scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:\
             force_original_aspect_ratio=increase,\
             crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},setsar=1,fps={OUTPUT_FPS},\
             format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{index}]"
        ));
        if clip.has_audio {
            parts.push(format!(
                "[{index}:a]aresample={OUTPUT_SAMPLE_RATE},\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo,\
                 atrim=0:{},asetpts=PTS-STARTPTS[a{index}]",
                fmt_graph(clip.duration_seconds)
            ));
        } else {
            parts.push(format!(
                "anullsrc=channel_layout=stereo:sample_rate={OUTPUT_SAMPLE_RATE},\
                 atrim=0:{},asetpts=PTS-STARTPTS,\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo[a{index}]",
                fmt_graph(clip.duration_seconds)
            ));
        }
    }

    let mut current_video = "v0".to_string();
    let mut current_audio = "a0".to_string();
    let mut current_duration = clips.first().map_or(0.0, |clip| clip.duration_seconds);
    for (index, transition) in transitions.iter().enumerate() {
        let next = index + 1;
        let last = next == clips.len() - 1;
        let out_video = if last {
            "vout".to_string()
        } else {
            format!("vx{next}")
        };
        let out_audio = if last {
            "aout".to_string()
        } else {
            format!("ax{next}")
        };
        match transition.xfade {
            None => {
                parts.push(format!(
                    "[{current_video}][v{next}]concat=n=2:v=1:a=0[{out_video}]"
                ));
                parts.push(format!(
                    "[{current_audio}][a{next}]concat=n=2:v=0:a=1[{out_audio}]"
                ));
                current_duration += clips[next].duration_seconds;
            }
            Some(name) => {
                let offset = current_duration - transition.duration_seconds;
                parts.push(format!(
                    "[{current_video}][v{next}]xfade=transition={name}:\
                     duration={}:offset={}[{out_video}]",
                    fmt_graph(transition.duration_seconds),
                    fmt_graph(offset)
                ));
                parts.push(format!(
                    "[{current_audio}][a{next}]acrossfade=d={}:c1=tri:c2=tri[{out_audio}]",
                    fmt_graph(transition.duration_seconds)
                ));
                current_duration +=
                    clips[next].duration_seconds - transition.duration_seconds;
            }
        }
        current_video = out_video;
        current_audio = out_audio;
    }
    parts.join(";")
}

/// Argumen ffmpeg lengkap (tanpa nama program). Fungsi murni.
pub fn build_ffmpeg_args(
    clip_paths: &[String],
    filtergraph: &str,
    output_path: &str,
) -> Vec<String> {
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-y".into()];
    for path in clip_paths {
        args.push("-i".into());
        args.push(path.clone());
    }
    args.extend([
        "-filter_complex".into(),
        filtergraph.to_string(),
        "-map".into(),
        "[vout]".into(),
        "-map".into(),
        "[aout]".into(),
        "-c:v".into(),
        "libx264".into(),
        "-preset".into(),
        "veryfast".into(),
        "-crf".into(),
        "18".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-r".into(),
        OUTPUT_FPS.to_string(),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "192k".into(),
        "-ar".into(),
        OUTPUT_SAMPLE_RATE.to_string(),
        "-ac".into(),
        "2".into(),
    ]);
    let extension = Path::new(output_path)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extension == "mp4" || extension == "mov" {
        args.push("-movflags".into());
        args.push("+faststart".into());
    }
    args.push(output_path.to_string());
    args
}

fn validate_paths(request: &JoinClipsRequest) -> Result<(), String> {
    if request.clip_paths.len() < 2 {
        return Err("Minimal 2 klip untuk disambung.".to_string());
    }
    if request.clip_paths.len() > MAX_CLIPS {
        return Err(format!(
            "Maksimal {MAX_CLIPS} klip sekali sambung (sekarang {}).",
            request.clip_paths.len()
        ));
    }
    for (index, path) in request.clip_paths.iter().enumerate() {
        if path.trim().is_empty() {
            return Err(format!("Path klip {} masih kosong.", index + 1));
        }
        if !Path::new(path).is_file() {
            return Err(format!(
                "Klip {} tidak ditemukan: {path}",
                index + 1
            ));
        }
    }
    let output = request.output_path.trim();
    if output.is_empty() {
        return Err("Path file hasil belum dipilih.".to_string());
    }
    let extension = Path::new(output)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !["mp4", "mov", "mkv"].contains(&extension.as_str()) {
        return Err(
            "File hasil harus berakhiran .mp4 (atau .mov/.mkv).".to_string(),
        );
    }
    if let Some(parent) = Path::new(output).parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!(
                "Folder hasil tidak ditemukan: {}",
                parent.display()
            ));
        }
    }
    let output_canonical = std::fs::canonicalize(output).ok();
    for (index, path) in request.clip_paths.iter().enumerate() {
        let same = path == output
            || (output_canonical.is_some()
                && std::fs::canonicalize(path).ok() == output_canonical);
        if same {
            return Err(format!(
                "File hasil tidak boleh sama dengan klip {} ({path}).",
                index + 1
            ));
        }
    }
    Ok(())
}

/// Cari ffmpeg/ffprobe: env override dulu, lalu PATH. Kandidat
/// divalidasi dengan benar-benar menjalankannya (`-version`).
fn find_tool(env_var: &str, program: &str, label: &str) -> Result<String, String> {
    let candidate = match std::env::var(env_var) {
        Ok(value) if !value.trim().is_empty() => value.trim().to_string(),
        _ => program.to_string(),
    };
    match Command::new(&candidate).arg("-version").output() {
        Ok(output) if output.status.success() => Ok(candidate),
        Ok(_) => Err(format!(
            "{label} di {candidate} tidak bisa dijalankan. Periksa \
             instalasi FFmpeg, atau atur {env_var} ke path {program} yang benar."
        )),
        Err(error) => Err(format!(
            "{label} tidak ditemukan (dicoba: {candidate}: {error}). \
             Install FFmpeg dan pastikan {program} ada di PATH, atau atur \
             {env_var} ke path-nya."
        )),
    }
}

fn stderr_tail(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let trimmed = text.trim();
    let tail: String = trimmed
        .chars()
        .skip(trimmed.chars().count().saturating_sub(1200))
        .collect();
    tail.trim().to_string()
}

struct ProbedClip {
    info: ClipInfo,
    width: u32,
    height: u32,
}

fn probe_clip(ffprobe: &str, path: &str, index: usize) -> Result<ProbedClip, String> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,duration,width,height",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|error| format!("Gagal menjalankan ffprobe untuk klip {}: {error}", index + 1))?;
    if !output.status.success() {
        return Err(format!(
            "Klip {} tidak bisa dibaca ({path}). Detail ffprobe: {}",
            index + 1,
            stderr_tail(&output.stderr)
        ));
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|_| {
        format!("Klip {} tidak bisa dibaca ({path}): hasil ffprobe tidak valid.", index + 1)
    })?;
    let streams = value
        .get("streams")
        .and_then(|streams| streams.as_array())
        .cloned()
        .unwrap_or_default();
    let video = streams.iter().find(|stream| {
        stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("video")
    });
    let Some(video) = video else {
        return Err(format!(
            "Klip {} tidak punya aliran video: {path}",
            index + 1
        ));
    };
    let has_audio = streams.iter().any(|stream| {
        stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("audio")
    });
    let parse_duration = |holder: &serde_json::Value| -> Option<f64> {
        holder
            .get("duration")
            .and_then(|duration| duration.as_str())
            .and_then(|duration| duration.parse::<f64>().ok())
            .filter(|duration| *duration > 0.0)
    };
    let duration = parse_duration(video)
        .or_else(|| value.get("format").and_then(parse_duration))
        .ok_or_else(|| {
            format!(
                "Durasi klip {} tidak terbaca ({path}). File-nya mungkin rusak.",
                index + 1
            )
        })?;
    Ok(ProbedClip {
        info: ClipInfo {
            duration_seconds: duration,
            has_audio,
        },
        width: video
            .get("width")
            .and_then(|width| width.as_u64())
            .unwrap_or(0) as u32,
        height: video
            .get("height")
            .and_then(|height| height.as_u64())
            .unwrap_or(0) as u32,
    })
}

/// Render gabungan klip. Blocking (menunggu ffmpeg selesai); command
/// Tauri menjalankannya di thread terpisah.
pub fn join_clips_inner(request: &JoinClipsRequest) -> Result<JoinClipsResult, String> {
    validate_paths(request)?;
    let transitions = resolve_transitions(request)?;
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;

    let mut clips = Vec::with_capacity(request.clip_paths.len());
    for (index, path) in request.clip_paths.iter().enumerate() {
        clips.push(probe_clip(&ffprobe, path, index)?.info);
    }
    validate_transition_durations(&transitions, &clips)?;

    let filtergraph = build_filtergraph(&clips, &transitions);
    let args = build_ffmpeg_args(&request.clip_paths, &filtergraph, &request.output_path);
    let output = Command::new(&ffmpeg)
        .args(&args)
        .output()
        .map_err(|error| format!("Gagal menjalankan FFmpeg: {error}"))?;
    if !output.status.success() {
        // Jangan tinggalkan file hasil setengah jadi yang membingungkan.
        let _ = std::fs::remove_file(&request.output_path);
        return Err(format!(
            "Render gagal. Detail FFmpeg: {}",
            stderr_tail(&output.stderr)
        ));
    }
    let rendered = probe_clip(&ffprobe, &request.output_path, 0).map_err(|_| {
        format!(
            "Render selesai tapi file hasil tidak terbaca: {}",
            request.output_path
        )
    })?;
    Ok(JoinClipsResult {
        ok: true,
        output_path: request.output_path.clone(),
        clip_count: request.clip_paths.len(),
        duration_seconds: rendered.info.duration_seconds,
        width: rendered.width,
        height: rendered.height,
    })
}

// --- Perintah Tauri (didaftarkan koordinator di lib.rs) ---

/// Sambung klip + transisi. Daftarkan sebagai
/// `transitions::join_clips` di `generate_handler!` (plus
/// `pub mod transitions;`). Frontend memanggil
/// `invoke('join_clips', { request })`.
#[tauri::command]
pub async fn join_clips(request: JoinClipsRequest) -> Result<JoinClipsResult, String> {
    tauri::async_runtime::spawn_blocking(move || join_clips_inner(&request))
        .await
        .map_err(|error| format!("Proses render berhenti tidak wajar: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clip(duration: f64, has_audio: bool) -> ClipInfo {
        ClipInfo {
            duration_seconds: duration,
            has_audio,
        }
    }

    fn request(kinds: &[&str]) -> JoinClipsRequest {
        JoinClipsRequest {
            clip_paths: vec!["a.mp4".into(), "b.mp4".into(), "c.mp4".into()],
            transitions: kinds
                .iter()
                .map(|kind| JoinTransition {
                    kind: kind.to_string(),
                    duration_seconds: Some(0.5),
                })
                .collect(),
            output_path: "hasil.mp4".into(),
        }
    }

    #[test]
    fn maps_every_kind_to_a_real_xfade_name() {
        assert_eq!(xfade_name("fade"), Some("fade"));
        assert_eq!(xfade_name("slide"), Some("slideleft"));
        assert_eq!(xfade_name("zoom"), Some("zoomin"));
        assert_eq!(xfade_name("whip"), Some("smoothleft"));
        assert_eq!(xfade_name("glitch"), Some("pixelize"));
        assert_eq!(xfade_name("blur"), Some("hblur"));
        assert_eq!(xfade_name("none"), None);
    }

    #[test]
    fn filtergraph_offsets_and_silent_clip() {
        // 4 dtk (ada audio) -fade 0,5-> 3 dtk (tanpa audio) -slide 1,0-> 2 dtk.
        // Offset 1: 4-0,5=3,5. Kumulatif sesudahnya 6,5; offset 2: 6,5-1=5,5.
        let clips = [clip(4.0, true), clip(3.0, false), clip(2.0, true)];
        let transitions = [
            ResolvedTransition {
                xfade: Some("fade"),
                duration_seconds: 0.5,
            },
            ResolvedTransition {
                xfade: Some("slideleft"),
                duration_seconds: 1.0,
            },
        ];
        let graph = build_filtergraph(&clips, &transitions);
        assert!(graph.contains("scale=1080:1920:force_original_aspect_ratio=increase"));
        assert!(graph.contains("crop=1080:1920"));
        assert!(graph.contains("anullsrc=channel_layout=stereo:sample_rate=44100"));
        assert!(graph.contains("xfade=transition=fade:duration=0.500:offset=3.500"));
        assert!(graph.contains("xfade=transition=slideleft:duration=1.000:offset=5.500"));
        assert_eq!(graph.matches("acrossfade").count(), 2);
        assert!(graph.contains("[vout]") && graph.contains("[aout]"));
        assert!((total_duration(&clips, &transitions) - 7.5).abs() < 1e-9);
    }

    #[test]
    fn filtergraph_none_is_concat_without_overlap() {
        let clips = [clip(2.0, true), clip(2.0, true)];
        let transitions = [ResolvedTransition {
            xfade: None,
            duration_seconds: 0.0,
        }];
        let graph = build_filtergraph(&clips, &transitions);
        assert!(graph.contains("concat=n=2:v=1:a=0[vout]"));
        assert!(graph.contains("concat=n=2:v=0:a=1[aout]"));
        assert!(!graph.contains("xfade"));
        assert!((total_duration(&clips, &transitions) - 4.0).abs() < 1e-9);
    }

    #[test]
    fn resolve_broadcasts_and_defaults() {
        let one = resolve_transitions(&request(&["zoom"])).expect("satu untuk semua");
        assert_eq!(one.len(), 2);
        assert!(one.iter().all(|t| t.xfade == Some("zoomin")));
        let none_given = resolve_transitions(&request(&[])).expect("default fade");
        assert!(none_given
            .iter()
            .all(|t| t.xfade == Some("fade") && t.duration_seconds == 0.5));
        assert!(resolve_transitions(&request(&["fade", "fade", "fade"])).is_err());
        assert!(resolve_transitions(&request(&["ledakan", "fade"])).is_err());
        let mut bad_duration = request(&["fade", "fade"]);
        bad_duration.transitions[0].duration_seconds = Some(0.01);
        assert!(resolve_transitions(&bad_duration).is_err());
    }

    #[test]
    fn rejects_transition_longer_than_shortest_clip() {
        let clips = [clip(4.0, true), clip(1.0, true)];
        let too_long = [ResolvedTransition {
            xfade: Some("fade"),
            duration_seconds: 1.0,
        }];
        let error = validate_transition_durations(&too_long, &clips)
            .expect_err("sama panjang pun ditolak");
        assert!(error.contains("klip terpendek"));
        let ok = [ResolvedTransition {
            xfade: Some("fade"),
            duration_seconds: 0.5,
        }];
        assert!(validate_transition_durations(&ok, &clips).is_ok());
    }

    #[test]
    fn ffmpeg_args_shape() {
        let args = build_ffmpeg_args(
            &["a.mp4".into(), "b.mp4".into()],
            "GRAPH",
            "hasil.mp4",
        );
        let joined = args.join(" ");
        assert!(joined.contains("-i a.mp4 -i b.mp4"));
        assert!(joined.contains("-filter_complex GRAPH"));
        assert!(joined.contains("-map [vout] -map [aout]"));
        assert!(joined.contains("-movflags +faststart hasil.mp4"));
    }

    /// Tes render sungguhan; jalankan manual dengan klip contoh:
    /// `LEMO_JOIN_TEST_CLIPS="a.mp4;b.mp4;c.mp4" \
    ///  LEMO_JOIN_TEST_OUTPUT=/tmp/hasil.mp4 \
    ///  cargo test join_render -- --ignored`
    /// Transisi: fade 0,5 di sambungan 1, slide 0,5 di sambungan 2
    /// (bila 3 klip). Verifikasi manual hasilnya dengan ffprobe.
    #[test]
    #[ignore = "butuh klip contoh via LEMO_JOIN_TEST_CLIPS"]
    fn join_render_real_ffmpeg() {
        let clips_env = std::env::var("LEMO_JOIN_TEST_CLIPS")
            .expect("atur LEMO_JOIN_TEST_CLIPS=a.mp4;b.mp4[;c.mp4]");
        let clip_paths: Vec<String> = clips_env
            .split(';')
            .map(|path| path.trim().to_string())
            .filter(|path| !path.is_empty())
            .collect();
        let output_path = std::env::var("LEMO_JOIN_TEST_OUTPUT")
            .unwrap_or_else(|_| "/tmp/lemo-join-test.mp4".to_string());
        let kinds = ["fade", "slide"];
        let transitions = (0..clip_paths.len() - 1)
            .map(|index| JoinTransition {
                kind: kinds[index % kinds.len()].to_string(),
                duration_seconds: Some(0.5),
            })
            .collect();
        let result = join_clips_inner(&JoinClipsRequest {
            clip_paths,
            transitions,
            output_path,
        })
        .expect("render sungguhan berhasil");
        assert_eq!((result.width, result.height), (1080, 1920));
        println!(
            "hasil: {} durasi {:.3} detik {}x{}",
            result.output_path, result.duration_seconds, result.width, result.height
        );
    }
}
