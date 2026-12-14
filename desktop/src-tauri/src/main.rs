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
    let mut service = state.lock().map_err(|_| "服务不可用")?;
    if service.paused {
        return Err("本地服务已暂停，请从托盘恢复".into());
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
        .map_err(|_| "无法启动 Python，请设置 PIXEN_PYTHON")?;
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    let data: serde_json::Value = serde_json::from_str(&line)
        .map_err(|_| "未能加载 Pixen Core，请执行 uv sync --extra cpu")?;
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

fn main() {
    let app = tauri::Builder::default()
        .manage(Mutex::new(Service::default()))
        .invoke_handler(tauri::generate_handler![connection])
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
            let show = MenuItem::with_id(app, "open", "打开 Pixen", true, None::<&str>)?;
            let capture = MenuItem::with_id(app, "capture", "截图并导入", true, None::<&str>)?;
            let pause = MenuItem::with_id(app, "pause", "暂停本地服务", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &capture, &pause, &quit])?;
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
                        let _ = pause.set_text(if current.paused {
                            "恢复本地服务"
                        } else {
                            "暂停本地服务"
                        });
                        let _ = capture.set_enabled(!current.paused);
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
