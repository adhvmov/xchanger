//! The Tauri shell.
//!
//! Deliberately almost empty: every conversion runs in the webview via
//! WebAssembly, exactly as it does on the web. Nothing is bridged into Rust,
//! so the desktop build cannot develop behaviour the web build lacks — and
//! there is no IPC surface to secure.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running OmniConvert");
}
