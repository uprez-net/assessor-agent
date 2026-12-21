//! Assessor Agent's desktop shell (decision 0010, P14-T3). It starts and watches the `aa`
//! sidecar, passes JSON lines between it and the webview, keeps the one window, and opens native
//! dialogs through the dialog and opener plugins. It holds no product logic and no key.

mod args;
mod sidecar;
mod window;

use std::sync::Arc;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

use crate::args::LaunchArgs;
use crate::sidecar::{Sidecar, Status};

/// What the webview learns when it starts the engine.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Started {
    app_version: String,
    sidecar_version: String,
    launch: LaunchArgs,
}

/// Starts (or restarts) the engine, with the launch argument's data folder over the webview's.
#[tauri::command]
fn sidecar_start(
    app: AppHandle,
    sidecar: State<'_, Arc<Sidecar>>,
    launch: State<'_, LaunchArgs>,
    data_dir: Option<String>,
) -> Result<Started, Status> {
    let dir = launch
        .data_dir
        .clone()
        .or(data_dir.filter(|d| !d.is_empty()));
    let sidecar_version = sidecar.start(&app, dir)?;
    Ok(Started {
        app_version: app.package_info().version.to_string(),
        sidecar_version,
        launch: launch.inner().clone(),
    })
}

/// Passes one request line to the engine.
#[tauri::command]
fn sidecar_send(sidecar: State<'_, Arc<Sidecar>>, line: String) -> Result<(), String> {
    sidecar.send(&line)
}

/// Stops the engine (it locks the engagement first); with `quit`, then closes the app.
#[tauri::command]
fn sidecar_stop(app: AppHandle, sidecar: State<'_, Arc<Sidecar>>, quit: bool) {
    sidecar.stop();
    if quit {
        if let Some(window) = app.get_webview_window(window::MAIN) {
            window::save_state(&window);
        }
        app.exit(0);
    }
}

/// The app menu: About, Help, Lock, Switch engagement and Quit. Each goes to the webview, which
/// does it as the matching action (Quit locks first).
fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let item =
        |id: &str, text: &str, accel: Option<&str>| MenuItem::with_id(app, id, text, true, accel);
    let engagement = Submenu::with_items(
        app,
        "Engagement",
        true,
        &[
            &item("lock", "Lock", Some("CmdOrCtrl+Shift+L"))?,
            &item("switch", "Switch engagement…", None)?,
            &PredefinedMenuItem::separator(app)?,
            &item("quit", "Quit", Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &item("help", "Help and shortcuts", Some("F1"))?,
            &item("about", "About Assessor Agent", None)?,
        ],
    )?;
    Menu::with_items(app, &[&engagement, &help])
}

pub fn run() {
    let launch = args::parse(std::env::args().skip(1));
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window(window::MAIN) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Arc::new(Sidecar::default()))
        .manage(launch)
        .invoke_handler(tauri::generate_handler![
            sidecar_start,
            sidecar_send,
            sidecar_stop
        ])
        .setup(|app| {
            let handle = app.handle();
            handle.set_menu(menu(handle)?)?;
            window::build(handle)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let _ = app.emit("app://menu", event.id().0.clone());
        })
        .on_window_event(|window, event| {
            // Closing asks the webview first: work may be running, and quitting locks first.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.emit("app://close-requested", ());
            }
        })
        .build(tauri::generate_context!())
        .expect("the desktop app could not start");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Arc<Sidecar>>().stop();
        }
    });
}
