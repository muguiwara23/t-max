#include "registro.h"
#include <QCoreApplication>
#include <QDateTime>
#include <QDesktopServices>
#include <QDir>
#include <QStandardPaths>
#include <QSysInfo>
#include <QUrl>
#ifdef Q_OS_WIN
#define NOMINMAX
#include <windows.h>
static wchar_t archivoFalla[MAX_PATH];
// Windows avisa aquí justo antes de cerrar la app: se anota qué falló y en qué pieza (mpv, Qt, controlador de video…).
static LONG WINAPI alFallar(EXCEPTION_POINTERS *e) {
    HMODULE m = nullptr;
    wchar_t pieza[MAX_PATH] = L"?";
    void *donde = e->ExceptionRecord->ExceptionAddress;
    if (GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, static_cast<LPCWSTR>(donde), &m)) GetModuleFileNameW(m, pieza, MAX_PATH);
    const wchar_t *nombre = wcsrchr(pieza, L'\\');
    char t[512];
    const int n = wsprintfA(t, "FALLA de Windows %08lX en %ls + %lX\r\n", e->ExceptionRecord->ExceptionCode, nombre ? nombre + 1 : pieza, static_cast<unsigned long>(reinterpret_cast<char *>(donde) - reinterpret_cast<char *>(m)));
    const HANDLE h = CreateFileW(archivoFalla, FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS, 0, nullptr);
    DWORD x = 0;
    if (h != INVALID_HANDLE_VALUE) { WriteFile(h, t, DWORD(n), &x, nullptr); CloseHandle(h); }
    return EXCEPTION_CONTINUE_SEARCH;
}
#else
#include <csignal>
#include <unistd.h>
static char archivoPasos[4096];
// Al apagar la computadora Linux pide cerrar así: no es que la app se haya caído.
static void alApagar(int) { unlink(archivoPasos); _exit(0); }
#endif

Registro::Registro(QObject *parent) : QObject(parent) {
    m_dir = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
    QDir().mkpath(m_dir);
    m_candado.reset(new QLockFile(m_dir + QStringLiteral("/abierta.lock")));
    if (!m_candado->tryLock(0)) return; // hay otra T-Max abierta: el registro es de ella
    const QString actual = m_dir + QStringLiteral("/pasos.txt");
    if (QFile::exists(actual)) { // al cerrar bien se borra: si sigue ahí, la vez pasada se cerró sola
        const QString previo = m_dir + QStringLiteral("/cierre-anterior.txt");
        QFile::remove(previo);
        if (QFile::rename(actual, previo)) m_cierre = previo;
    }
    m_f.setFileName(actual);
    if (!m_f.open(QIODevice::WriteOnly | QIODevice::Append)) return;
#ifdef Q_OS_WIN
    QDir::toNativeSeparators(actual).left(MAX_PATH - 1).toWCharArray(archivoFalla);
    SetUnhandledExceptionFilter(alFallar);
#else
    qstrncpy(archivoPasos, QFile::encodeName(actual).constData(), sizeof archivoPasos);
    std::signal(SIGTERM, alApagar);
#endif
    paso(QStringLiteral("T-Max Qt %1 · Qt %2 · %3").arg(QCoreApplication::applicationVersion(), QString::fromLatin1(qVersion()), QSysInfo::prettyProductName()));
}

Registro::~Registro() { limpio(); }

void Registro::limpio() {
    if (!m_f.isOpen()) return;
    m_f.close();
    m_f.remove();
}

void Registro::paso(const QString &t) {
    if (!m_f.isOpen()) return;
    if (m_f.size() > 512 * 1024) m_f.resize(0);
    m_f.write((QDateTime::currentDateTime().toString(QStringLiteral("HH:mm:ss.zzz  ")) + t + QLatin1Char('\n')).toUtf8());
    m_f.flush();
}

void Registro::abrirCarpeta() const { QDesktopServices::openUrl(QUrl::fromLocalFile(m_dir)); }
