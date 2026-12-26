//! Permissões do sistema: estado atual, pedido nativo e atalho para a tela certa dos Ajustes.
//!
//! No macOS o pedido sai do próprio aplicativo (AVFoundation e UserNotifications), então a pergunta
//! do sistema aparece na hora do clique e o app entra na lista de Privacidade e Segurança.

use serde::Serialize;

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    Granted,
    Denied,
    Prompt,
}

#[derive(Serialize)]
pub struct PermissionStatus {
    mic: Permission,
    camera: Permission,
    media: Permission,
    notify: Permission,
}

#[cfg(target_os = "macos")]
mod mac {
    use super::Permission;
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::{class, msg_send};
    use objc2_foundation::{NSBundle, NSString};
    use std::ptr::NonNull;
    use std::sync::mpsc;
    use std::time::Duration;

    #[link(name = "AVFoundation", kind = "framework")]
    extern "C" {
        static AVMediaTypeAudio: &'static NSString;
        static AVMediaTypeVideo: &'static NSString;
    }
    #[link(name = "UserNotifications", kind = "framework")]
    extern "C" {}

    /// Tempo para a pessoa responder à pergunta do sistema antes de devolver o estado atual.
    const ANSWER: Duration = Duration::from_secs(180);

    fn media_type(kind: &str) -> Option<(&'static NSString, &'static str)> {
        // SAFETY: constantes exportadas pelo AVFoundation, válidas durante todo o processo.
        match kind {
            "mic" => Some((unsafe { AVMediaTypeAudio }, "NSMicrophoneUsageDescription")),
            "camera" => Some((unsafe { AVMediaTypeVideo }, "NSCameraUsageDescription")),
            _ => None,
        }
    }

    /// Pedir acesso sem o texto de uso no Info.plist faz o macOS encerrar o processo.
    fn declares(key: &str) -> bool {
        let key = NSString::from_str(key);
        let value: Option<Retained<AnyObject>> =
            unsafe { msg_send![&*NSBundle::mainBundle(), objectForInfoDictionaryKey: &*key] };
        value.is_some()
    }

    fn media_status(kind: &str) -> Permission {
        let Some((media, _)) = media_type(kind) else {
            return Permission::Prompt;
        };
        let status: isize =
            unsafe { msg_send![class!(AVCaptureDevice), authorizationStatusForMediaType: media] };
        match status {
            3 => Permission::Granted,
            0 => Permission::Prompt,
            _ => Permission::Denied,
        }
    }

    /// Central de notificações; só existe dentro de um .app (fora dele a chamada derruba o processo).
    fn notification_center() -> Option<Retained<AnyObject>> {
        let bundle = NSBundle::mainBundle();
        let path = bundle.bundlePath().to_string();
        if !path.ends_with(".app") || bundle.bundleIdentifier().is_none() {
            return None;
        }
        let class = AnyClass::get(c"UNUserNotificationCenter")?;
        unsafe { msg_send![class, currentNotificationCenter] }
    }

    fn notify_status() -> Permission {
        let Some(center) = notification_center() else {
            return Permission::Prompt;
        };
        let (tx, rx) = mpsc::channel::<isize>();
        let done = RcBlock::new(move |settings: NonNull<AnyObject>| {
            let status: isize = unsafe { msg_send![settings.as_ref(), authorizationStatus] };
            let _ = tx.send(status);
        });
        let _: () =
            unsafe { msg_send![&*center, getNotificationSettingsWithCompletionHandler: &*done] };
        match rx.recv_timeout(Duration::from_secs(3)) {
            Ok(0) | Err(_) => Permission::Prompt,
            Ok(1) => Permission::Denied,
            Ok(_) => Permission::Granted,
        }
    }

    pub fn status(kind: &str) -> Permission {
        match kind {
            "mic" | "camera" => media_status(kind),
            "notify" => notify_status(),
            // Arquivos escolhidos na janela de abrir já vêm liberados; as pastas protegidas são
            // perguntadas pelo macOS no primeiro uso, com os textos do Info.plist.
            _ => Permission::Granted,
        }
    }

    pub fn request(kind: &str) -> Result<Permission, String> {
        if status(kind) != Permission::Prompt {
            return Ok(status(kind));
        }
        let (tx, rx) = mpsc::channel::<()>();
        if let Some((media, usage)) = media_type(kind) {
            if !declares(usage) {
                return Err(format!("{usage} ausente no Info.plist"));
            }
            let done = RcBlock::new(move |_granted: Bool| {
                let _ = tx.send(());
            });
            let _: () = unsafe {
                msg_send![
                    class!(AVCaptureDevice),
                    requestAccessForMediaType: media,
                    completionHandler: &*done
                ]
            };
        } else if let Some(center) = notification_center() {
            let done = RcBlock::new(move |_granted: Bool, _error: *mut AnyObject| {
                let _ = tx.send(());
            });
            let options: usize = 1 | 2 | 4; // ícone, som e aviso
            let _: () = unsafe {
                msg_send![
                    &*center,
                    requestAuthorizationWithOptions: options,
                    completionHandler: &*done
                ]
            };
        } else {
            return Ok(Permission::Prompt);
        }
        let _ = rx.recv_timeout(ANSWER);
        Ok(status(kind))
    }

    pub fn open_settings(kind: &str) -> Result<(), String> {
        let url = match kind {
            "mic" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone".into(),
            "camera" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera".into(),
            "notify" => {
                let id = NSBundle::mainBundle()
                    .bundleIdentifier()
                    .map(|id| id.to_string())
                    .unwrap_or_default();
                // O endereço mudou no macOS 13, com o novo "Ajustes do Sistema".
                if std::path::Path::new("/System/Applications/System Settings.app").exists() {
                    format!("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id={id}")
                } else {
                    format!("x-apple.systempreferences:com.apple.preference.notifications?id={id}")
                }
            }
            _ => "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders".into(),
        };
        let status = std::process::Command::new("/usr/bin/open")
            .arg(url)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err("Não foi possível abrir os Ajustes do Sistema.".into())
        }
    }

    pub fn notify(title: &str, body: &str) -> bool {
        if notify_status() != Permission::Granted {
            return false;
        }
        let (Some(center), Some(content_class), Some(request_class)) = (
            notification_center(),
            AnyClass::get(c"UNMutableNotificationContent"),
            AnyClass::get(c"UNNotificationRequest"),
        ) else {
            return false;
        };
        let (title, body) = (NSString::from_str(title), NSString::from_str(body));
        unsafe {
            let content: Retained<AnyObject> = msg_send![content_class, new];
            let _: () = msg_send![&*content, setTitle: &*title];
            let _: () = msg_send![&*content, setBody: &*body];
            let no_trigger: *const AnyObject = std::ptr::null();
            let request: Retained<AnyObject> = msg_send![
                request_class,
                requestWithIdentifier: &*title,
                content: &*content,
                trigger: no_trigger
            ];
            let no_handler: Option<&block2::Block<dyn Fn(*mut AnyObject)>> = None;
            let _: () = msg_send![
                &*center,
                addNotificationRequest: &*request,
                withCompletionHandler: no_handler
            ];
        }
        true
    }
}

/// Estado de cada permissão, lido do sistema (nunca de uma resposta guardada).
#[tauri::command(async)]
pub fn permission_status() -> PermissionStatus {
    #[cfg(target_os = "macos")]
    let status = mac::status;
    #[cfg(not(target_os = "macos"))]
    let status = |_: &str| Permission::Prompt;
    PermissionStatus {
        mic: status("mic"),
        camera: status("camera"),
        media: status("media"),
        notify: status("notify"),
    }
}

/// Mostra a pergunta do sistema (se ainda não foi respondida) e devolve o estado depois da resposta.
#[tauri::command(async)]
pub fn permission_request(kind: String) -> Result<Permission, String> {
    #[cfg(target_os = "macos")]
    return mac::request(&kind);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = kind;
        Ok(Permission::Prompt)
    }
}

/// Abre a tela dos Ajustes do Sistema referente à permissão.
#[tauri::command(async)]
pub fn permission_open_settings(kind: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return mac::open_settings(&kind);
    #[cfg(target_os = "windows")]
    {
        let page = match kind.as_str() {
            "mic" => "ms-settings:privacy-microphone",
            "camera" => "ms-settings:privacy-webcam",
            "notify" => "ms-settings:notifications",
            _ => "ms-settings:privacy",
        };
        std::process::Command::new("explorer.exe")
            .arg(page)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = kind;
        Err("Abra as configurações de privacidade do seu sistema.".into())
    }
}

/// Aviso do sistema (nova versão, exportação concluída). Falso quando não foi autorizado.
#[tauri::command(async)]
pub fn system_notify(app: tauri::AppHandle, title: String, body: String) -> bool {
    #[cfg(target_os = "macos")]
    {
        let _ = app;
        mac::notify(&title, &body)
    }
    #[cfg(not(target_os = "macos"))]
    {
        use tauri_plugin_notification::NotificationExt;
        app.notification().builder().title(title).body(body).show().is_ok()
    }
}
