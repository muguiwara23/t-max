#include "mpvlib.h"
#include <QCoreApplication>
#include <QLibrary>

const Mpv &Mpv::lib() {
    static const Mpv m = [] {
        Mpv r;
        static QLibrary l;
#ifdef Q_OS_WIN
        l.setFileName(QCoreApplication::applicationDirPath() + QStringLiteral("/libmpv-2.dll"));
#else
        l.setFileNameAndVersion(QStringLiteral("mpv"), 2);
#endif
        if (!l.load()) {
            r.error = QStringLiteral("No se encontró mpv (%1).").arg(l.errorString());
            return r;
        }
        r.ok = true;
#define X(n)                                                                        \
    r.n = reinterpret_cast<decltype(&mpv_##n)>(l.resolve("mpv_" #n));               \
    if (!r.n) { r.ok = false; r.error = QStringLiteral("A mpv le falta mpv_" #n); }
        MPV_FUNCIONES(X)
#undef X
        return r;
    }();
    return m;
}
