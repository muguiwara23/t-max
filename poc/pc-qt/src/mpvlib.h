// libmpv cargada al abrir la app (sin enlazarla): el mismo programa sirve con el mpv del sistema en Linux y con el
// libmpv-2.dll que va junto al .exe en Windows. Las cabeceras (licencia ISC) están en terceros/mpv.
#pragma once
#include <QString>
#include "client.h"
#include "render_gl.h"

#define MPV_FUNCIONES(X) \
    X(client_api_version) X(create) X(initialize) X(terminate_destroy) X(set_option_string) X(command) X(command_async) \
    X(set_property_string) X(get_property_string) X(get_property) X(set_property_async) X(observe_property) X(free) \
    X(wait_event) X(set_wakeup_callback) X(error_string) X(request_log_messages) \
    X(render_context_create) X(render_context_set_update_callback) X(render_context_render) \
    X(render_context_update) X(render_context_report_swap) X(render_context_free)

struct Mpv {
#define X(n) decltype(&mpv_##n) n = nullptr;
    MPV_FUNCIONES(X)
#undef X
    bool ok = false;
    QString error;
    static const Mpv &lib();
};
