//! Potong Video: render garis waktu hasil potongan (trim, kecepatan,
//! volume, transisi antar bagian) jadi satu MP4 vertikal 1080x1920,
//! atau audio gabungannya saja (WAV) untuk transkrip Whisper.
//!
//! Tiap bagian adalah rentang [start, end) dari file sumbernya, diputar
//! dengan `speed` (durasi efektif = rentang / speed) dan `volume`.
//! Transisi `transition_after` adalah overlap ke bagian berikutnya
//! (xfade video + acrossfade audio; "none" = potong langsung concat),
//! pemetaan jenisnya sama dengan modul Sambung Klip (`transitions`).
//!
//! Normalisasi sama seperti Sambung Klip: crop-fill 1080x1920, fps 30,
//! yuv420p; audio 44100 Hz stereo, bagian tanpa audio diberi anullsrc.
//! FFmpeg/ffprobe dari env `LEMO_FFMPEG` / `LEMO_FFPROBE`, lalu PATH.
//! Semua pesan error bahasa Indonesia.

use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};

pub const OUTPUT_WIDTH: u32 = 1080;
pub const OUTPUT_HEIGHT: u32 = 1920;
pub const OUTPUT_FPS: u32 = 30;
pub const OUTPUT_SAMPLE_RATE: u32 = 44100;
const MAX_SEGMENTS: usize = 50;
const MIN_SEGMENT_SECONDS: f64 = 0.1;
const MIN_SPEED: f64 = 0.25;
const MAX_SPEED: f64 = 4.0;
const MAX_VOLUME: f64 = 2.0;
const MIN_TRANSITION_SECONDS: f64 = 0.1;
const MAX_TRANSITION_SECONDS: f64 = 5.0;

pub const TRANSITION_KINDS: [&str; 7] = [
    "none", "fade", "slide", "zoom", "whip", "glitch", "blur",
];

fn xfade_name(kind: &str) -> Option<&'static str> {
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

/// Satu bagian garis waktu: rentang file sumber + pengaturan putarnya.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorSegment {
    #[serde(default)]
    pub id: String,
    pub source_path: String,
    #[serde(default)]
    pub source_name: String,
    pub start_seconds: f64,
    pub end_seconds: f64,
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default = "default_volume")]
    pub volume: f64,
    /// Transisi ke bagian berikutnya; diabaikan di bagian terakhir.
    #[serde(default = "default_transition_kind")]
    pub transition_after: String,
    #[serde(default = "default_transition_seconds")]
    pub transition_seconds: f64,
}

fn default_speed() -> f64 {
    1.0
}
fn default_volume() -> f64 {
    1.0
}
fn default_transition_kind() -> String {
    "none".to_string()
}
fn default_transition_seconds() -> f64 {
    0.5
}

impl EditorSegment {
    /// Durasi bagian ini di garis waktu hasil (setelah kecepatan).
    pub fn effective_seconds(&self) -> f64 {
        (self.end_seconds - self.start_seconds).max(0.0) / self.speed
    }

    fn transition(&self) -> Option<(&'static str, f64)> {
        let kind = self.transition_after.trim().to_ascii_lowercase();
        xfade_name(&kind).map(|name| (name, self.transition_seconds))
    }
}

/// Total durasi hasil: jumlah bagian efektif dikurangi overlap transisi.
pub fn timeline_duration(segments: &[EditorSegment]) -> f64 {
    let mut total: f64 = segments.iter().map(|s| s.effective_seconds()).sum();
    for segment in segments.iter().take(segments.len().saturating_sub(1)) {
        if let Some((_, seconds)) = segment.transition() {
            total -= seconds;
        }
    }
    total.max(0.0)
}

fn fmt_id(seconds: f64) -> String {
    format!("{seconds:.2}").replace('.', ",")
}

fn fmt_graph(seconds: f64) -> String {
    format!("{seconds:.3}")
}

/// Rantai atempo untuk kecepatan di luar 0,5–2,0 (batas satu atempo
/// di FFmpeg lama; dirantai supaya aman di semua versi).
fn atempo_chain(speed: f64) -> String {
    let mut remaining = speed;
    let mut parts = Vec::new();
    while remaining > 2.0 {
        parts.push("atempo=2.000".to_string());
        remaining /= 2.0;
    }
    while remaining < 0.5 {
        parts.push("atempo=0.500".to_string());
        remaining /= 0.5;
    }
    parts.push(format!("atempo={}", fmt_graph(remaining)));
    parts.join(",")
}

/// Info sumber hasil ffprobe yang dibutuhkan filtergraph.
#[derive(Clone, Copy, Debug)]
pub struct SourceInfo {
    pub duration_seconds: f64,
    pub has_audio: bool,
}

/// Validasi garis waktu sebelum render (tanpa I/O selain cek file).
pub fn validate_segments(segments: &[EditorSegment]) -> Result<(), String> {
    if segments.is_empty() {
        return Err("Garis waktu masih kosong. Masukkan video dulu.".to_string());
    }
    if segments.len() > MAX_SEGMENTS {
        return Err(format!(
            "Maksimal {MAX_SEGMENTS} bagian sekali render (sekarang {}).",
            segments.len()
        ));
    }
    for (index, segment) in segments.iter().enumerate() {
        let label = index + 1;
        if segment.source_path.trim().is_empty() {
            return Err(format!("Bagian {label} belum punya file video."));
        }
        if !Path::new(&segment.source_path).is_file() {
            return Err(format!(
                "File bagian {label} tidak ditemukan: {}",
                segment.source_path
            ));
        }
        if !segment.start_seconds.is_finite() || segment.start_seconds < 0.0 {
            return Err(format!("Awal potongan bagian {label} tidak valid."));
        }
        if !segment.end_seconds.is_finite()
            || segment.end_seconds - segment.start_seconds < MIN_SEGMENT_SECONDS
        {
            return Err(format!(
                "Bagian {label} terlalu pendek (minimal {} detik). Geser trim-nya.",
                fmt_id(MIN_SEGMENT_SECONDS)
            ));
        }
        if !(MIN_SPEED..=MAX_SPEED).contains(&segment.speed) {
            return Err(format!(
                "Kecepatan bagian {label} harus antara {}× dan {}×.",
                fmt_id(MIN_SPEED),
                fmt_id(MAX_SPEED)
            ));
        }
        if !segment.volume.is_finite() || !(0.0..=MAX_VOLUME).contains(&segment.volume) {
            return Err(format!(
                "Volume bagian {label} harus antara 0% dan {}%.",
                (MAX_VOLUME * 100.0) as u32
            ));
        }
        let kind = segment.transition_after.trim().to_ascii_lowercase();
        if !TRANSITION_KINDS.contains(&kind.as_str()) {
            return Err(format!(
                "Jenis transisi {:?} di bagian {label} tidak dikenal. Pilihan: {}.",
                segment.transition_after,
                TRANSITION_KINDS.join(", ")
            ));
        }
        if kind != "none"
            && !(MIN_TRANSITION_SECONDS..=MAX_TRANSITION_SECONDS)
                .contains(&segment.transition_seconds)
        {
            return Err(format!(
                "Durasi transisi bagian {label} harus antara {} dan {} detik.",
                fmt_id(MIN_TRANSITION_SECONDS),
                fmt_id(MAX_TRANSITION_SECONDS)
            ));
        }
    }
    // Overlap transisi harus lebih pendek dari kedua bagian yang
    // disambungnya, kalau tidak offset xfade jadi mustahil.
    for index in 0..segments.len().saturating_sub(1) {
        if let Some((_, seconds)) = segments[index].transition() {
            let shortest = segments[index]
                .effective_seconds()
                .min(segments[index + 1].effective_seconds());
            if seconds >= shortest {
                return Err(format!(
                    "Transisi setelah bagian {} ({} detik) harus lebih pendek \
                     dari bagian terpendek yang disambungnya ({} detik). \
                     Kecilkan durasi transisinya.",
                    index + 1,
                    fmt_id(seconds),
                    fmt_id(shortest)
                ));
            }
        }
    }
    Ok(())
}

/// Bangun filtergraph FFmpeg lengkap. Fungsi murni (tanpa I/O).
/// `sources.len()` harus sama dengan `segments.len()`; label akhir
/// selalu `[vout]` dan `[aout]`.
pub fn build_filtergraph(segments: &[EditorSegment], sources: &[SourceInfo]) -> String {
    build_filtergraph_mode(segments, sources, false)
}

/// `audio_only` untuk WAV transkrip: filter video tidak dibuat sama
/// sekali (output video tak terhubung membuat FFmpeg menolak graph).
fn build_filtergraph_mode(
    segments: &[EditorSegment],
    sources: &[SourceInfo],
    audio_only: bool,
) -> String {
    let mut parts: Vec<String> = Vec::new();
    for (index, (segment, source)) in segments.iter().zip(sources.iter()).enumerate() {
        let effective = segment.effective_seconds();
        if !audio_only {
            parts.push(format!(
            "[{index}:v]trim=start={}:end={},setpts=(PTS-STARTPTS)/{},\
             scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:\
             force_original_aspect_ratio=increase,\
             crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},setsar=1,fps={OUTPUT_FPS},\
             format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{index}]",
            fmt_graph(segment.start_seconds),
            fmt_graph(segment.end_seconds),
                fmt_graph(segment.speed),
            ));
        }
        if source.has_audio {
            parts.push(format!(
                "[{index}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,{},\
                 volume={},aresample={OUTPUT_SAMPLE_RATE},\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo,atrim=0:{},asetpts=PTS-STARTPTS[a{index}]",
                fmt_graph(segment.start_seconds),
                fmt_graph(segment.end_seconds),
                atempo_chain(segment.speed),
                fmt_graph(segment.volume),
                fmt_graph(effective),
            ));
        } else {
            parts.push(format!(
                "anullsrc=channel_layout=stereo:sample_rate={OUTPUT_SAMPLE_RATE},\
                 atrim=0:{},asetpts=PTS-STARTPTS,\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo[a{index}]",
                fmt_graph(effective),
            ));
        }
    }

    if segments.len() == 1 {
        if !audio_only {
            parts.push("[v0]null[vout]".to_string());
        }
        parts.push("[a0]anull[aout]".to_string());
        return parts.join(";");
    }

    let mut current_video = "v0".to_string();
    let mut current_audio = "a0".to_string();
    let mut current_duration = segments[0].effective_seconds();
    for index in 0..segments.len() - 1 {
        let next = index + 1;
        let last = next == segments.len() - 1;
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
        match segments[index].transition() {
            None => {
                if !audio_only {
                    parts.push(format!(
                        "[{current_video}][v{next}]concat=n=2:v=1:a=0[{out_video}]"
                    ));
                }
                parts.push(format!(
                    "[{current_audio}][a{next}]concat=n=2:v=0:a=1[{out_audio}]"
                ));
                current_duration += segments[next].effective_seconds();
            }
            Some((name, seconds)) => {
                let offset = current_duration - seconds;
                if !audio_only {
                    parts.push(format!(
                        "[{current_video}][v{next}]xfade=transition={name}:\
                         duration={}:offset={}[{out_video}]",
                        fmt_graph(seconds),
                        fmt_graph(offset)
                    ));
                }
                parts.push(format!(
                    "[{current_audio}][a{next}]acrossfade=d={}:c1=tri:c2=tri[{out_audio}]",
                    fmt_graph(seconds)
                ));
                current_duration += segments[next].effective_seconds() - seconds;
            }
        }
        current_video = out_video;
        current_audio = out_audio;
    }
    parts.join(";")
}

fn find_tool(env_var: &str, program: &str, label: &str) -> Result<String, String> {
    let candidate = match std::env::var(env_var) {
        Ok(value) if !value.trim().is_empty() => value.trim().to_string(),
        _ => program.to_string(),
    };
    match Command::new(&candidate).arg("-version").output() {
        Ok(output) if output.status.success() => Ok(candidate),
        Ok(_) => Err(format!(
            "{label} di {candidate} tidak bisa dijalankan. Periksa instalasi \
             FFmpeg, atau atur {env_var} ke path {program} yang benar."
        )),
        Err(error) => Err(format!(
            "{label} tidak ditemukan (dicoba: {candidate}: {error}). Install \
             FFmpeg dan pastikan {program} ada di PATH, atau atur {env_var} \
             ke path-nya."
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

fn probe_source(ffprobe: &str, path: &str, index: usize) -> Result<SourceInfo, String> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,duration",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|error| {
            format!(
                "Gagal menjalankan ffprobe untuk bagian {}: {error}",
                index + 1
            )
        })?;
    if !output.status.success() {
        return Err(format!(
            "Bagian {} tidak bisa dibaca ({path}). Detail ffprobe: {}",
            index + 1,
            stderr_tail(&output.stderr)
        ));
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|_| {
        format!(
            "Bagian {} tidak bisa dibaca ({path}): hasil ffprobe tidak valid.",
            index + 1
        )
    })?;
    let streams = value
        .get("streams")
        .and_then(|streams| streams.as_array())
        .cloned()
        .unwrap_or_default();
    let video = streams
        .iter()
        .find(|stream| stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("video"));
    let Some(video) = video else {
        return Err(format!("Bagian {} tidak punya aliran video: {path}", index + 1));
    };
    let has_audio = streams
        .iter()
        .any(|stream| stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("audio"));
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
                "Durasi bagian {} tidak terbaca ({path}). File-nya mungkin rusak.",
                index + 1
            )
        })?;
    Ok(SourceInfo {
        duration_seconds: duration,
        has_audio,
    })
}

/// Parse `time=HH:MM:SS.xx` dari statistik stderr FFmpeg.
fn parse_ffmpeg_time_seconds(line: &str) -> Option<f64> {
    let start = line.find("time=")? + "time=".len();
    let rest = &line[start..];
    let token: String = rest
        .chars()
        .take_while(|ch| ch.is_ascii_digit() || *ch == ':' || *ch == '.')
        .collect();
    let mut parts = token.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

/// Jalankan FFmpeg sambil melaporkan progress persen dari `time=`.
fn run_ffmpeg(
    ffmpeg: &str,
    args: &[String],
    total_seconds: f64,
    on_progress: &mut dyn FnMut(f64),
) -> Result<(), String> {
    let mut child = Command::new(ffmpeg)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Gagal menjalankan FFmpeg: {error}"))?;
    let mut stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Gagal membaca keluaran FFmpeg.".to_string())?;
    let mut tail = String::new();
    let mut pending: Vec<u8> = Vec::new();
    let mut buffer = [0u8; 4096];
    let mut last_percent = 0.0_f64;
    on_progress(0.0);
    loop {
        match stderr.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                pending.extend_from_slice(&buffer[..read]);
                while let Some(pos) = pending.iter().position(|byte| *byte == b'\r' || *byte == b'\n')
                {
                    let line: Vec<u8> = pending.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&line);
                    if total_seconds > 0.0 {
                        if let Some(done) = parse_ffmpeg_time_seconds(&line) {
                            let percent = (done / total_seconds * 100.0).clamp(0.0, 100.0);
                            if percent > last_percent {
                                last_percent = percent;
                                on_progress(percent);
                            }
                        }
                    }
                    tail.push_str(&line);
                    if tail.len() > 8192 {
                        let cut = tail.len() - 8192;
                        tail.drain(..cut);
                    }
                }
            }
            Err(error) => {
                let _ = child.kill();
                return Err(format!("Gagal membaca keluaran FFmpeg: {error}"));
            }
        }
    }
    let status = child
        .wait()
        .map_err(|error| format!("Gagal menunggu FFmpeg selesai: {error}"))?;
    if status.success() {
        on_progress(100.0);
        Ok(())
    } else {
        Err(format!(
            "Render gagal. Detail FFmpeg: {}",
            stderr_tail(tail.as_bytes())
        ))
    }
}

fn probe_and_clamp(
    ffprobe: &str,
    segments: &[EditorSegment],
) -> Result<Vec<SourceInfo>, String> {
    let mut sources = Vec::with_capacity(segments.len());
    for (index, segment) in segments.iter().enumerate() {
        let source = probe_source(ffprobe, &segment.source_path, index)?;
        // Toleransi kecil untuk pembulatan durasi container.
        if segment.end_seconds > source.duration_seconds + 0.25 {
            return Err(format!(
                "Akhir potongan bagian {} ({} detik) melewati durasi file \
                 sumbernya ({} detik). Geser trim-nya.",
                index + 1,
                fmt_id(segment.end_seconds),
                fmt_id(source.duration_seconds)
            ));
        }
        sources.push(source);
    }
    Ok(sources)
}

fn input_args(segments: &[EditorSegment]) -> Vec<String> {
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-y".into()];
    for segment in segments {
        args.push("-i".into());
        args.push(segment.source_path.clone());
    }
    args
}

/// Render garis waktu jadi MP4 vertikal. Blocking.
/// Mengembalikan durasi hasil menurut garis waktu (detik).
pub fn render_timeline_mp4(
    segments: &[EditorSegment],
    output_path: &Path,
    on_progress: &mut dyn FnMut(f64),
) -> Result<f64, String> {
    validate_segments(segments)?;
    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!("Folder hasil tidak ditemukan: {}", parent.display()));
        }
    }
    for segment in segments {
        if Path::new(&segment.source_path) == output_path {
            return Err("File hasil tidak boleh sama dengan file sumber.".to_string());
        }
    }
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    let sources = probe_and_clamp(&ffprobe, segments)?;
    let graph = build_filtergraph(segments, &sources);
    let total = timeline_duration(segments);
    let mut args = input_args(segments);
    args.extend([
        "-filter_complex".into(),
        graph,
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
        "-movflags".into(),
        "+faststart".into(),
        output_path.to_string_lossy().into_owned(),
    ]);
    if let Err(error) = run_ffmpeg(&ffmpeg, &args, total, on_progress) {
        let _ = std::fs::remove_file(output_path);
        return Err(error);
    }
    Ok(total)
}

/// Render audio gabungan garis waktu saja (WAV 16 kHz mono, siap
/// Whisper). Inilah suara yang didengar transkrip: persis hasil
/// potongan + kecepatan + volume + transisi, bukan file asli.
/// Blocking. Mengembalikan durasi garis waktu (detik).
pub fn render_timeline_audio(
    segments: &[EditorSegment],
    output_path: &Path,
    on_progress: &mut dyn FnMut(f64),
) -> Result<f64, String> {
    validate_segments(segments)?;
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Folder audio sementara gagal dibuat: {error}"))?;
    }
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    let sources = probe_and_clamp(&ffprobe, segments)?;
    let graph = build_filtergraph_mode(segments, &sources, true);
    let total = timeline_duration(segments);
    let mut args = input_args(segments);
    args.extend([
        "-filter_complex".into(),
        graph,
        "-map".into(),
        "[aout]".into(),
        "-vn".into(),
        "-ac".into(),
        "1".into(),
        "-ar".into(),
        "16000".into(),
        "-c:a".into(),
        "pcm_s16le".into(),
        output_path.to_string_lossy().into_owned(),
    ]);
    if let Err(error) = run_ffmpeg(&ffmpeg, &args, total, on_progress) {
        let _ = std::fs::remove_file(output_path);
        return Err(error);
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(start: f64, end: f64, speed: f64, transition: &str, seconds: f64) -> EditorSegment {
        EditorSegment {
            id: String::new(),
            source_path: "sumber.mp4".to_string(),
            source_name: String::new(),
            start_seconds: start,
            end_seconds: end,
            speed,
            volume: 1.0,
            transition_after: transition.to_string(),
            transition_seconds: seconds,
        }
    }

    fn source(has_audio: bool) -> SourceInfo {
        SourceInfo {
            duration_seconds: 60.0,
            has_audio,
        }
    }

    #[test]
    fn effective_duration_follows_speed_and_transition_overlap() {
        // 8 dtk @2x = 4, 6 dtk @1x = 6, fade overlap 0,5 -> total 9,5.
        let segments = [
            segment(0.0, 8.0, 2.0, "fade", 0.5),
            segment(2.0, 8.0, 1.0, "none", 0.5),
        ];
        assert!((segments[0].effective_seconds() - 4.0).abs() < 1e-9);
        assert!((timeline_duration(&segments) - 9.5).abs() < 1e-9);
    }

    #[test]
    fn filtergraph_trim_speed_volume_and_offset() {
        let mut first = segment(1.0, 9.0, 2.0, "fade", 0.5);
        first.volume = 0.5;
        let segments = [first, segment(0.0, 6.0, 0.5, "none", 0.5)];
        let graph = build_filtergraph(&segments, &[source(true), source(false)]);
        assert!(graph.contains("trim=start=1.000:end=9.000,setpts=(PTS-STARTPTS)/2.000"));
        assert!(graph.contains("atrim=start=1.000:end=9.000"));
        assert!(graph.contains("atempo=2.000,volume=0.500"));
        // Bagian tanpa audio: anullsrc sepanjang efektifnya (6/0,5=12).
        assert!(graph.contains("anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:12.000"));
        // Offset xfade = efektif pertama (4) - overlap (0,5) = 3,5.
        assert!(graph.contains("xfade=transition=fade:duration=0.500:offset=3.500"));
        assert!(graph.contains("[vout]") && graph.contains("[aout]"));
    }

    #[test]
    fn filtergraph_single_segment_and_concat() {
        let single = [segment(0.0, 5.0, 1.0, "fade", 0.5)];
        let graph = build_filtergraph(&single, &[source(true)]);
        assert!(graph.contains("[v0]null[vout]"));
        assert!(graph.contains("[a0]anull[aout]"));
        assert!(!graph.contains("xfade"));

        let pair = [
            segment(0.0, 5.0, 1.0, "none", 0.5),
            segment(0.0, 5.0, 1.0, "none", 0.5),
        ];
        let graph = build_filtergraph(&pair, &[source(true), source(true)]);
        assert!(graph.contains("concat=n=2:v=1:a=0[vout]"));
        assert!(!graph.contains("xfade"));
    }

    #[test]
    fn audio_only_graph_has_no_video_filters() {
        let segments = [
            segment(0.0, 4.0, 1.0, "fade", 0.5),
            segment(0.0, 4.0, 1.0, "none", 0.5),
        ];
        let graph = build_filtergraph_mode(&segments, &[source(true), source(true)], true);
        assert!(!graph.contains("xfade"), "tanpa video: {graph}");
        assert!(!graph.contains("[vout]"));
        assert!(graph.contains("acrossfade"));
        assert!(graph.contains("[aout]"));
    }

    #[test]
    fn atempo_chains_outside_half_to_double() {
        assert_eq!(atempo_chain(1.0), "atempo=1.000");
        assert_eq!(atempo_chain(4.0), "atempo=2.000,atempo=2.000");
        assert_eq!(atempo_chain(0.25), "atempo=0.500,atempo=0.500");
    }

    #[test]
    fn validation_rejects_bad_ranges() {
        assert!(validate_segments(&[]).is_err());
        let mut bad = segment(5.0, 5.05, 1.0, "none", 0.5);
        bad.source_path = std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert!(validate_segments(&[bad.clone()]).is_err(), "terlalu pendek");
        bad.end_seconds = 9.0;
        bad.speed = 9.0;
        assert!(validate_segments(&[bad.clone()]).is_err(), "kecepatan");
        bad.speed = 1.0;
        bad.volume = 3.0;
        assert!(validate_segments(&[bad.clone()]).is_err(), "volume");
        bad.volume = 1.0;
        bad.transition_after = "ledakan".to_string();
        assert!(validate_segments(&[bad.clone()]).is_err(), "transisi asing");
        // Transisi lebih panjang dari bagian terpendek ditolak.
        let mut a = segment(0.0, 2.0, 1.0, "fade", 2.0);
        a.source_path = bad.source_path.clone();
        let mut b = segment(0.0, 8.0, 1.0, "none", 0.5);
        b.source_path = bad.source_path.clone();
        assert!(validate_segments(&[a, b]).is_err(), "overlap kepanjangan");
    }
}
