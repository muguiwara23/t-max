#include "grabador.h"
#include "mpvlib.h"
#include <QPointer>
#include <QThreadPool>
#include <QTimer>

struct Toma {
    mpv_handle *mpv = nullptr;
    bool abierta = false;
    QTimer *espera = nullptr; // si no abre, o si la señal se queda muda
    double ultimo = -1;
};

Grabador::~Grabador() {
    for (auto *t : m_tomas) { // al cerrar la app: se termina bien cada archivo
        Mpv::lib().set_wakeup_callback(t->mpv, nullptr, nullptr);
        Mpv::lib().terminate_destroy(t->mpv);
        delete t;
    }
}

void Grabador::empezar(const QString &id, const QString &archivo, const QString &url, const QVariantMap &cabeceras, const QVariantList &props) {
    const Mpv &l = Mpv::lib();
    if (m_tomas.contains(id)) return;
    mpv_handle *h = l.ok ? l.create() : nullptr;
    if (!h) { emit cerro(id, true, QStringLiteral("mpv no arrancó.")); return; }
    // Solo se decodifica un cuadro de vez en cuando, para llevar el tiempo: casi no gasta procesador.
    const char *op[][2] = {{"vo", "null"}, {"ao", "null"}, {"config", "no"}, {"idle", "yes"}, {"ytdl", "no"}, {"cache", "yes"}, {"sid", "no"}, {"hwdec", "no"}, {"vd-lavc-skipframe", "nonkey"},
                           {"demuxer-max-bytes", "64MiB"}, {"demuxer-max-back-bytes", "0"}, {"network-timeout", "20"}, {"stream-lavf-o", "reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=5"}};
    for (auto &o : op) l.set_option_string(h, o[0], o[1]);
    if (l.initialize(h) < 0) { l.terminate_destroy(h); emit cerro(id, true, QStringLiteral("mpv no arrancó.")); return; }
    for (const auto &p : props) // de los ajustes del canal, solo lo que tiene que ver con recibir la señal
        if (const auto x = p.toList(); x.size() == 2 && (x[0].toString().startsWith(QLatin1String("demuxer")) || x[0].toString().startsWith(QLatin1String("stream")))) l.set_property_string(h, x[0].toString().toLatin1().constData(), x[1].toString().toUtf8().constData());
    for (auto i = cabeceras.begin(); i != cabeceras.end(); ++i) {
        const QByteArray v = i.value().toString().toUtf8();
        if (i.key().compare(QLatin1String("User-Agent"), Qt::CaseInsensitive) == 0) { l.set_property_string(h, "user-agent", v.constData()); continue; }
        const QByteArray k = i.key().toUtf8() + ": " + v;
        const char *c[] = {"change-list", "http-header-fields", "append", k.constData(), nullptr};
        l.command(h, c);
    }
    l.set_property_string(h, "stream-record", archivo.toUtf8().constData());
    auto *t = new Toma;
    t->mpv = h;
    m_tomas.insert(id, t);
    t->espera = new QTimer(this);
    t->espera->setInterval(30000);
    connect(t->espera, &QTimer::timeout, this, [this, id] {
        Toma *x = m_tomas.value(id);
        if (!x) return;
        double ahora = -1;
        Mpv::lib().get_property(x->mpv, "time-pos", MPV_FORMAT_DOUBLE, &ahora);
        if (!x->abierta) cerrar(id, true, QStringLiteral("El canal no abrió para grabar."));
        else if (ahora == x->ultimo) cerrar(id, true, QStringLiteral("Se cortó la señal."));
        else x->ultimo = ahora;
    });
    t->espera->start();
    // Por nombre y no por dirección: si llega un aviso atrasado, ya no hay a quién molestar.
    struct Aviso { QPointer<Grabador> g; QString id; };
    auto *a = new Aviso{this, id};
    connect(t->espera, &QObject::destroyed, this, [a] { QTimer::singleShot(5000, [a] { delete a; }); });
    l.set_wakeup_callback(h, [](void *d) {
        auto *v = static_cast<Aviso *>(d);
        if (Grabador *g = v->g) QMetaObject::invokeMethod(g, [g, id = v->id] { g->eventos(id); }, Qt::QueuedConnection);
    }, a);
    const QByteArray u = url.toUtf8();
    const char *c[] = {"loadfile", u.constData(), nullptr};
    l.command_async(h, 0, c);
}

void Grabador::eventos(const QString &id) {
    while (Toma *t = m_tomas.value(id)) {
        const mpv_event *e = Mpv::lib().wait_event(t->mpv, 0);
        if (e->event_id == MPV_EVENT_NONE) return;
        if (e->event_id == MPV_EVENT_PLAYBACK_RESTART && !t->abierta) { t->abierta = true; emit abrio(id); }
        else if (e->event_id == MPV_EVENT_END_FILE) {
            const auto *f = static_cast<const mpv_event_end_file *>(e->data);
            return cerrar(id, true, f->reason == MPV_END_FILE_REASON_ERROR ? QStringLiteral("El canal no abrió para grabar (%1).").arg(QString::fromUtf8(Mpv::lib().error_string(f->error))) : QStringLiteral("Se cortó la señal."));
        }
    }
}

void Grabador::parar(const QString &id) { cerrar(id, false, {}); }

void Grabador::cerrar(const QString &id, bool cortada, const QString &motivo) {
    Toma *t = m_tomas.take(id);
    if (!t) return;
    Mpv::lib().set_wakeup_callback(t->mpv, nullptr, nullptr);
    t->espera->deleteLater();
    // Terminar el archivo puede tardar un poco: fuera del hilo de las pantallas.
    QPointer<Grabador> yo(this);
    QThreadPool::globalInstance()->start([yo, h = t->mpv, id, cortada, motivo] {
        Mpv::lib().set_property_string(h, "stream-record", "");
        Mpv::lib().terminate_destroy(h);
        if (yo) QMetaObject::invokeMethod(yo, [yo, id, cortada, motivo] { if (yo) emit yo->cerro(id, cortada, motivo); }, Qt::QueuedConnection);
    });
    delete t;
}
