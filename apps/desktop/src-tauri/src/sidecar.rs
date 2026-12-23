//! The `aa` sidecar (decision 0010): found where the installer placed it, checked to be the
//! app's own version, started with `aa __gui`, and watched. Its stdout lines go to the webview
//! as they are; the webview's request lines go to its stdin as they are. There is no product
//! logic here: Rust never reads a request or an event beyond its line framing.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// The longest request line the shell passes on, as the sidecar takes (`GUI_MAX_LINE`).
pub const MAX_LINE: usize = 1_048_576;
/// How long a stopped sidecar has to lock the engagement and end before it is killed.
const STOP_WAIT: Duration = Duration::from_secs(15);

const EXE: &str = if cfg!(windows) { "aa.exe" } else { "aa" };

/// What the webview hears about the sidecar besides its lines.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum Status {
    /// Running; `restarted` after it died once and was started again.
    Running { restarted: bool },
    /// It died a second time: the engagement is locked, and only the assessor restarts it.
    Stopped,
    /// No `aa` where the installer puts it.
    Missing,
    /// The `aa` found is not the app's version.
    Mismatch { app: String, sidecar: String },
}

/// The folders an installer puts the release tree in (decision 0009), newest layout first. The
/// app's own folder comes first of all (the developer build puts `aa` beside it), then the folder
/// above it: every installer puts the app in `desktop/` inside the CLI's own install folder.
fn install_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            roots.push(dir.to_path_buf());
            if let Some(parent) = dir.parent() {
                roots.push(parent.to_path_buf());
            }
            // Inside a macOS bundle: Assessor Agent.app/Contents/MacOS, with the engine in Resources.
            roots.push(dir.join("..").join("Resources"));
        }
    }
    if cfg!(target_os = "macos") {
        roots.push(PathBuf::from("/usr/local/assessor-agent"));
    } else if cfg!(target_os = "linux") {
        roots.push(PathBuf::from("/opt/assessor-agent"));
        roots.push(PathBuf::from("/usr/local/lib/assessor-agent"));
        if let Some(home) = std::env::var_os("HOME") {
            roots.push(Path::new(&home).join(".local/lib/assessor-agent"));
        }
    }
    roots
}

/// `aa` directly in `root`, or in its one target folder (`bun-<platform>/aa`).
fn in_root(root: &Path) -> Option<PathBuf> {
    let direct = root.join(EXE);
    if direct.is_file() {
        return Some(direct);
    }
    let mut found: Vec<PathBuf> = std::fs::read_dir(root)
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with("bun-"))
        })
        .map(|dir| dir.join(EXE))
        .filter(|path| path.is_file())
        .collect();
    found.sort();
    found.into_iter().next()
}

/// Where the engine is: a debug build may name it in `AA_DESKTOP_SIDECAR`; a release build only
/// takes the installer's places, so nothing in the environment can swap the engine.
pub fn locate() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        if let Some(path) = std::env::var_os("AA_DESKTOP_SIDECAR") {
            return Some(PathBuf::from(path));
        }
    }
    install_roots().iter().find_map(|root| in_root(root))
}

/// A command that runs the engine at `path`. `aa` is a console program, so on Windows it is told
/// to open no console window; the parse workers it starts share its hidden console (#290).
fn engine_command(path: &Path) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// The version `aa --version` prints, trimmed.
pub fn version_of(path: &Path) -> Option<String> {
    let output = engine_command(path)
        .arg("--version")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// True when a request line may go to the sidecar: one line, not too long.
pub fn sendable(line: &str) -> bool {
    !line.is_empty() && line.len() <= MAX_LINE && !line.contains(['\n', '\r'])
}

struct Running {
    child: Child,
    stdin: ChildStdin,
}

/// The sidecar process and what the supervisor needs to start it again.
#[derive(Default)]
pub struct Sidecar {
    running: Mutex<Option<Running>>,
    path: Mutex<Option<PathBuf>>,
    data_dir: Mutex<Option<String>>,
    /// Set while the shell itself stops the sidecar, so its end is not a crash.
    stopping: Mutex<bool>,
    crashes: Mutex<u32>,
    /// Which spawn is current: a watcher of an earlier one never touches a later one.
    generation: Mutex<u64>,
}

impl Sidecar {
    /// Checks and starts `aa __gui`; returns its version. A running one is stopped first.
    pub fn start(
        self: &Arc<Self>,
        app: &AppHandle,
        data_dir: Option<String>,
    ) -> Result<String, Status> {
        self.stop();
        let path = locate().ok_or(Status::Missing)?;
        let app_version = app.package_info().version.to_string();
        let sidecar_version = version_of(&path).unwrap_or_default();
        if sidecar_version != app_version {
            return Err(Status::Mismatch {
                app: app_version,
                sidecar: sidecar_version,
            });
        }
        *self.path.lock().unwrap() = Some(path);
        *self.data_dir.lock().unwrap() = data_dir;
        *self.crashes.lock().unwrap() = 0;
        self.spawn(app).map_err(|_| Status::Missing)?;
        Ok(sidecar_version)
    }

    fn spawn(self: &Arc<Self>, app: &AppHandle) -> std::io::Result<()> {
        let path = self
            .path
            .lock()
            .unwrap()
            .clone()
            .ok_or(std::io::ErrorKind::NotFound)?;
        let mut command = engine_command(&path);
        command.arg("__gui");
        if let Some(dir) = self.data_dir.lock().unwrap().as_ref() {
            command.arg("--data-dir").arg(dir);
        }
        // stderr is dropped: the engine writes warnings there, and they need no window.
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let stdin = child.stdin.take().ok_or(std::io::ErrorKind::BrokenPipe)?;
        let stdout = child.stdout.take().ok_or(std::io::ErrorKind::BrokenPipe)?;
        *self.stopping.lock().unwrap() = false;
        *self.running.lock().unwrap() = Some(Running { child, stdin });
        let generation = {
            let mut current = self.generation.lock().unwrap();
            *current += 1;
            *current
        };
        let watcher = Arc::clone(self);
        let app = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                match line {
                    Ok(line) => {
                        let _ = app.emit("sidecar://line", line);
                    }
                    Err(_) => break,
                }
            }
            watcher.ended(&app, generation);
        });
        Ok(())
    }

    /// The sidecar's stdout closed: it ended. Started once again after a first crash; after a
    /// second, the webview shows that the engine stopped and the engagement is locked.
    fn ended(self: &Arc<Self>, app: &AppHandle, generation: u64) {
        if *self.generation.lock().unwrap() != generation {
            return;
        }
        if let Some(mut running) = self.running.lock().unwrap().take() {
            let _ = running.child.wait();
        }
        if *self.stopping.lock().unwrap() {
            return;
        }
        let crashes = {
            let mut count = self.crashes.lock().unwrap();
            *count += 1;
            *count
        };
        let status = if crashes == 1 && self.spawn(app).is_ok() {
            Status::Running { restarted: true }
        } else {
            Status::Stopped
        };
        let _ = app.emit("sidecar://status", status);
    }

    /// Writes one request line to the sidecar's stdin.
    pub fn send(&self, line: &str) -> Result<(), String> {
        if !sendable(line) {
            return Err("not one request line".into());
        }
        let mut running = self.running.lock().unwrap();
        let running = running.as_mut().ok_or("the engine is not running")?;
        running
            .stdin
            .write_all(format!("{line}\n").as_bytes())
            .and_then(|()| running.stdin.flush())
            .map_err(|_| "the engine is not running".to_string())
    }

    /// Closes the sidecar's stdin, so it locks the engagement (audited) and ends; kills it if it
    /// has not ended in time.
    pub fn stop(&self) {
        *self.stopping.lock().unwrap() = true;
        let Some(Running { mut child, stdin }) = self.running.lock().unwrap().take() else {
            return;
        };
        drop(stdin);
        let deadline = Instant::now() + STOP_WAIT;
        while Instant::now() < deadline {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_single_lines_are_sent() {
        assert!(sendable(r#"{"id":1,"request":"cancel"}"#));
        assert!(!sendable(""));
        assert!(!sendable("a\nb"));
        assert!(!sendable("a\rb"));
        assert!(!sendable(&"x".repeat(MAX_LINE + 1)));
    }

    #[test]
    fn finds_aa_in_a_target_folder_of_an_install_root() {
        let root = std::env::temp_dir().join(format!("aa-desktop-test-{}", std::process::id()));
        let target = root.join("bun-test-target");
        std::fs::create_dir_all(&target).unwrap();
        assert_eq!(in_root(&root), None);
        std::fs::write(target.join(EXE), b"").unwrap();
        assert_eq!(in_root(&root), Some(target.join(EXE)));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn statuses_serialise_for_the_webview() {
        let mismatch = Status::Mismatch {
            app: "0.3.0".into(),
            sidecar: "0.2.2".into(),
        };
        assert_eq!(
            serde_json::to_string(&mismatch).unwrap(),
            r#"{"state":"mismatch","app":"0.3.0","sidecar":"0.2.2"}"#
        );
        assert_eq!(
            serde_json::to_string(&Status::Running { restarted: true }).unwrap(),
            r#"{"state":"running","restarted":true}"#
        );
    }
}
