#include "control.h"
#include <QGuiApplication>
#include <QKeyEvent>
#include <QKeySequence>
#include <QMetaEnum>
#include <QQuickItem>
#include <QQuickWindow>
#include <QSettings>
#include <QTimer>
#ifdef Q_OS_WIN
#define NOMINMAX
#include <windows.h>
#elif defined(Q_OS_LINUX)
#include <QDBusInterface>
#include <QDBusReply>
#include <QLibrary>
#endif

struct Accion { const char *id; const char *titulo; QList<int> teclas; };
static const QList<Accion> &tabla() {
    static const QList<Accion> t = {
        {"arriba", "Arriba", {Qt::Key_Up}},
        {"abajo", "Abajo", {Qt::Key_Down}},
        {"izquierda", "Izquierda", {Qt::Key_Left}},
        {"derecha", "Derecha", {Qt::Key_Right}},
        {"ok", "OK", {Qt::Key_Return, Qt::Key_Enter, Qt::Key_Select}},
        {"atras", "Atrás", {Qt::Key_Escape, Qt::Key_Back, Qt::Key_Backspace, Qt::Key_Cancel}},
        {"menu", "Menú", {Qt::Key_Menu, Qt::Key_M}},
        {"pausa", "Pausa / reproducir", {Qt::Key_Space, Qt::Key_MediaTogglePlayPause, Qt::Key_MediaPlay, Qt::Key_MediaPause}},
        {"canalmas", "Canal +", {Qt::Key_PageUp, Qt::Key_ChannelUp, Qt::Key_MediaNext}},
        {"canalmenos", "Canal −", {Qt::Key_PageDown, Qt::Key_ChannelDown, Qt::Key_MediaPrevious}},
        {"guia", "Guía", {Qt::Key_E, Qt::Key_Guide}},
        {"favorito", "Favorito (poner o quitar)", {Qt::Key_D, Qt::Key_Favorites}},
        {"opciones", "Opciones de lo marcado", {Qt::Key_O}},
        {"buscar", "Buscar", {Qt::Key_B, Qt::Key_Search}},
        {"grabar", "Grabar el canal", {Qt::Key_R, Qt::Key_MediaRecord}},
        {"info", "Información", {Qt::Key_I, Qt::Key_Info}},
        {"cuatro", "4 canales a la vez", {Qt::Key_G, Qt::Key_Red}},
        {"flotante", "Ventana flotante", {Qt::Key_P, Qt::Key_Green}},
        {"completa", "Pantalla completa", {Qt::Key_F, Qt::Key_F11}},
        {"audio", "Cambiar audio", {Qt::Key_A, Qt::Key_Yellow}},
        {"subtitulos", "Cambiar subtítulos", {Qt::Key_S, Qt::Key_Blue}},
        {"volmas", "Volumen +", {Qt::Key_Plus}},
        {"volmenos", "Volumen −", {Qt::Key_Minus}},
    };
    return t;
}

Control::Control(QObject *parent) : QObject(parent) { leer(); }

void Control::despierta(int cuanto) {
    if (cuanto == m_despierta) return;
    m_despierta = cuanto;
#ifdef Q_OS_WIN
    SetThreadExecutionState(ES_CONTINUOUS | (cuanto > 0 ? ES_SYSTEM_REQUIRED : 0) | (cuanto > 1 ? ES_DISPLAY_REQUIRED : 0));
#elif defined(Q_OS_LINUX)
    QDBusInterface d(QStringLiteral("org.freedesktop.ScreenSaver"), QStringLiteral("/org/freedesktop/ScreenSaver"), QStringLiteral("org.freedesktop.ScreenSaver"));
    if (m_permiso) { d.asyncCall(QStringLiteral("UnInhibit"), m_permiso); m_permiso = 0; }
    if (cuanto && d.isValid()) {
        d.setTimeout(1000);
        if (const QDBusReply<unsigned> r = d.call(QStringLiteral("Inhibit"), QStringLiteral("T-Max"), QStringLiteral("Video"))) m_permiso = r.value();
    }
    // Escritorios sin ese servicio (con X11): se le avisa a la pantalla que alguien sigue ahí.
    if (!m_toque) {
        m_toque = new QTimer(this);
        m_toque->setInterval(30000);
        connect(m_toque, &QTimer::timeout, this, [] {
            const auto *x = qGuiApp->nativeInterface<QNativeInterface::QX11Application>();
            static const auto toca = reinterpret_cast<int (*)(Display *)>(QLibrary::resolve(QStringLiteral("X11"), 6, "XResetScreenSaver"));
            if (x && x->display() && toca) toca(x->display());
        });
    }
    if (cuanto > 1) m_toque->start(); else m_toque->stop();
#endif
}

void Control::vigilar(QQuickWindow *w) {
    m_ventana = w;
    w->installEventFilter(this);
}

void Control::leer() {
    m_mapa.clear();
    m_propias.clear();
    for (const auto &a : tabla())
        for (int k : a.teclas) m_mapa.insert(QStringLiteral("k%1").arg(k), QString::fromLatin1(a.id));
    QSettings s;
    s.beginGroup(QStringLiteral("control"));
    const auto claves = s.childKeys();
    for (const auto &a : claves) {
        const QString b = s.value(a).toString();
        m_propias.insert(a, b);
        m_mapa.insert(b, a);
    }
}

// Los controles baratos mandan botones que Qt no conoce: para esos se usa el número que manda el aparato.
QString Control::clave(const QKeyEvent *e) {
    return e->key() != 0 && e->key() != Qt::Key_unknown ? QStringLiteral("k%1").arg(e->key()) : QStringLiteral("s%1").arg(e->nativeScanCode());
}

QString Control::nombre(const QString &c) {
    if (c.startsWith(QLatin1Char('s'))) return QStringLiteral("Botón n.º ") + c.mid(1);
    const int k = c.mid(1).toInt();
    static const QHash<int, QString> es = {{Qt::Key_Up, QStringLiteral("↑")}, {Qt::Key_Down, QStringLiteral("↓")}, {Qt::Key_Left, QStringLiteral("←")}, {Qt::Key_Right, QStringLiteral("→")},
                                           {Qt::Key_Return, QStringLiteral("Enter")}, {Qt::Key_Enter, QStringLiteral("Enter (numérico)")}, {Qt::Key_Escape, QStringLiteral("Esc")}, {Qt::Key_Space, QStringLiteral("Espacio")},
                                           {Qt::Key_Backspace, QStringLiteral("Borrar")}, {Qt::Key_PageUp, QStringLiteral("Re Pág")}, {Qt::Key_PageDown, QStringLiteral("Av Pág")}};
    if (es.contains(k)) return es[k];
    const char *n = QMetaEnum::fromType<Qt::Key>().valueToKey(k);
    return n ? QString::fromLatin1(n).mid(4) : QKeySequence(k).toString(QKeySequence::NativeText);
}

QVariantList Control::acciones() const {
    QVariantList r;
    for (const auto &a : tabla()) {
        const QString id = QString::fromLatin1(a.id);
        QStringList b;
        if (m_propias.contains(id)) b << nombre(m_propias[id]);
        for (int k : a.teclas) {
            const QString c = QStringLiteral("k%1").arg(k);
            if (m_mapa.value(c) == id && !b.contains(nombre(c)) && b.size() < 3) b << nombre(c);
        }
        r << QVariantMap{{QStringLiteral("accion"), id}, {QStringLiteral("titulo"), QString::fromUtf8(a.titulo)}, {QStringLiteral("boton"), b.join(QStringLiteral(" · "))}, {QStringLiteral("propia"), m_propias.contains(id)}};
    }
    return r;
}

void Control::setAsignando(const QString &a) {
    if (a == m_asignando) return;
    m_asignando = a;
    emit cambioAsignando();
}

void Control::restablecer() {
    QSettings().remove(QStringLiteral("control"));
    leer();
    emit cambioAsignaciones();
}

void Control::apretar(int tecla) {
    if (!m_ventana) return;
    const QString t = tecla >= 0x20 && tecla < 0x7f ? QString(QChar(tecla)).toLower() : QString();
    QCoreApplication::postEvent(m_ventana, new QKeyEvent(QEvent::KeyPress, tecla, Qt::NoModifier, t));
    QCoreApplication::postEvent(m_ventana, new QKeyEvent(QEvent::KeyRelease, tecla, Qt::NoModifier, t));
}

void Control::escribir(const QString &texto) {
    for (const QChar c : texto) QCoreApplication::postEvent(m_ventana, new QKeyEvent(QEvent::KeyPress, c.toUpper().unicode(), Qt::NoModifier, QString(c)));
}

void Control::raton(const QString &que, double x, double y, int giro) {
    const QPointF p(x, y), g = m_ventana->mapToGlobal(p);
    // De uno en uno: Qt apunta el estado del mouse al crear cada evento, no al entregarlo.
    const auto manda = [this, p, g](QEvent::Type t, Qt::MouseButton b, Qt::MouseButtons bs) {
        QTimer::singleShot(0, m_ventana, [=, this] { QMouseEvent e(t, p, p, g, b, bs, Qt::NoModifier); QCoreApplication::sendEvent(m_ventana, &e); });
    };
    manda(QEvent::MouseMove, Qt::NoButton, Qt::NoButton);
    if (que == QLatin1String("clic")) {
        manda(QEvent::MouseButtonPress, Qt::LeftButton, Qt::LeftButton);
        manda(QEvent::MouseButtonRelease, Qt::LeftButton, Qt::NoButton);
    } else if (que == QLatin1String("derecho")) {
        manda(QEvent::MouseButtonPress, Qt::RightButton, Qt::RightButton);
        manda(QEvent::MouseButtonRelease, Qt::RightButton, Qt::NoButton);
    } else if (que == QLatin1String("rueda")) QTimer::singleShot(0, m_ventana, [=, this] { QWheelEvent e(p, g, {}, {0, giro}, Qt::NoButton, Qt::NoModifier, Qt::NoScrollPhase, false); QCoreApplication::sendEvent(m_ventana, &e); });
}

void Control::esconderFlecha(bool si) {
    if (si == m_sinFlecha) return;
    m_sinFlecha = si;
    if (si) QGuiApplication::setOverrideCursor(Qt::BlankCursor); else QGuiApplication::restoreOverrideCursor();
}

QVariant Control::leerAjuste(const QString &n, const QVariant &o) const { return QSettings().value(QStringLiteral("ajustes/") + n, o); }
void Control::guardarAjuste(const QString &n, const QVariant &v) {
    QSettings().setValue(QStringLiteral("ajustes/") + n, v);
    emit ajusteGuardado(n, v);
}

bool Control::eventFilter(QObject *o, QEvent *e) {
    if (e->type() == QEvent::MouseMove || e->type() == QEvent::Wheel || e->type() == QEvent::MouseButtonPress) {
        const QPointF p = static_cast<QSinglePointEvent *>(e)->globalPosition();
        if (!m_hayPunto) { m_hayPunto = true; m_punto = p; }
        // La ventana manda movimientos aunque nadie toque el mouse (al cambiar de tamaño), y sobre la mesa tiembla.
        if (e->type() != QEvent::MouseMove || (p - m_punto).manhattanLength() > 5) {
            m_punto = p;
            esconderFlecha(false);
            ponerMouse(true);
            emit mouse();
        }
        // El botón de "atrás" del mouse hace lo mismo que Esc.
        if (e->type() == QEvent::MouseButtonPress && static_cast<QMouseEvent *>(e)->button() == Qt::BackButton) { emit accion(QStringLiteral("atras"), false); return true; }
        return false;
    }
    if (e->type() != QEvent::KeyPress) return QObject::eventFilter(o, e);
    auto *k = static_cast<QKeyEvent *>(e);
    if (k->key() == Qt::Key_Shift || k->key() == Qt::Key_Control || k->key() == Qt::Key_Alt || k->key() == Qt::Key_AltGr || k->key() == Qt::Key_Meta) return false;
    if (k->modifiers() & (Qt::ControlModifier | Qt::AltModifier | Qt::MetaModifier)) return false; // Ctrl+V, Alt+F4…
    const QString c = clave(k);
    if (!m_asignando.isEmpty()) {
        if (k->isAutoRepeat()) return true;
        const QString a = m_asignando;
        QSettings s;
        for (auto i = m_propias.constBegin(); i != m_propias.constEnd(); ++i)
            if (i.value() == c) s.remove(QStringLiteral("control/") + i.key()); // un botón, una sola acción
        s.setValue(QStringLiteral("control/") + a, c);
        leer();
        setAsignando({});
        emit cambioAsignaciones();
        return true;
    }
    const QString a = m_mapa.value(c);
    emit boton(nombre(c), QStringLiteral("Qt 0x%1 · aparato %2 · virtual %3").arg(k->key(), 0, 16).arg(k->nativeScanCode()).arg(k->nativeVirtualKey()), a);
    if (a.isEmpty()) return false;
    // Escribiendo en un cuadro de texto, solo arriba, abajo, Enter y Esc mandan; lo demás es para escribir.
    const QQuickItem *f = m_ventana->activeFocusItem();
    if (f && f->inherits("QQuickTextInput")) {
        const bool manda = k->key() == Qt::Key_Up || k->key() == Qt::Key_Down || k->key() == Qt::Key_Return || k->key() == Qt::Key_Enter || k->key() == Qt::Key_Select || k->key() == Qt::Key_Escape || k->key() == Qt::Key_Back;
        if (!manda) return false;
    }
    ponerMouse(false);
    emit accion(a, k->isAutoRepeat());
    return true;
}
