//! Shared helpers for the Python sidecars (Audio, Clipper).
//!
//! Two jobs:
//! - Locate a sidecar's `cli.py`: explicit env override first, then the
//!   Tauri resource dir (bundled installer layout
//!   `sidecars/<name>/cli.py`), then working-directory / executable
//!   ancestors and the compile-time manifest dir (dev runs).
//! - Find a working Python 3 interpreter. Candidate order:
//!   `LEMO_PYTHON`, the Windows `py -3` launcher, `python`, then
//!   `python3` last because on Windows that name is often the Microsoft
//!   Store stub. Every candidate is validated by actually running it
//!   and checking it reports Python 3.x; stubs that print nothing or
//!   fail are rejected instead of being spawned for real work.

use std::path::PathBuf;
use std::process::Command;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PythonCandidate {
    pub program: String,
    pub prefix_args: Vec<String>,
}

impl PythonCandidate {
    fn new(program: &str, prefix_args: &[&str]) -> Self {
        Self {
            program: program.to_string(),
            prefix_args: prefix_args.iter().map(|arg| arg.to_string()).collect(),
        }
    }

    pub fn label(&self) -> String {
        if self.prefix_args.is_empty() {
            self.program.clone()
        } else {
            format!("{} {}", self.program, self.prefix_args.join(" "))
        }
    }

    pub fn command(&self) -> Command {
        let mut command = Command::new(&self.program);
        command.args(&self.prefix_args);
        command
    }
}

/// Candidate interpreters in priority order. `LEMO_PYTHON` may point at
/// the `py` launcher, in which case `-3` is added automatically.
pub fn python_candidates() -> Vec<PythonCandidate> {
    let mut candidates = Vec::new();
    if let Ok(python) = std::env::var("LEMO_PYTHON") {
        let python = python.trim().to_string();
        if !python.is_empty() {
            let stem = std::path::Path::new(&python)
                .file_stem()
                .and_then(|stem| stem.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if stem == "py" {
                candidates.push(PythonCandidate::new(&python, &["-3"]));
            } else {
                candidates.push(PythonCandidate::new(&python, &[]));
            }
        }
    }
    candidates.push(PythonCandidate::new("py", &["-3"]));
    candidates.push(PythonCandidate::new("python", &[]));
    candidates.push(PythonCandidate::new("python3", &[]));
    candidates
}

/// Parse `Python 3.12.3`-style version output. Returns (major, minor).
pub fn parse_python_version(output: &str) -> Option<(u32, u32)> {
    let rest = output.trim().strip_prefix("Python ")?;
    let mut parts = rest.split(|c: char| c == '.' || c.is_whitespace());
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = parts.next()?.parse().ok()?;
    Some((major, minor))
}

/// The Microsoft Store stub lives under `WindowsApps` and either fails
/// or prints nothing useful; a real Store-installed Python also lives
/// there but answers `--version` correctly, so only reject the
/// combination of a WindowsApps path with a failed version check.
pub fn is_store_stub(executable_path: &str, version_ok: bool) -> bool {
    !version_ok
        && executable_path
            .replace('/', "\\")
            .to_ascii_lowercase()
            .contains("\\windowsapps\\")
}

fn validate_candidate(candidate: &PythonCandidate) -> Result<(), String> {
    let output = candidate
        .command()
        .args([
            "-c",
            "import sys; print('Python %d.%d.%d' % sys.version_info[:3]); \
             print(sys.executable)",
        ])
        .output()
        .map_err(|error| format!("{}: {error}", candidate.label()))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut lines = stdout.lines();
    let version_line = lines.next().unwrap_or("");
    let executable = lines.next().unwrap_or("");
    let version = parse_python_version(version_line);
    let version_ok = output.status.success() && matches!(version, Some((3, _)));
    if is_store_stub(executable, version_ok) {
        return Err(format!(
            "{}: Microsoft Store stub ({executable}), not a real interpreter",
            candidate.label()
        ));
    }
    if !version_ok {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = if stderr.trim().is_empty() {
            stdout.trim().to_string()
        } else {
            stderr.trim().to_string()
        };
        return Err(format!(
            "{}: not a working Python 3 ({})",
            candidate.label(),
            if detail.is_empty() {
                "no output".to_string()
            } else {
                detail
            }
        ));
    }
    Ok(())
}

/// First candidate that proves it is a working Python 3.
pub fn find_python() -> Result<PythonCandidate, String> {
    let mut errors = Vec::new();
    for candidate in python_candidates() {
        match validate_candidate(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(error) => errors.push(error),
        }
    }
    Err(format!(
        "Python 3 was not found. Tried: {}. Install Python 3 (on Windows \
         use the python.org installer so the `py` launcher exists), or set \
         LEMO_PYTHON to the interpreter path.",
        errors.join("; ")
    ))
}

/// Locate `sidecars/<name>/cli.py`. `relative_dir` is e.g.
/// `sidecars/voice-audio`; `env_var` is its override variable.
pub fn sidecar_cli_path(
    app: Option<&tauri::AppHandle>,
    env_var: &str,
    relative_dir: &str,
) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = std::env::var(env_var) {
        candidates.push(PathBuf::from(dir).join("cli.py"));
    }
    if let Some(app) = app {
        use tauri::Manager;
        if let Ok(resource_dir) = app.path().resource_dir() {
            candidates.push(resource_dir.join(relative_dir).join("cli.py"));
            // Defensive: some bundle layouts flatten the mapping target.
            if let Some(name) = relative_dir.rsplit('/').next() {
                candidates.push(resource_dir.join(name).join("cli.py"));
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(relative_dir).join("cli.py"));
        candidates.push(cwd.join("..").join(relative_dir).join("cli.py"));
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|parent| parent.to_path_buf());
        for _ in 0..4 {
            if let Some(current) = dir {
                candidates.push(current.join(relative_dir).join("cli.py"));
                dir = current.parent().map(|parent| parent.to_path_buf());
            }
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join(relative_dir)
            .join("cli.py"),
    );
    candidates
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or_else(|| {
            format!(
                "Sidecar not found ({relative_dir}/cli.py). \
                 Set {env_var} to its folder."
            )
        })
}

#[cfg(test)]
mod tests {
    use super::{is_store_stub, parse_python_version, python_candidates};

    #[test]
    fn candidate_order_puts_launcher_before_python3() {
        // LEMO_PYTHON may be set in the environment; check the tail order.
        let labels: Vec<String> = python_candidates()
            .iter()
            .map(|candidate| candidate.label())
            .collect();
        let tail = &labels[labels.len() - 3..];
        assert_eq!(tail, ["py -3", "python", "python3"]);
    }

    #[test]
    fn parses_python_versions() {
        assert_eq!(parse_python_version("Python 3.12.3"), Some((3, 12)));
        assert_eq!(parse_python_version("Python 3.9.18\n"), Some((3, 9)));
        assert_eq!(parse_python_version("Python 2.7.18"), Some((2, 7)));
        assert_eq!(parse_python_version(""), None);
        assert_eq!(parse_python_version("not python"), None);
    }

    #[test]
    fn store_stub_needs_windowsapps_and_failed_version() {
        assert!(is_store_stub(
            r"C:\Users\me\AppData\Local\Microsoft\WindowsApps\python3.exe",
            false
        ));
        assert!(!is_store_stub(
            r"C:\Users\me\AppData\Local\Microsoft\WindowsApps\python3.exe",
            true
        ));
        assert!(!is_store_stub(r"C:\Python312\python.exe", false));
    }
}
