//! A phone session has its own WebView, origin, and private cookie jar. It
//! uses the phone's HTTPS login and writer lock directly, with no shell token,
//! local database, bridge permissions, or proxy in the data path.

use base64::{engine::general_purpose::STANDARD, Engine};
use risupost_server::app_shell::{PhoneWindow, PhoneWindowResult};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::webview::{NewWindowResponse, PlatformWebview};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const PREFIX: &str = "phone-";
static OPEN: Mutex<()> = Mutex::new(());

pub fn current(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|w| w.label().starts_with(PREFIX))
}

// Called on the embedded server's blocking pool, never on the UI thread.
pub fn open(app: &AppHandle, phone: PhoneWindow) -> PhoneWindowResult {
    let _guard = OPEN.lock().unwrap_or_else(|e| e.into_inner());
    let label = format!("{PREFIX}{}-{}", u32::from(phone.address), phone.fingerprint);
    if let Some(existing) = current(app) {
        if existing.label() != label {
            // Never navigate a running editor away from unsaved changes.
            return PhoneWindowResult::OtherWindow;
        }
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return PhoneWindowResult::Focused;
    }

    let url: Url = format!("https://{}:6137/", phone.address)
        .parse()
        .expect("IPv4 endpoint");
    let origin = url.origin();
    let external = app.clone();
    let builder = WebviewWindowBuilder::new(
        app,
        &label,
        WebviewUrl::External("about:blank".parse().unwrap()),
    );
    #[cfg(windows)]
    let builder = builder
        .window_classname(super::WINDOW_CLASSNAME)
        .additional_browser_args(&super::browser_args());
    let window = builder
        .title(format!("RisuPost · 휴대폰 서버 · {}", phone.address))
        .inner_size(1200.0, 800.0)
        .min_inner_size(360.0, 500.0)
        .incognito(true)
        .visible(false)
        .disable_drag_drop_handler()
        .initialization_script("window.__RISUPOST_PHONE_WINDOW__ = true;")
        .on_navigation(move |target| {
            target.as_str() == "about:blank"
                || matches!(target.scheme(), "blob" | "data")
                || (target.origin() == origin
                    && target.username().is_empty()
                    && target.password().is_none())
        })
        .on_new_window(move |target, _| {
            super::open_external(&external, &target);
            NewWindowResponse::Deny
        })
        .build();
    let Ok(window) = window else {
        return PhoneWindowResult::Failed;
    };

    // Register the exact certificate exception *before* the first request.
    // with_webview schedules the callback on the GUI thread.
    let (tx, rx) = mpsc::sync_channel(1);
    let installed = window
        .with_webview(move |view| {
            let _ = tx.send(install(&view, phone));
        })
        .is_ok()
        && rx.recv_timeout(Duration::from_secs(10)) == Ok(true);
    if !installed || window.navigate(url).is_err() || window.show().is_err() {
        let _ = window.destroy();
        return PhoneWindowResult::Failed;
    }
    let _ = window.set_focus();
    PhoneWindowResult::Opened
}

#[cfg(any(windows, test))]
fn matches_certificate(phone: &PhoneWindow, uri: &str, pem: &str) -> bool {
    let Ok(url) = Url::parse(uri) else {
        return false;
    };
    if !matches!(url.scheme(), "https" | "wss")
        || url.host_str().and_then(|s| s.parse().ok()) != Some(phone.address)
        || url.port() != Some(6137)
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return false;
    }
    let Some(data) = pem
        .trim()
        .strip_prefix("-----BEGIN CERTIFICATE-----")
        .and_then(|s| s.strip_suffix("-----END CERTIFICATE-----"))
    else {
        return false;
    };
    let encoded: String = data.split_ascii_whitespace().collect();
    STANDARD
        .decode(encoded)
        .is_ok_and(|der| der == phone.certificate)
}

#[cfg(windows)]
fn install(view: &PlatformWebview, phone: PhoneWindow) -> bool {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{take_pwstr, ServerCertificateErrorDetectedEventHandler};
    use windows_core::{Interface, PWSTR};

    // WebView2 scopes ALWAYS_ALLOW to the exact host and certificate in
    // this session. Never accept a replacement certificate or another host.
    unsafe {
        let Ok(core) = view
            .controller()
            .CoreWebView2()
            .and_then(|v| v.cast::<ICoreWebView2_14>())
        else {
            return false;
        };
        let handler =
            ServerCertificateErrorDetectedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                args.SetAction(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_CANCEL)?;
                let mut uri = PWSTR::null();
                args.RequestUri(&mut uri)?;
                let uri = take_pwstr(uri);
                let mut pem = PWSTR::null();
                args.ServerCertificate()?.ToPemEncoding(&mut pem)?;
                let pem = take_pwstr(pem);
                if matches_certificate(&phone, &uri, &pem) {
                    args.SetAction(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_ALWAYS_ALLOW)?;
                }
                Ok(())
            }));
        let mut token = 0i64;
        core.add_ServerCertificateErrorDetected(&handler, &mut token)
            .is_ok()
    }
}

#[cfg(target_os = "linux")]
fn install(view: &PlatformWebview, phone: PhoneWindow) -> bool {
    use webkit2gtk::{gio::TlsCertificate, WebContextExt, WebViewExt};
    let Some(context) = view.inner().context() else {
        return false;
    };
    if !context.is_ephemeral() {
        return false;
    }
    let encoded = STANDARD.encode(phone.certificate);
    let mut pem = String::from("-----BEGIN CERTIFICATE-----\n");
    for line in encoded.as_bytes().chunks(64) {
        pem.push_str(std::str::from_utf8(line).unwrap());
        pem.push('\n');
    }
    pem.push_str("-----END CERTIFICATE-----\n");
    let Ok(cert) = TlsCertificate::from_pem(&pem) else {
        return false;
    };
    context.allow_tls_certificate_for_host(&cert, &phone.address.to_string());
    true
}

#[cfg(not(any(windows, target_os = "linux")))]
fn install(_: &PlatformWebview, _: PhoneWindow) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exception_is_only_for_the_confirmed_leaf_and_phone() {
        let phone = PhoneWindow {
            address: "100.64.0.1".parse().unwrap(),
            certificate: vec![1, 2, 3],
            fingerprint: String::new(),
        };
        let pem = "-----BEGIN CERTIFICATE-----\r\nAQID\r\n-----END CERTIFICATE-----\r\n";
        let login = "https://100.64.0.1:6137/browser-login";
        assert!(matches_certificate(&phone, login, pem));
        assert!(matches_certificate(&phone, "wss://100.64.0.1:6137/ws", pem));
        assert!(!matches_certificate(
            &phone,
            login,
            &pem.replace("AQID", "AQIE")
        ));
        for other in [
            "https://100.64.0.2:6137/",
            "http://100.64.0.1:6137/",
            "https://100.64.0.1:443/",
            "https://100.64.0.1:6137@example.org/",
            "https://100.64.0.1:6137.evil/",
        ] {
            assert!(!matches_certificate(&phone, other, pem));
        }
    }
}
