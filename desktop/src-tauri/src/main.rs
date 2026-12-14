#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    io::{BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Default)]
struct Service {
    process: Option<(Child, serde_json::Value)>,
    paused: bool,
}

impl Service {
    fn stop(&mut self) {
        if let Some((mut child, _)) = self.process.take() {
            drop(child.stdin.take());
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        }
    }
}

#[tauri::command]
async fn connection(state: State<'_, Mutex<Service>>) -> Result<serde_json::Value, String> {
    let mut service = state.lock().map_err(|_| "SERVICE_FAILED")?;
    if service.paused {
        return Err("SERVICE_PAUSED".into());
    }
    if let Some((child, data)) = &mut service.process {
        if matches!(child.try_wait(), Ok(None)) {
            return Ok(data.clone());
        }
    }
    // For a checkout build, find the venv relative to target/{debug,release}.
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let package = executable.ancestors().nth(3);
    let is_checkout = package
        .and_then(|p| p.file_name())
        .is_some_and(|n| n == "src-tauri");
    let local = package
        .unwrap_or(&executable)
        .join("../../.venv")
        .join(if cfg!(windows) {
            "Scripts/python.exe"
        } else {
            "bin/python"
        });
    let python = std::env::var_os("PIXEN_PYTHON")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            if is_checkout && local.is_file() {
                local
            } else {
                "python".into()
            }
        });
    let mut command = Command::new(python);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .args(["-I", "-m", "pixen.cli", "serve"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "PYTHON_START_FAILED")?;
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    let data: serde_json::Value = serde_json::from_str(&line).map_err(|_| "CORE_FAILED")?;
    service.process = Some((child, data.clone()));
    Ok(data)
}

fn open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

// The native tray and the webview share the same offline dictionaries.
fn tray_text(locale: &str) -> std::collections::HashMap<String, String> {
    let json = match locale {
        "zh-CN" => include_str!("../../src/locales/zh-CN.json"),
        "ja" => include_str!("../../src/locales/ja.json"),
        _ => include_str!("../../src/locales/en.json"),
    };
    serde_json::from_str(json).expect("invalid Pixen locale")
}

struct TrayItems {
    text: std::collections::HashMap<String, String>,
    open: MenuItem<tauri::Wry>,
    capture: MenuItem<tauri::Wry>,
    pause: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

impl TrayItems {
    fn set_paused(&self, paused: bool) -> tauri::Result<()> {
        self.capture.set_enabled(!paused)?;
        self.pause
            .set_text(&self.text[if paused { "trayResume" } else { "trayPause" }])
    }

    fn translate(&mut self, locale: &str) -> tauri::Result<()> {
        self.text = tray_text(locale);
        self.open.set_text(&self.text["trayOpen"])?;
        self.capture.set_text(&self.text["trayCapture"])?;
        self.quit.set_text(&self.text["trayQuit"])?;
        self.set_paused(!self.capture.is_enabled()?)
    }
}

// Language changes must not wait for the Python process to finish starting.
#[tauri::command]
fn set_language(locale: String, items: State<'_, Mutex<TrayItems>>) -> Result<(), String> {
    items
        .lock()
        .map_err(|_| "TRAY_FAILED")?
        .translate(&locale)
        .map_err(|e| e.to_string())
}

fn main() {
    let app = tauri::Builder::default()
        .manage(Mutex::new(Service::default()))
        .invoke_handler(tauri::generate_handler![connection, set_language])
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = app.emit("capture", ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let _ = app.global_shortcut().register("CommandOrControl+Shift+X");
            let text = tray_text("en");
            let show = MenuItem::with_id(app, "open", &text["trayOpen"], true, None::<&str>)?;
            let capture =
                MenuItem::with_id(app, "capture", &text["trayCapture"], true, None::<&str>)?;
            let pause = MenuItem::with_id(app, "pause", &text["trayPause"], true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", &text["trayQuit"], true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &capture, &pause, &quit])?;
            app.manage(Mutex::new(TrayItems {
                text,
                open: show,
                capture,
                pause,
                quit,
            }));
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Pixen")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        open(tray.app_handle());
                    }
                })
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => open(app),
                    "capture" => {
                        let _ = app.emit("capture", ());
                    }
                    "pause" => {
                        let service = app.state::<Mutex<Service>>();
                        let mut current = service.lock().unwrap();
                        current.paused = !current.paused;
                        if current.paused {
                            current.stop();
                        }
                        if let Ok(items) = app.state::<Mutex<TrayItems>>().lock() {
                            let _ = items.set_paused(current.paused);
                        }
                        let _ = app.emit("paused", current.paused);
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Pixen failed to start");
    app.run(|handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            handle.state::<Mutex<Service>>().lock().unwrap().stop();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tray_follows_locale() {
        for (locale, open) in [
            ("en", "Open Pixen"),
            ("zh-CN", "打开 Pixen"),
            ("ja", "Pixen を開く"),
            ("invalid", "Open Pixen"),
        ] {
            let text = tray_text(locale);
            assert_eq!(text["trayOpen"], open);
            for key in ["trayQuit", "trayPause", "trayResume", "trayCapture"] {
                assert!(!text[key].is_empty());
            }
            assert_ne!(text["trayPause"], text["trayResume"]);
        }
    }
}
