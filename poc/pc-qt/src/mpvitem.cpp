#include "mpvitem.h"
#include "mpvlib.h"
#include <QHash>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QOpenGLContext>
#include <QOpenGLFunctions>
#include <QOpenGLFramebufferObject>
#include <QQuickOpenGLUtils>
#include <QQuickWindow>
#include <QThreadPool>
#include <cmath>
#include <mutex>

// Lo comparten la pieza (hilo de la app) y su dibujante (hilo de dibujo): se cierra cuando los dos lo sueltan.
struct MpvNucleo {
    mpv_handle *mpv = nullptr;
    mpv_render_context *render = nullptr; // solo lo toca el hilo de dibujo
    std::mutex cerrojo;
    MpvItem *pieza = nullptr; // nullptr en cuanto la pieza desaparece
    ~MpvNucleo() {
        // Cerrar un canal puede tardar (red): fuera del hilo de dibujo para no congelar la imagen.
        if (mpv_handle *h = mpv) QThreadPool::globalInstance()->start([h] { Mpv::lib().terminate_destroy(h); });
    }
};

class Dibujante : public QQuickFramebufferObject::Renderer {
public:
    explicit Dibujante(std::shared_ptr<MpvNucleo> n) : m(std::move(n)) {}
    ~Dibujante() override {
        if (m && m->render) {
            Mpv::lib().render_context_set_update_callback(m->render, nullptr, nullptr);
            Mpv::lib().render_context_free(m->render);
            m->render = nullptr;
        }
    }
    QOpenGLFramebufferObject *createFramebufferObject(const QSize &size) override {
        crear();
        return QQuickFramebufferObject::Renderer::createFramebufferObject(size);
    }
    void render() override {
        if (!m || !m->render) return;
        // mpv espera el OpenGL "de fábrica" y Qt lo deja con sus ajustes (y al revés).
        QQuickOpenGLUtils::resetOpenGLState();
        Mpv::lib().render_context_update(m->render);
        QOpenGLFramebufferObject *f = framebufferObject();
        mpv_opengl_fbo destino{int(f->handle()), f->width(), f->height(), 0};
        int voltear = 0, esperar = 0;
        mpv_render_param p[] = {{MPV_RENDER_PARAM_OPENGL_FBO, &destino},
                                {MPV_RENDER_PARAM_FLIP_Y, &voltear},
                                {MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME, &esperar}, // con 4 videos, ninguno frena a los demás
                                {MPV_RENDER_PARAM_INVALID, nullptr}};
        Mpv::lib().render_context_render(m->render, p);
        QQuickOpenGLUtils::resetOpenGLState();
    }

private:
    void crear() {
        if (!m || m->render || !m->mpv) return;
        mpv_opengl_init_params gl{[](void *, const char *n) -> void * {
                                      QOpenGLContext *c = QOpenGLContext::currentContext();
                                      return c ? reinterpret_cast<void *>(c->getProcAddress(QByteArray(n))) : nullptr;
                                  },
                                  nullptr};
        mpv_render_param p[] = {{MPV_RENDER_PARAM_API_TYPE, const_cast<char *>(MPV_RENDER_API_TYPE_OPENGL)},
                                {MPV_RENDER_PARAM_OPENGL_INIT_PARAMS, &gl},
                                {MPV_RENDER_PARAM_INVALID, nullptr}};
        if (Mpv::lib().render_context_create(&m->render, m->mpv, p) < 0) {
            m->render = nullptr;
            return;
        }
        // Sin tarjeta de video (dibuja el procesador): escalado simple. Es más ligero, y el fino sale rayado o negro con los
        // gráficos por software de Mesa (también en mpv solo, sin T-Max).
        const QByteArray quien = reinterpret_cast<const char *>(QOpenGLContext::currentContext()->functions()->glGetString(GL_RENDERER));
        if (quien.contains("llvmpipe") || quien.contains("softpipe") || quien.contains("SwiftShader")) {
            std::lock_guard g(m->cerrojo);
            if (m->pieza) QMetaObject::invokeMethod(m->pieza, "escaladoSimple", Qt::QueuedConnection);
        }
        Mpv::lib().render_context_set_update_callback(
            m->render,
            [](void *d) {
                auto *n = static_cast<MpvNucleo *>(d);
                std::lock_guard g(n->cerrojo);
                if (n->pieza) QMetaObject::invokeMethod(n->pieza, "update", Qt::QueuedConnection);
            },
            m.get());
    }
    std::shared_ptr<MpvNucleo> m;
};

MpvItem::MpvItem(QQuickItem *parent) : QQuickFramebufferObject(parent) {
    m_reintento.setSingleShot(true);
    connect(&m_reintento, &QTimer::timeout, this, &MpvItem::abrir);
    m_atorado.setSingleShot(true);
    m_atorado.setInterval(25000); // igual que en el iPad: si se queda cargando, se vuelve a conectar
    connect(&m_atorado, &QTimer::timeout, this, [this] {
        if (m_reintento.isActive()) return;
        m_esperaEnlace = false;
        falla(QStringLiteral("El servidor no manda la imagen."));
        if (m_estado == QLatin1String("cargando")) m_atorado.start();
    });
    // El mpv se crea ya, para que el dibujante lo encuentre; no gasta red ni procesador hasta que se le pide un canal.
    preparar();
}

MpvItem::~MpvItem() {
    if (!m) return;
    Mpv::lib().set_wakeup_callback(m->mpv, nullptr, nullptr);
    std::lock_guard g(m->cerrojo);
    m->pieza = nullptr;
}

QQuickFramebufferObject::Renderer *MpvItem::createRenderer() const { return new Dibujante(m); }

bool MpvItem::preparar() {
    const Mpv &l = Mpv::lib();
    if (!l.ok) {
        poner(QStringLiteral("error"), l.error);
        return false;
    }
    m = std::make_shared<MpvNucleo>();
    m->pieza = this;
    m->mpv = l.create();
    if (!m->mpv) {
        m.reset();
        poner(QStringLiteral("error"), QStringLiteral("mpv no arrancó."));
        return false;
    }
    // Mismos ajustes que T-Max PC (clients/pc/shims/expo-mpv).
    const char *op[][2] = {{"vo", "libmpv"}, {"hwdec", "auto-safe"}, {"idle", "yes"}, {"keep-open", "no"}, {"config", "no"},
                           {"osc", "no"}, {"input-default-bindings", "no"}, {"ytdl", "no"}, {"cache", "yes"},
                           {"demuxer-max-bytes", "64MiB"}, {"network-timeout", "20"}, {"audio-client-name", "T-Max"},
                           {"stream-lavf-o", "reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=5"}};
    for (auto &o : op) l.set_option_string(m->mpv, o[0], o[1]);
    const QByteArray hw = qgetenv("TMAX_HWDEC");
    if (!hw.isEmpty()) l.set_option_string(m->mpv, "hwdec", hw.constData());
    const QByteArray reg = qgetenv("TMAX_REGISTRO"); // carpeta para el registro detallado de mpv (puede traer direcciones)
    static int cual = 0;
    if (!reg.isEmpty()) l.set_option_string(m->mpv, "log-file", (reg + "/mpv" + QByteArray::number(cual++) + ".log").constData());
    for (const QByteArray &o : qgetenv("TMAX_MPV").split(';')) // ajustes sueltos para probar: nombre=valor;nombre=valor
        if (const auto i = o.indexOf('='); i > 0) l.set_option_string(m->mpv, o.left(i).constData(), o.mid(i + 1).constData());
    if (l.initialize(m->mpv) < 0) {
        m.reset();
        poner(QStringLiteral("error"), QStringLiteral("mpv no arrancó."));
        return false;
    }
    if (char *a = l.get_property_string(m->mpv, "user-agent")) {
        m_agente = a;
        l.free(a);
    }
    l.observe_property(m->mpv, 1, "pause", MPV_FORMAT_FLAG);
    l.observe_property(m->mpv, 2, "paused-for-cache", MPV_FORMAT_FLAG);
    l.set_wakeup_callback(m->mpv, [](void *d) { QMetaObject::invokeMethod(static_cast<MpvItem *>(d), [d] { static_cast<MpvItem *>(d)->eventos(); }, Qt::QueuedConnection); }, this);
    return true;
}

void MpvItem::poner(const QString &e, const QString &msj) {
    if (e == m_estado && msj == m_mensaje) return;
    m_estado = e;
    if (e == QLatin1String("cargando")) { if (!m_atorado.isActive()) m_atorado.start(); } else m_atorado.stop();
    m_mensaje = msj;
    emit cambioEstado();
}

void MpvItem::ver(const QString &url) {
    m_enVivo = true;
    m_desde = 0;
    empezar(url);
}

void MpvItem::verArchivo(const QString &url, double desde) {
    m_enVivo = false;
    m_desde = desde;
    empezar(url);
}

void MpvItem::empezar(const QString &url) {
    if (!m) return;
    soltarGrabacion();
    m_subs.clear();
    m_url = url;
    m_ultima = m_dura = 0;
    m_abrioAlguna = false;
    m_corte = -1;
    m_intentos = 0;
    m_conexiones = 0;
    m_pausa = false;
    Mpv::lib().set_property_string(m->mpv, "pause", "no");
    Mpv::lib().set_property_string(m->mpv, "speed", "1");
    // En vivo los subtítulos (los del propio canal) salen solo si se piden; en películas mpv elige los marcados.
    Mpv::lib().set_property_string(m->mpv, "sid", m_enVivo ? "no" : "auto");
    Mpv::lib().set_property_string(m->mpv, "aid", "auto");
    abrir();
}

void MpvItem::abrir() {
    m_reintento.stop();
    if (!m || m_url.isEmpty()) return;
    m_abierto = false;
    m_conexiones++;
    poner(QStringLiteral("cargando"), !m_intentos ? QStringLiteral("Cargando…") : m_abrioAlguna ? QStringLiteral("Se cortó la señal · reconectando…") : m_mensaje);
    m_esperaEnlace = m_url.startsWith(QLatin1String("tmax:"));
    if (m_esperaEnlace) {
        soltar(); // se cuelga antes de pedir otro enlace: muchos servidores solo dejan una conexión a la vez
        emit pideEnlace(m_url, m_intentos);
    }
    else reproducir(m_url, {});
}

void MpvItem::ajustar(const QVariantList &props) {
    if (m) for (const auto &p : props) if (const auto l = p.toList(); l.size() == 2) Mpv::lib().set_property_string(m->mpv, l[0].toString().toLatin1().constData(), l[1].toString().toUtf8().constData());
}

void MpvItem::enlace(const QString &clave, const QString &url, const QVariantMap &cabeceras, const QVariantList &props, const QString &error) {
    if (!m || !m_esperaEnlace || clave != m_url) return;
    m_esperaEnlace = false;
    if (!error.isEmpty()) return falla(error);
    ajustar(props);
    reproducir(url, cabeceras);
}

void MpvItem::reproducir(const QString &url, const QVariantMap &cabeceras) {
    const char *limpia[] = {"change-list", "http-header-fields", "clr", "", nullptr};
    Mpv::lib().command(m->mpv, limpia);
    QByteArray agente = m_agente;
    for (auto i = cabeceras.begin(); i != cabeceras.end(); ++i) {
        const QByteArray v = i.value().toString().toUtf8();
        if (i.key().compare(QLatin1String("User-Agent"), Qt::CaseInsensitive) == 0) { agente = v; continue; }
        const QByteArray l = i.key().toUtf8() + ": " + v;
        const char *c[] = {"change-list", "http-header-fields", "append", l.constData(), nullptr};
        Mpv::lib().command(m->mpv, c);
    }
    Mpv::lib().set_property_string(m->mpv, "user-agent", agente.constData());
    Mpv::lib().set_property_string(m->mpv, "start", m_desde > 0 ? QByteArray::number(m_desde, 'f', 2).constData() : "none");
    const QByteArray u = url.toUtf8();
    const char *c[] = {"loadfile", u.constData(), nullptr};
    Mpv::lib().command_async(m->mpv, 0, c);
}

void MpvItem::grabar(const QString &archivo) {
    if (!m) return;
    m_grabando = !archivo.isEmpty();
    Mpv::lib().set_property_string(m->mpv, "stream-record", archivo.toUtf8().constData());
}

void MpvItem::soltarGrabacion() {
    if (!m_grabando) return;
    grabar({}); // antes de volver a conectar: si no, mpv escribiría encima de lo ya grabado
    emit grabacionCortada();
}

void MpvItem::soltar() {
    soltarGrabacion();
    const char *c[] = {"stop", nullptr};
    Mpv::lib().command_async(m->mpv, 0, c);
}

void MpvItem::parar() {
    m_esperaEnlace = false;
    m_reintento.stop();
    m_url.clear();
    if (m) soltar();
    poner(QStringLiteral("quieto"));
}

void MpvItem::falla(const QString &por) {
    if (m_url.isEmpty()) return;
    soltarGrabacion();
    if (!m_enVivo && m_ultima > 0) m_desde = m_ultima; // una película cortada sigue donde iba
    if (m_intentos >= 5) return poner(QStringLiteral("error"), por);
    poner(QStringLiteral("cargando"), m_abrioAlguna ? QStringLiteral("Se cortó la señal · reconectando…") : por + QStringLiteral(" Intentando otra vez…"));
    m_reintento.start(1000 << qMin(m_intentos, 3));
    m_intentos++;
}

void MpvItem::eventos() {
    while (m) {
        const mpv_event *e = Mpv::lib().wait_event(m->mpv, 0);
        if (e->event_id == MPV_EVENT_NONE) break;
        if (e->event_id == MPV_EVENT_PLAYBACK_RESTART) {
            m_abierto = m_abrioAlguna = true;
            m_intentos = 0;
            for (const auto &x : std::as_const(m_subs)) {
                const auto s = x.toMap();
                const QByteArray u = s[QStringLiteral("url")].toString().toUtf8(), n = s[QStringLiteral("label")].toString().toUtf8(), i = s[QStringLiteral("lang")].toString().toUtf8();
                const char *c[] = {"sub-add", u.constData(), s[QStringLiteral("poner")].toBool() ? "select" : "auto", n.constData(), i.constData(), nullptr};
                Mpv::lib().command_async(m->mpv, 0, c);
            }
            m_subs.clear();
        } else if (e->event_id == MPV_EVENT_PROPERTY_CHANGE) {
            const auto *p = static_cast<const mpv_event_property *>(e->data);
            if (p->format == MPV_FORMAT_FLAG) (e->reply_userdata == 1 ? m_pausa : m_espera) = *static_cast<int *>(p->data);
        } else if (e->event_id == MPV_EVENT_END_FILE) {
            const auto *f = static_cast<const mpv_event_end_file *>(e->data);
            if (qEnvironmentVariableIsSet("TMAX_PRUEBA")) qInfo("fin de archivo: razón %d error %d, iba en %.1f de %.1f", f->reason, f->error, m_ultima, m_dura);
            // Sin tarjeta de sonido mpv dice "error" también al acabar bien: si ya iba en el final, se acabó y punto.
            const bool acabo = !m_enVivo && m_dura > 0 && m_dura - m_ultima < 5 && f->reason != MPV_END_FILE_REASON_STOP;
            if (acabo) { m_abierto = false; poner(QStringLiteral("quieto")); emit termino(); continue; }
            if (f->reason == MPV_END_FILE_REASON_ERROR) falla((m_enVivo ? QStringLiteral("Este canal no abre (%1).") : QStringLiteral("Este video no abre (%1).")).arg(QString::fromUtf8(Mpv::lib().error_string(f->error))));
            else if (f->reason == MPV_END_FILE_REASON_EOF) {
                if (m_enVivo) falla(QStringLiteral("La señal terminó."));
                else if (m_dura > 0 && m_ultima > 0 && m_dura - m_ultima > 30 && qAbs(m_ultima - m_corte) > 5) {
                    m_corte = m_ultima; // el servidor cortó a media película: sigue donde iba (si vuelve a cortar ahí mismo, así termina)
                    falla(QStringLiteral("El servidor cortó el video."));
                } else { m_abierto = false; poner(QStringLiteral("quieto")); emit termino(); continue; }
            }
            m_abierto = false;
            continue;
        } else continue;
        if (m_abierto && !m_url.isEmpty()) poner(m_pausa ? QStringLiteral("pausa") : m_espera ? QStringLiteral("cargando") : QStringLiteral("viendo"), !m_pausa && m_espera ? QStringLiteral("Cargando…") : QString());
    }
}

void MpvItem::escaladoSimple() {
    for (const char *n : {"scale", "dscale", "cscale"}) Mpv::lib().set_property_string(m->mpv, n, "bilinear");
}

void MpvItem::pausar() {
    if (m && m_abierto) Mpv::lib().set_property_string(m->mpv, "pause", m_pausa ? "no" : "yes");
}

void MpvItem::setSilencio(bool s) {
    if (s == m_silencio) return;
    m_silencio = s;
    if (m) Mpv::lib().set_property_string(m->mpv, "mute", s ? "yes" : "no");
    emit cambioSilencio();
}

void MpvItem::setNivel(int n) {
    n = qBound(0, n, 100);
    if (n == m_nivel) return;
    m_nivel = n;
    if (m) Mpv::lib().set_property_string(m->mpv, "volume", QByteArray::number(n).constData());
    emit cambioSilencio();
}

static QString leer(mpv_handle *h, const char *n) {
    char *s = Mpv::lib().get_property_string(h, n);
    const QString r = QString::fromUtf8(s ? s : "");
    if (s) Mpv::lib().free(s);
    return r;
}

double MpvItem::posicion() const {
    double t = -1;
    if (!m || !m_abierto || Mpv::lib().get_property(m->mpv, "time-pos", MPV_FORMAT_DOUBLE, &t) < 0) return -1;
    return m_ultima = t;
}

double MpvItem::duracion() const {
    double t = 0;
    if (!m || !m_abierto || Mpv::lib().get_property(m->mpv, "duration", MPV_FORMAT_DOUBLE, &t) < 0) return 0;
    return m_dura = t;
}

void MpvItem::irA(double s) {
    if (!m || !m_abierto) return;
    const QByteArray v = QByteArray::number(qMax(0.0, s), 'f', 2);
    const char *c[] = {"seek", v.constData(), "absolute", nullptr};
    Mpv::lib().command_async(m->mpv, 0, c);
}

void MpvItem::velocidad(double v) {
    if (m) Mpv::lib().set_property_string(m->mpv, "speed", QByteArray::number(v).constData());
}

/** "spa" → "Español"; lo que no se conoce se deja como viene. */
static QString idioma(const QString &c) {
    static const QHash<QString, QString> es = {{QStringLiteral("es"), QStringLiteral("Español")}, {QStringLiteral("spa"), QStringLiteral("Español")}, {QStringLiteral("en"), QStringLiteral("Inglés")}, {QStringLiteral("eng"), QStringLiteral("Inglés")},
                                               {QStringLiteral("pt"), QStringLiteral("Portugués")}, {QStringLiteral("por"), QStringLiteral("Portugués")}, {QStringLiteral("fr"), QStringLiteral("Francés")}, {QStringLiteral("fra"), QStringLiteral("Francés")}, {QStringLiteral("fre"), QStringLiteral("Francés")},
                                               {QStringLiteral("it"), QStringLiteral("Italiano")}, {QStringLiteral("ita"), QStringLiteral("Italiano")}, {QStringLiteral("de"), QStringLiteral("Alemán")}, {QStringLiteral("ger"), QStringLiteral("Alemán")}, {QStringLiteral("deu"), QStringLiteral("Alemán")},
                                               {QStringLiteral("ja"), QStringLiteral("Japonés")}, {QStringLiteral("jpn"), QStringLiteral("Japonés")}, {QStringLiteral("lat"), QStringLiteral("Español latino")}};
    return es.value(c.toLower().section(QLatin1Char('-'), 0, 0), c);
}

QVariantList MpvItem::pistas(const QString &tipo) const {
    QVariantList r;
    if (!m) return r;
    const bool sub = tipo == QLatin1String("sub");
    bool alguna = false;
    const auto todas = QJsonDocument::fromJson(leer(m->mpv, "track-list").toUtf8()).array();
    for (const auto &v : todas) {
        const QJsonObject o = v.toObject();
        if (o[QStringLiteral("type")].toString() != tipo) continue;
        QStringList t;
        if (const QString l = idioma(o[QStringLiteral("lang")].toString()); !l.isEmpty()) t << l;
        if (const QString n = o[QStringLiteral("title")].toString(); !n.isEmpty() && !t.contains(n)) t << n;
        if (t.isEmpty()) t << QStringLiteral("Pista %1").arg(r.size() + 1);
        const bool puesta = o[QStringLiteral("selected")].toBool();
        alguna |= puesta;
        r << QVariantMap{{QStringLiteral("id"), QString::number(o[QStringLiteral("id")].toInt())}, {QStringLiteral("texto"), t.join(QStringLiteral(" · "))}, {QStringLiteral("puesta"), puesta}};
    }
    if (sub && !r.isEmpty()) r.prepend(QVariantMap{{QStringLiteral("id"), QStringLiteral("no")}, {QStringLiteral("texto"), QStringLiteral("Sin subtítulos")}, {QStringLiteral("puesta"), !alguna}});
    return r;
}

void MpvItem::ponerPista(const QString &tipo, const QString &id) {
    if (m) Mpv::lib().set_property_string(m->mpv, tipo == QLatin1String("sub") ? "sid" : "aid", id.toLatin1().constData());
}

QString MpvItem::siguientePista(const QString &tipo) {
    const bool sub = tipo == QLatin1String("sub");
    const QVariantList p = pistas(tipo);
    if (p.isEmpty()) return sub ? QStringLiteral("Sin subtítulos") : QStringLiteral("Sin audio");
    int i = 0;
    while (i < p.size() && !p[i].toMap()[QStringLiteral("puesta")].toBool()) i++;
    const QVariantMap n = p[(i + 1) % p.size()].toMap();
    ponerPista(tipo, n[QStringLiteral("id")].toString());
    return (sub ? QStringLiteral("Subtítulos: ") : QStringLiteral("Audio: ")) + n[QStringLiteral("texto")].toString();
}

QVariantMap MpvItem::datos() const {
    QVariantMap r;
    if (!m || !m_abierto) return r;
    auto h = m->mpv;
    const QString gamma = leer(h, "video-params/gamma");
    const bool hdr = gamma == QLatin1String("pq") || gamma == QLatin1String("hlg");
    const QString hw = leer(h, "hwdec-current");
    r[QStringLiteral("imagen")] = leer(h, "width") + QStringLiteral(" × ") + leer(h, "height");
    r[QStringLiteral("cuadros")] = QString::number(leer(h, "container-fps").toDouble(), 'f', 2) + QStringLiteral(" del canal · ") + QString::number(leer(h, "estimated-vf-fps").toDouble(), 'f', 1) + QStringLiteral(" medidos");
    r[QStringLiteral("video")] = leer(h, "video-format");
    r[QStringLiteral("audio")] = leer(h, "audio-codec-name") + QStringLiteral(" · ") + leer(h, "audio-params/hr-channels");
    r[QStringLiteral("decodifica")] = hw.isEmpty() || hw == QLatin1String("no") ? QStringLiteral("procesador") : QStringLiteral("tarjeta de video (%1)").arg(hw);
    r[QStringLiteral("perdidos")] = QStringLiteral("%1 al dibujar · %2 al decodificar").arg(leer(h, "frame-drop-count"), leer(h, "decoder-frame-drop-count"));
    r[QStringLiteral("color")] = hdr ? QStringLiteral("HDR (%1), se muestra convertido a color normal").arg(gamma) : QStringLiteral("normal (%1)").arg(gamma);
    r[QStringLiteral("reserva")] = QString::number(leer(h, "demuxer-cache-duration").toDouble(), 'f', 1) + QStringLiteral(" s");
    return r;
}
