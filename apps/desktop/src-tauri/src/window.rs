//! The one window: its size and position remembered (and nothing else), navigation pinned to the
//! bundled assets, no new windows, and the Windows webview's data and crash dumps kept out of the
//! way (decision 0010, Security model).

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow};

pub const MAIN: &str = "main";
const STATE_FILE: &str = "window.json";

/// Where the window was: the only thing the app remembers about it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WindowState {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub maximized: bool,
}

impl WindowState {
    /// A state worth restoring: a window big enough to use, not absurdly far off screen.
    pub fn plausible(&self) -> bool {
        (640..=16_384).contains(&self.width)
            && (480..=16_384).contains(&self.height)
            && self.x.abs() < 32_768
            && self.y.abs() < 32_768
    }
}

fn state_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(STATE_FILE))
}

fn load_state(app: &AppHandle) -> Option<WindowState> {
    let text = std::fs::read_to_string(state_path(app)?).ok()?;
    serde_json::from_str::<WindowState>(&text)
        .ok()
        .filter(WindowState::plausible)
}

/// Saves where the window is, so the next launch opens it there.
pub fn save_state(window: &WebviewWindow) {
    let (Ok(size), Ok(position), Ok(maximized)) = (
        window.outer_size(),
        window.outer_position(),
        window.is_maximized(),
    ) else {
        return;
    };
    let state = WindowState {
        width: size.width,
        height: size.height,
        x: position.x,
        y: position.y,
        maximized,
    };
    let Some(path) = state_path(window.app_handle()) else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(text) = serde_json::to_string(&state) {
        let _ = std::fs::write(path, text);
    }
}

/// True for the app's own pages only: Tauri serves the bundled assets from `tauri://localhost`
/// (macOS, Linux) or `http://tauri.localhost` (Windows). Anything else is refused.
pub fn allowed_navigation(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// Builds the window from the bundled `index.html`.
pub fn build(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let mut builder =
        tauri::WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
            .title("Assessor Agent")
            .inner_size(1280.0, 820.0)
            .min_inner_size(900.0, 600.0)
            .on_navigation(allowed_navigation)
            .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny);
    if cfg!(windows) {
        // WebView2 keeps its profile in the app's local data folder, and writes no crash dumps.
        if let Ok(dir) = app.path().app_local_data_dir() {
            builder = builder.data_directory(dir.join("webview"));
        }
        builder =
            builder.additional_browser_args("--disable-breakpad --disable-features=msWebOOUI");
    }
    let window = builder.build()?;
    if let Some(state) = load_state(app) {
        let _ = window.set_size(PhysicalSize::new(state.width, state.height));
        let _ = window.set_position(PhysicalPosition::new(state.x, state.y));
        if state.maximized {
            let _ = window.maximize();
        }
    }
    Ok(window)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_bundled_origin_is_navigable() {
        for ok in [
            "tauri://localhost/index.html",
            "http://tauri.localhost/#/review",
        ] {
            assert!(allowed_navigation(&Url::parse(ok).unwrap()), "{ok}");
        }
        for refused in [
            "https://example.com/",
            "http://localhost:1420/",
            "file:///etc/passwd",
            "tauri://evil/",
            "aa://deep-link",
        ] {
            assert!(
                !allowed_navigation(&Url::parse(refused).unwrap()),
                "{refused}"
            );
        }
    }

    #[test]
    fn refuses_a_remembered_state_that_could_hide_the_window() {
        let ok = WindowState {
            width: 1280,
            height: 800,
            x: 10,
            y: 10,
            maximized: false,
        };
        assert!(ok.plausible());
        assert!(!WindowState { width: 10, ..ok }.plausible());
        assert!(!WindowState { x: 1_000_000, ..ok }.plausible());
    }
}
