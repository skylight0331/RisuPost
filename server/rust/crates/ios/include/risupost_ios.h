// C interface of librisupost_ios.a (server/rust/crates/ios/src/lib.rs).
// Keep in step with the Rust side. Used by the Swift shell through
// ios/RisuPost/RisuPost-Bridging-Header.h.
//
// Strings are UTF-8, NUL-terminated; the library copies what it keeps, so
// the caller may free its strings right after a call returns.
#ifndef RISUPOST_IOS_H
#define RISUPOST_IOS_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Called from server threads (never the main thread): hop to the main queue.
typedef void (*risupost_ios_notify_fn)(const char *title, const char *body);
typedef void (*risupost_ios_open_url_fn)(const char *url);

// Logging to <data_dir>/logs/server.log and stderr. Call once, first.
void risupost_ios_init(const char *data_dir);

// Starts the server in this process and blocks until it listens on
// 127.0.0.1. Tries preferred_port, preferred_port + 1, ... (port_attempts
// ports). app_zip: payload.zip in the app bundle (the screen, entries under
// dist/). shell_token: per-launch secret the page signs in with
// (window.__RISUPOST_SHELL__). Returns the port, or -1 on failure
// (risupost_ios_last_error). A server already running returns its port.
int32_t risupost_ios_start(const char *data_dir,
                           const char *app_zip,
                           uint16_t preferred_port,
                           uint16_t port_attempts,
                           const char *shell_token,
                           const char *device_name,
                           const char *app_version);

// Saves pending data (flush + WAL checkpoint) and stops; waits up to
// timeout_ms. true = finished. A shutdown that times out keeps going in the
// background and the next start waits for it.
bool risupost_ios_stop(uint64_t timeout_ms);

// The running server's port, 0 when none runs.
int32_t risupost_ios_port(void);

// Writes pending (debounced) saves to disk now; waits up to timeout_ms.
// Call when the app goes to the background. true = done.
bool risupost_ios_flush(uint64_t timeout_ms);

// The app's screen is showing (true) or the app is in the background (false).
void risupost_ios_set_visible(bool visible);

// Memory warning: drop rebuildable caches and return freed heap.
void risupost_ios_release_memory(void);

// A file opened with the app. path: the shell's copy (absolute); name: the
// original file name, which decides the type (.charx .png .risum .risup).
// true = the page will be offered it (/api/app/page-events).
bool risupost_ios_open_file(const char *path, const char *name);

// Native callbacks; NULL unsets one.
void risupost_ios_set_callbacks(risupost_ios_notify_fn notify, risupost_ios_open_url_fn open_url);

// One line from the shell into the server log ("[Shell] ...").
void risupost_ios_log(const char *message);

// Copies the last error into buf (NUL-terminated, cut to fit on a UTF-8
// boundary). Returns the full length in bytes, without the NUL.
size_t risupost_ios_last_error(char *buf, size_t capacity);

#ifdef __cplusplus
}
#endif

#endif
