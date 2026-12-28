#include "cerebro.h"
#include <QCryptographicHash>
#include <QDateTime>
#include <QFile>
#include <QJSEngine>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QSettings>
#include <QStandardPaths>
#include <QStringDecoder>

QVariant ListaGrupos::data(const QModelIndex &i, int rol) const {
    if (i.row() < 0 || i.row() >= grupos.size()) return {};
    const Grupo &g = grupos[i.row()];
    return rol == Qt::UserRole ? QVariant(g.nombre) : QVariant(g.canales);
}

QVariant ListaCanales::data(const QModelIndex &i, int rol) const {
    if (i.row() < 0 || i.row() >= filas.size()) return {};
    const Canal &c = todos[filas[i.row()]];
    return rol == Qt::UserRole ? QVariant(c.nombre) : rol == Qt::UserRole + 1 ? QVariant(c.numero) : rol == Qt::UserRole + 2 ? QVariant(c.logo) : QVariant(filas[i.row()]);
}

QVariantMap ListaCanales::canal(int fila) const {
    if (fila < 0 || fila >= filas.size()) return {};
    const Canal &c = todos[filas[fila]];
    return {{QStringLiteral("nombre"), c.nombre}, {QStringLiteral("numero"), c.numero}, {QStringLiteral("direccion"), c.direccion}, {QStringLiteral("canalId"), filas[fila]}};
}

void ListaCanales::abrirGrupo(int g) {
    beginResetModel();
    m_grupo = g;
    filas.clear();
    for (int i = 0; i < todos.size(); i++)
        if (todos[i].grupo == g) filas << i;
    endResetModel();
    emit cambio();
}

void Trabajador::cargar(const QString &json) {
    if (!m_js) {
        m_js = new QJSEngine(this);
        m_red = new QNetworkAccessManager(this);
        m_js->installExtensions(QJSEngine::ConsoleExtension);
        QJSEngine::setObjectOwnership(this, QJSEngine::CppOwnership);
        m_js->globalObject().setProperty(QStringLiteral("nativo"), m_js->newQObject(this));
        QFile f(QStringLiteral(":/gen/cerebro.js"));
        const QJSValue r = f.open(QIODevice::ReadOnly) ? m_js->evaluate(QString::fromUtf8(f.readAll()), QStringLiteral("cerebro.js")) : QJSValue();
        if (r.isError()) return emit termino(QStringLiteral("El núcleo no arrancó: ") + r.toString());
    }
    m_fuente = QCryptographicHash::hash(json.toUtf8(), QCryptographicHash::Sha256);
    m_esM3u = QJsonDocument::fromJson(json.toUtf8()).object()[QStringLiteral("tipo")].toString() == QLatin1String("m3u");
    m_urlGuia.clear();
    m_cuando = 0;
    m_lista.clear();
    m_vod.reset();
    m_cuandoVod = 0;
    m_pidiendoVod = false;
    const QJSValue r = m_js->globalObject().property(QStringLiteral("cargar")).call({json});
    if (r.isError()) emit termino(r.toString());
}


void Trabajador::pedir(const QString &url, const QVariantMap &cabeceras, int ms, bool porPedazos, const QJSValue &pedazo, const QJSValue &fin) {
    QNetworkRequest q{QUrl(url)};
    q.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::NoLessSafeRedirectPolicy);
    q.setTransferTimeout(ms);
    q.setHeader(QNetworkRequest::UserAgentHeader, QStringLiteral("T-Max"));
    for (auto i = cabeceras.begin(); i != cabeceras.end(); ++i) q.setRawHeader(i.key().toLatin1(), i.value().toString().toUtf8());
    QNetworkReply *r = m_red->get(q);
    // El motor de Qt es lento con textos enormes: la lista se le da en trozos de 16 mil letras.
    auto letras = std::make_shared<QStringDecoder>(QStringDecoder::Utf8);
    auto dar = [r, letras, pedazo] {
        while (r->bytesAvailable() > 0) {
            const QString t = letras->decode(r->read(16384));
            pedazo.call({t});
        }
    };
    if (porPedazos) connect(r, &QNetworkReply::readyRead, this, dar);
    connect(r, &QNetworkReply::finished, this, [r, dar, porPedazos, fin] {
        const int estado = r->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        QString error;
        // Un 401 o un 404 no es falla de red: el núcleo decide qué decir. Nunca se muestra la dirección (trae la clave).
        if (r->error() != QNetworkReply::NoError && estado == 0)
            error = r->error() == QNetworkReply::OperationCanceledError ? QStringLiteral("El servidor tardó demasiado en responder.") : QStringLiteral("No se pudo conectar con el servidor.");
        if (porPedazos) dar();
        fin.call({estado, porPedazos ? QString() : QString::fromUtf8(r->readAll()), error});
        r->deleteLater();
    });
}

void Trabajador::listo(const QString &error, const QString &guia) {
    m_urlGuia = guia;
    emit termino(error);
    if (error.isEmpty()) cargarGuia(false);
}

static constexpr qint64 HORA = 3600 * 1000LL;
static QString archivoGuia() { return QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + QStringLiteral("/guia.dat"); }

void Trabajador::emparejar(Guia &g) {
    if (!m_lista.isEmpty() && g.lista == m_lista) return;
    g.lista = m_lista;
    g.deCanal.clear();
    g.conGuia = 0;
    QJsonArray c;
    for (const auto &k : g.canales) c.append(QJsonArray{k.id, QJsonArray::fromStringList(k.nombres)});
    const QJSValue r = m_js->globalObject().property(QStringLiteral("emparejar")).call({QString::fromUtf8(QJsonDocument(c).toJson(QJsonDocument::Compact))});
    const auto l = QJsonDocument::fromJson(r.toString().toUtf8()).array();
    g.deCanal.reserve(l.size());
    for (const auto &v : l) {
        const int i = v.toInt(-1);
        g.deCanal.append(i);
        if (i >= 0 && !g.canales[i].programas.isEmpty()) g.conGuia++;
    }
}

void Trabajador::cargarGuia(bool forzar) {
    if (m_urlGuia.isEmpty()) return emit guiaLista({}, QStringLiteral("Esta lista no trae guía."));
    const qint64 ahora = QDateTime::currentMSecsSinceEpoch();
    if (!forzar && m_cuando == 0) {
        auto g = QSharedPointer<Guia>::create();
        if (abrirGuia(archivoGuia(), m_fuente, g.data()) && ahora - g->cuando < 24 * HORA) {
            emparejar(*g);
            m_cuando = g->cuando;
            emit guiaLista(g, {});
        }
    }
    if (forzar || ahora - m_cuando > 6 * HORA) bajarGuia();
}

void Trabajador::bajarGuia() {
    if (m_bajando) return;
    m_bajando = true;
    const qint64 ahora = QDateTime::currentMSecsSinceEpoch();
    emit guiaLista({}, QStringLiteral("Bajando la guía…"));
    QNetworkRequest q{QUrl(m_urlGuia)};
    q.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::NoLessSafeRedirectPolicy);
    q.setTransferTimeout(90000);
    q.setHeader(QNetworkRequest::UserAgentHeader, QStringLiteral("T-Max"));
    QNetworkReply *r = m_red->get(q);
    struct Lectura { Descompresor z; LectorXmltv l; Lectura(qint64 a) : l(a - 3 * HORA, a + 48 * HORA) {} };
    auto k = std::make_shared<Lectura>(ahora);
    auto dar = [r, k] { while (r->bytesAvailable() > 0) k->l.dar(k->z.dar(r->read(65536))); }; // se lee mientras baja: nunca está entera en memoria
    connect(r, &QNetworkReply::readyRead, this, dar);
    connect(r, &QNetworkReply::finished, this, [this, r, k, dar, ahora, fuente = m_fuente] {
        r->deleteLater();
        m_bajando = false;
        if (fuente != m_fuente) return cargarGuia(false); // cambió la lista mientras bajaba
        const int estado = r->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        if (r->error() != QNetworkReply::NoError) return emit guiaLista({}, estado ? QStringLiteral("La guía no se pudo bajar (el servidor respondió %1).").arg(estado) : QStringLiteral("La guía no se pudo bajar."));
        dar();
        auto g = QSharedPointer<Guia>::create();
        g->canales = k->l.terminar();
        g->cuando = ahora;
        if (k->z.mal() || g->canales.isEmpty()) return emit guiaLista({}, QStringLiteral("La guía llegó en un formato que no se entiende."));
        emparejar(*g);
        m_cuando = ahora;
        guardarGuia(archivoGuia(), m_fuente, *g);
        emit guiaLista(g, {});
    });
}

// ---------- Películas y series ----------
static QString archivoVod() { return QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + QStringLiteral("/vod.dat"); }

void Trabajador::categorias(const QString &tipo, const QString &json) {
    if (!m_vod) m_vod = QSharedPointer<DatosVod>::create();
    auto &c = tipo == QLatin1String("m") ? m_vod->peliculas : m_vod->series;
    for (const auto &v : QJsonDocument::fromJson(json.toUtf8()).array()) c.categorias << v.toString();
}

void Trabajador::titulos(const QString &tipo, const QString &json) {
    if (!m_vod) return;
    auto &c = tipo == QLatin1String("m") ? m_vod->peliculas : m_vod->series;
    for (const auto &v : QJsonDocument::fromJson(json.toUtf8()).array()) {
        const auto a = v.toArray(); // [id, título, póster, ext, categoría, año, calificación, agregado]
        c.titulos.append({a[0].toString(), a[1].toString(), a[2].toString(), a[3].toString(), a[4].toInt(-1), a[5].toInt(), float(a[6].toDouble()), qint64(a[7].toDouble())});
    }
}

void Trabajador::vodListo(const QString &error) {
    m_pidiendoVod = false;
    auto v = std::exchange(m_vod, {});
    if (m_fuenteVod != m_fuente) return;
    if (!v || (v->peliculas.titulos.isEmpty() && v->series.titulos.isEmpty())) return emit vodLista({}, error.isEmpty() ? QStringLiteral("Esta lista no trae películas ni series.") : error);
    m_cuandoVod = v->cuando = QDateTime::currentMSecsSinceEpoch();
    if (!m_esM3u && error.isEmpty()) guardarVod(archivoVod(), m_fuente, *v);
    emit vodLista(v, error);
}

void Trabajador::cargarVod(bool forzar) {
    if (!m_js || m_pidiendoVod) return;
    const qint64 ahora = QDateTime::currentMSecsSinceEpoch();
    if (!forzar && !m_esM3u && m_cuandoVod == 0) {
        auto v = QSharedPointer<DatosVod>::create();
        if (abrirVod(archivoVod(), m_fuente, v.data())) {
            m_cuandoVod = v->cuando;
            emit vodLista(v, {});
        }
    }
    if (!forzar && ahora - m_cuandoVod < 12 * HORA) return emit vodLista({}, {});
    m_pidiendoVod = true;
    m_fuenteVod = m_fuente;
    m_vod = QSharedPointer<DatosVod>::create();
    const QJSValue r = m_js->globalObject().property(QStringLiteral("cargarVod")).call();
    if (r.isError()) vodListo(r.toString());
}

void Trabajador::pedirFicha(const QString &tipo, const QString &id, const QString &ext) {
    if (!m_js) return;
    const QJSValue r = m_js->globalObject().property(QStringLiteral("ficha")).call({tipo, id, ext});
    if (r.isError()) qWarning("ficha: %s", qPrintable(r.toString()));
}

void Trabajador::canales(const QString &json) {
    m_lista = QCryptographicHash::hash(m_lista + json.toUtf8(), QCryptographicHash::Sha1);
    QVector<QStringList> f;
    const auto filas = QJsonDocument::fromJson(json.toUtf8()).array();
    f.reserve(filas.size());
    for (const auto &v : filas) {
        const auto a = v.toArray();
        f << QStringList{a[0].toString(), a[1].toString(), QString::number(a[2].toInt()), a[3].toString(), a[4].toString()};
    }
    emit tanda(f);
}

Cerebro::Cerebro(QObject *parent) : QObject(parent) {
    auto *t = new Trabajador;
    t->moveToThread(&m_hilo);
    connect(&m_hilo, &QThread::finished, t, &QObject::deleteLater);
    connect(this, &Cerebro::pedirCarga, t, &Trabajador::cargar);
    connect(t, &Trabajador::tanda, this, [this](const QVector<QStringList> &filas) {
        for (const auto &f : filas) {
            auto g = m_indice.find(f[1]);
            if (g == m_indice.end()) {
                g = m_indice.insert(f[1], m_nuevosGrupos.size());
                m_nuevosGrupos.append({f[1], 0});
            }
            m_nuevosGrupos[*g].canales++;
            m_nuevos.append({f[0], f[3], f[4], *g, f[2].toInt()});
        }
        m_mensaje = QStringLiteral("Leyendo la lista… %L1 canales").arg(m_nuevos.size());
        emit cambio();
    });
    connect(t, &Trabajador::termino, this, [this](const QString &error) {
        m_cargando = false;
        if (error.isEmpty() && !m_nuevos.isEmpty()) {
            vaciarVod();
            m_guia.reset();
            m_version++;
            emit cambioGuia();
            emit listaNueva();
            m_canales.todos = std::move(m_nuevos);
            m_canales.abrirGrupo(-1);
            m_grupos.poner(std::move(m_nuevosGrupos));
            m_mensaje = QStringLiteral("%L1 canales en %2 s").arg(m_canales.todos.size()).arg((QDateTime::currentMSecsSinceEpoch() - m_inicio) / 1000.0, 0, 'f', 1);
        } else {
            m_mensaje = error.isEmpty() ? QStringLiteral("La lista llegó vacía.") : error;
        }
        m_nuevos.clear();
        m_nuevosGrupos.clear();
        m_indice.clear();
        emit cambio();
    });
    connect(this, &Cerebro::pedirGuia, t, &Trabajador::cargarGuia);
    connect(t, &Trabajador::guiaLista, this, [this](const GuiaP &g, const QString &mensaje) {
        if (g) {
            m_guia = g;
            m_version++;
        }
        m_mensajeGuia = g ? QStringLiteral("Guía en %L1 de %L2 canales").arg(g->conGuia).arg(g->deCanal.size()) : mensaje;
        emit cambioGuia();
    });
    connect(this, &Cerebro::pedirVod, t, &Trabajador::cargarVod);
    connect(this, &Cerebro::fichaPedida, t, &Trabajador::pedirFicha);
    connect(t, &Trabajador::vodLista, this, [this](const VodP &v, const QString &mensaje) {
        if (v) {
            m_peliculas.poner(v, &v->peliculas);
            m_series.poner(v, &v->series);
        }
        m_cargandoVod = false;
        m_mensajeVod = mensaje;
        emit cambioVod();
    });
    connect(t, &Trabajador::fichaLista, this, [this](const QString &json) { emit fichaLista(QJsonDocument::fromJson(json.toUtf8()).object().toVariantMap()); });
    m_cadaHora.setInterval(60 * 60 * 1000); // el hilo del cerebro decide si ya toca bajarla otra vez
    connect(&m_cadaHora, &QTimer::timeout, this, [this] { if (!m_canales.todos.isEmpty()) emit pedirGuia(false); });
    m_cadaHora.start();
    m_hilo.start();
    m_fuente = QSettings().value(QStringLiteral("fuente")).toMap();
    if (!m_fuente.isEmpty()) cargar(m_fuente, false);
}

Cerebro::~Cerebro() {
    m_hilo.quit();
    m_hilo.wait();
}

void Cerebro::cargar(const QVariantMap &f, bool guardar) {
    if (m_cargando) return;
    m_cargando = true;
    m_mensaje = QStringLiteral("Conectando…");
    m_inicio = QDateTime::currentMSecsSinceEpoch();
    m_fuente = f;
    if (guardar) QSettings().setValue(QStringLiteral("fuente"), f);
    emit cambio();
    emit pedirCarga(QString::fromUtf8(QJsonDocument(QJsonObject::fromVariantMap(f)).toJson(QJsonDocument::Compact)));
}

void Cerebro::vaciarVod() {
    m_peliculas.poner({}, nullptr);
    m_series.poner({}, nullptr);
    m_mensajeVod.clear();
    m_cargandoVod = false;
    emit cambioVod();
}

QString Cerebro::claveFuente() const {
    QString url = m_fuente.value(QStringLiteral("url")).toString().trimmed().toLower();
    while (url.endsWith(QLatin1Char('/'))) url.chop(1);
    const QString de = m_fuente.value(QStringLiteral("tipo")).toString() + QLatin1Char('|') + url + QLatin1Char('|') + m_fuente.value(QStringLiteral("usuario")).toString();
    return QString::fromLatin1(QCryptographicHash::hash(de.toUtf8(), QCryptographicHash::Sha256).toHex().left(12));
}

void Cerebro::cargarVod(bool forzar) {
    if (m_cargandoVod || m_canales.todos.isEmpty()) return;
    m_cargandoVod = true;
    m_mensajeVod = QStringLiteral("Leyendo películas y series…");
    emit cambioVod();
    emit pedirVod(forzar);
}

void Cerebro::actualizarGuia() { if (!m_canales.todos.isEmpty()) emit pedirGuia(true); }

const QVector<Programa> *Cerebro::deCanal(int id) const {
    if (!m_guia || id < 0 || id >= m_guia->deCanal.size()) return nullptr;
    const int i = m_guia->deCanal[id];
    return i < 0 ? nullptr : &m_guia->canales[i].programas;
}

static QVariantMap mapa(const Programa &p) {
    return {{QStringLiteral("titulo"), p.titulo}, {QStringLiteral("descripcion"), p.descripcion}, {QStringLiteral("inicio"), double(p.inicio)}, {QStringLiteral("fin"), double(p.fin)}};
}

QVariantList Cerebro::programas(int id, double desde, double hasta) const {
    QVariantList r;
    if (const auto *l = deCanal(id))
        for (const auto &p : *l) {
            if (p.inicio >= hasta) break;
            if (p.fin > desde) r << mapa(p);
        }
    return r;
}

QVariantMap Cerebro::programaEn(int id, double cuando) const {
    if (const auto *l = deCanal(id))
        for (const auto &p : *l) {
            if (p.inicio > cuando) break;
            if (p.fin > cuando) return mapa(p);
        }
    return {};
}

QVariantMap Cerebro::siguiente(int id, double cuando) const {
    if (const auto *l = deCanal(id))
        for (const auto &p : *l)
            if (p.inicio > cuando) return mapa(p);
    return {};
}

void Cerebro::olvidar() {
    m_guia.reset();
    m_version++;
    m_mensajeGuia.clear();
    QFile::remove(archivoGuia());
    QFile::remove(archivoVod());
    vaciarVod();
    emit cambioGuia();
    emit listaNueva();
    QSettings().remove(QStringLiteral("fuente"));
    m_fuente.clear();
    m_canales.todos.clear();
    m_canales.abrirGrupo(-1);
    m_grupos.poner({});
    m_mensaje.clear();
    emit cambio();
}
