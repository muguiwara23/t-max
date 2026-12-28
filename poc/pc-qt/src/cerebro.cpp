#include "cerebro.h"
#include "base.h"
#include "cajas.h"
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJSEngine>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QQmlEngine>
#include <QSettings>
#include <QStandardPaths>
#include <QTimeZone>
#include <QUrl>

static QString carpeta() { return QStandardPaths::writableLocation(QStandardPaths::AppDataLocation); }
static QString archivoGuia(const QString &fuente) {
    QString n;
    for (const QChar c : fuente) if (c.isLetterOrNumber() || c == QLatin1Char('-')) n += c;
    return QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + QStringLiteral("/guia-") + n + QStringLiteral(".dat");
}

// ---------- En el hilo del cerebro ----------
Trabajador::Trabajador() = default;
Trabajador::~Trabajador() {
    m_hiloCajas.quit();
    m_hiloCajas.wait();
}

bool Trabajador::arrancar() {
    if (m_js) return m_falla.isEmpty();
    if (qEnvironmentVariableIsSet("TMAX_PRUEBA")) QDir(carpeta()).removeRecursively(); // la prueba usa su propia carpeta y empieza de cero
    m_base = std::make_unique<Base>(carpeta());
    m_js = new QJSEngine(this);
    m_red = new QNetworkAccessManager(this);
    m_js->installExtensions(QJSEngine::ConsoleExtension);
    QJSEngine::setObjectOwnership(this, QJSEngine::CppOwnership);
    m_js->globalObject().setProperty(QStringLiteral("nativo"), m_js->newQObject(this));
    QFile f(QStringLiteral(":/gen/cerebro.js"));
    const QJSValue r = f.open(QIODevice::ReadOnly) ? m_js->evaluate(QString::fromUtf8(f.readAll()), QStringLiteral("cerebro.js")) : QJSValue();
    if (r.isError()) m_falla = QStringLiteral("El núcleo no arrancó: %1 (línea %2)").arg(r.toString()).arg(r.property(QStringLiteral("lineNumber")).toInt());
    return m_falla.isEmpty();
}

void Trabajador::atender(int id, const QString &nombre, const QString &json) {
    if (!arrancar()) return contesta(id, {}, m_falla);
    const QJSValue r = m_js->globalObject().property(QStringLiteral("atender")).call({id, nombre, json});
    if (r.isError()) contesta(id, {}, r.toString());
}

QString Trabajador::videos() const { return QStandardPaths::writableLocation(qEnvironmentVariableIsSet("TMAX_PRUEBA") ? QStandardPaths::AppDataLocation : QStandardPaths::MoviesLocation) + QStringLiteral("/T-Max"); }

double Trabajador::archivo(const QString &modo, const QString &ruta) {
    if (modo == QLatin1String("carpeta")) return QDir().mkpath(ruta) ? 1 : 0;
    if (modo == QLatin1String("borra")) return QFile::remove(ruta) ? 1 : 0;
    const QFileInfo f(ruta);
    return f.isFile() ? double(f.size()) : -1;
}

void Trabajador::cajas(const QJSValue &alLlegar) {
    m_alLlegar = alLlegar;
    auto *c = new Cajas;
    c->moveToThread(&m_hiloCajas);
    connect(&m_hiloCajas, &QThread::finished, c, &QObject::deleteLater);
    connect(this, &Trabajador::abrirCaja, c, &Cajas::abrir);
    connect(this, &Trabajador::mandarCaja, c, &Cajas::mandar);
    connect(this, &Trabajador::cerrarCaja, c, &Cajas::cerrar);
    connect(c, &Cajas::mensaje, this, [this](const QString &clave, const QString &texto) {
        const QJSValue r = m_alLlegar.call({clave, texto});
        if (r.isError()) qWarning("caja: %s", qPrintable(r.toString()));
    });
    m_hiloCajas.setStackSize(8u << 20);
    m_hiloCajas.start();
}

QString Trabajador::zona() const { return QString::fromLatin1(QTimeZone::systemTimeZoneId()); }
QString Trabajador::sql(const QString &modo, const QString &orden, const QString &params) { return m_base->sql(modo, orden, params); }
QString Trabajador::meter(const QString &tabla, const QString &cols, const QString &filas) { return m_base->meter(tabla, cols, filas); }
QString Trabajador::llave(const QString &modo, const QString &nombre, const QString &valor) { return m_base->llave(modo, nombre, valor); }

int Trabajador::despues(double ms, const QJSValue &f) {
    const int id = ++m_reloj;
    auto *t = new QTimer(this);
    t->setSingleShot(true);
    m_relojes.insert(id, t);
    connect(t, &QTimer::timeout, this, [this, id, f] {
        if (auto *x = m_relojes.take(id)) x->deleteLater();
        const QJSValue r = f.call();
        if (r.isError()) qWarning("cerebro: %s", qPrintable(r.toString()));
    });
    t->start(int(qBound(0.0, ms, 2147483000.0)));
    return id;
}

QString Trabajador::partes(double ms, const QString &z) const {
    const QTimeZone t(z.toLatin1());
    if (!t.isValid()) return {};
    const QDateTime d = QDateTime::fromMSecsSinceEpoch(qint64(ms), t);
    return QStringLiteral("{\"y\":%1,\"mo\":%2,\"d\":%3,\"h\":%4,\"mi\":%5}").arg(d.date().year()).arg(d.date().month()).arg(d.date().day()).arg(d.time().hour()).arg(d.time().minute());
}

QNetworkRequest Trabajador::peticion(const QString &url, const QVariantMap &cabeceras, int ms) const {
    QNetworkRequest q{QUrl(url)};
    q.setTransferTimeout(ms);
    // Se sigue cualquier cambio de dirección, también de https a http: hay portales y listas que lo hacen.
    q.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::UserVerifiedRedirectPolicy);
    q.setHeader(QNetworkRequest::UserAgentHeader, QStringLiteral("T-Max"));
    for (auto i = cabeceras.begin(); i != cabeceras.end(); ++i) {
        q.setRawHeader(i.key().toLatin1(), i.value().toString().toUtf8());
        if (i.key().compare(QLatin1String("Cookie"), Qt::CaseInsensitive) == 0) { // la del portal va tal cual: si no, Qt la cambia por las que mandó el servidor
            q.setAttribute(QNetworkRequest::CookieLoadControlAttribute, QNetworkRequest::Manual);
            q.setAttribute(QNetworkRequest::CookieSaveControlAttribute, QNetworkRequest::Manual);
        }
    }
    return q;
}

void Trabajador::pedir(const QString &url, const QVariantMap &cabeceras, int ms, const QJSValue &fin) {
    alTerminar(m_red->get(peticion(url, cabeceras, ms)), fin);
}

void Trabajador::mandar(const QString &metodo, const QString &url, const QVariantMap &cabeceras, const QString &cuerpo, int ms, const QJSValue &fin) {
    // En la prueba automática, los servicios de internet son de mentiras.
    static const QString falsa = qEnvironmentVariableIsSet("TMAX_PRUEBA") ? qEnvironmentVariable("TMAX_RED_FALSA") : QString();
    alTerminar(m_red->sendCustomRequest(peticion(!falsa.isEmpty() && url.startsWith(QLatin1String("https://")) ? falsa + url.mid(8) : url, cabeceras, ms), metodo.toLatin1(), cuerpo.toUtf8()), fin);
}

void Trabajador::alTerminar(QNetworkReply *r, const QJSValue &fin) {
    connect(r, &QNetworkReply::redirected, r, &QNetworkReply::redirectAllowed);
    connect(r, &QNetworkReply::finished, this, [r, fin] {
        r->deleteLater();
        const int estado = r->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        QString error; // un 401 o un 404 no es falla de red: el núcleo decide qué decir
        if (r->error() != QNetworkReply::NoError && estado == 0) error = r->error() == QNetworkReply::OperationCanceledError || r->error() == QNetworkReply::TimeoutError ? QStringLiteral("tarde") : QStringLiteral("red");
        QJsonObject h;
        for (const auto &p : r->rawHeaderPairs()) h[QString::fromLatin1(p.first).toLower()] = QString::fromUtf8(p.second);
        h[QStringLiteral(":url")] = r->url().toString(QUrl::FullyEncoded); // a dónde llegó, si lo mandaron a otro lado
        const QJSValue v = fin.call({estado, QString::fromUtf8(r->readAll()), QString::fromUtf8(QJsonDocument(h).toJson(QJsonDocument::Compact)), error});
        if (v.isError()) qWarning("cerebro: %s", qPrintable(v.toString()));
    });
}

void Trabajador::guia(const QString &fuente, const QString &url, const QVariantMap &cabeceras, double desde, double hasta, double minutos, const QJSValue &fin) {
    QNetworkReply *r = m_red->get(peticion(url, cabeceras, 120000));
    connect(r, &QNetworkReply::redirected, r, &QNetworkReply::redirectAllowed);
    const qint64 mover = qint64(minutos * 60000);
    struct Lectura { Descompresor z; LectorXmltv l; Lectura(qint64 a, qint64 b) : l(a, b) {} };
    auto k = std::make_shared<Lectura>(qint64(desde) - mover, qint64(hasta) - mover);
    auto dar = [r, k] { if (r->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() < 300) while (r->bytesAvailable() > 0) k->l.dar(k->z.dar(r->read(65536))); }; // se lee mientras baja: nunca está entera en memoria
    connect(r, &QNetworkReply::readyRead, this, dar);
    connect(r, &QNetworkReply::finished, this, [this, r, k, dar, fuente, mover, fin] {
        r->deleteLater();
        const int estado = r->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        if (r->error() != QNetworkReply::NoError) { fin.call({QString(), estado ? QStringLiteral("no se pudo bajar (el servidor respondió %1)").arg(estado) : QStringLiteral("no se pudo bajar")}); return; }
        dar();
        auto g = QSharedPointer<Guia>::create();
        g->canales = k->l.terminar();
        g->cuando = QDateTime::currentMSecsSinceEpoch();
        if (k->z.mal() || g->canales.isEmpty()) { fin.call({QString(), QStringLiteral("llegó en un formato que no se entiende")}); return; }
        QJsonArray c;
        for (auto &x : g->canales) {
            if (mover) for (auto &p : x.programas) { p.inicio += mover; p.fin += mover; }
            c.append(QJsonArray{x.id, QJsonArray::fromStringList(x.nombres), x.logo});
        }
        g->armar();
        guardarGuia(archivoGuia(fuente), *g);
        m_guias[fuente] = g;
        emit guiaLista(fuente, g);
        fin.call({QString::fromUtf8(QJsonDocument(c).toJson(QJsonDocument::Compact)), QString()});
    });
}

void Trabajador::abrirGuia(const QString &fuente) {
    if (!m_guias.contains(fuente)) {
        auto g = QSharedPointer<Guia>::create();
        if (!::abrirGuia(archivoGuia(fuente), g.data())) return;
        m_guias[fuente] = g;
    }
    emit guiaLista(fuente, m_guias[fuente]);
}

void Trabajador::olvidarGuia(const QString &fuente) { m_guias.remove(fuente); QFile::remove(archivoGuia(fuente)); emit guiaLista(fuente, {}); }

static QString simple(const QString &t) { // sin acentos ni mayúsculas
    QString r;
    for (const QChar c : t.normalized(QString::NormalizationForm_D)) if (c.category() != QChar::Mark_NonSpacing) r += c.toLower();
    return r;
}

QString Trabajador::buscarGuia(const QString &fuente, const QString &texto, int cuantos) {
    QJsonArray r;
    if (const GuiaP g = m_guias.value(fuente)) {
        const QString t = simple(texto);
        const qint64 ahora = QDateTime::currentMSecsSinceEpoch();
        QVector<QPair<const Programa *, const CanalGuia *>> l;
        for (const auto &c : g->canales) for (const auto &p : c.programas) if (p.fin > ahora && simple(p.titulo).contains(t)) l.append({&p, &c});
        std::stable_sort(l.begin(), l.end(), [](const auto &a, const auto &b) { return a.first->inicio < b.first->inicio; });
        for (const auto &x : l) { if (r.size() >= cuantos) break; r.append(QJsonArray{x.second->id, x.first->titulo, x.first->descripcion, double(x.first->inicio), double(x.first->fin)}); }
    }
    return QString::fromUtf8(QJsonDocument(r).toJson(QJsonDocument::Compact));
}

// ---------- En el hilo de las pantallas ----------
Cerebro::Cerebro(QObject *parent) : QObject(parent) {
    auto *t = new Trabajador;
    t->moveToThread(&m_hilo);
    connect(&m_hilo, &QThread::finished, t, &QObject::deleteLater);
    connect(this, &Cerebro::pedido, t, &Trabajador::atender);
    connect(this, &Cerebro::guiaPedida, t, &Trabajador::abrirGuia);
    connect(t, &Trabajador::guiaLista, this, [this](const QString &fuente, const GuiaP &g) {
        if (g) m_guias[fuente] = g; else m_guias.remove(fuente);
        m_version++;
        emit cambioGuia();
    });
    connect(t, &Trabajador::avisado, this, [this](const QString &que, const QString &json) { emit aviso(que, QJsonDocument::fromJson(json.toUtf8()).object().toVariantMap()); });
    connect(t, &Trabajador::contestado, this, [this](int id, const QString &json, const QString &error) {
        if (id == m_corta) { // guía corta de un canal
            m_corta = 0;
            Corta c;
            for (const auto &v : QJsonDocument::fromJson(json.toUtf8()).array()) {
                Programa p;
                p.titulo = v.toArray()[0].toString();
                p.descripcion = v.toArray()[1].toString();
                p.inicio = qint64(v.toArray()[2].toDouble());
                p.fin = qint64(v.toArray()[3].toDouble());
                c.programas.append(p);
            }
            c.hasta = QDateTime::currentMSecsSinceEpoch() + (c.programas.isEmpty() ? 5 : 20) * 60000;
            m_cortas[m_claveCorta] = c;
            m_version++;
            emit cambioGuia();
            return otraCorta();
        }
        const auto e = m_esperan.take(id);
        QJSValue r;
        if (!error.isEmpty()) {
            if (e.second.isCallable()) r = e.second.call({error}); else qWarning("cerebro: %s", qPrintable(error));
        } else if (e.first.isCallable()) r = e.first.call({m_motor->globalObject().property(QStringLiteral("JSON")).property(QStringLiteral("parse")).call({json})});
        if (r.isError()) qWarning("pantalla: %s (%s:%d)", qPrintable(r.toString()), qPrintable(r.property(QStringLiteral("fileName")).toString()), r.property(QStringLiteral("lineNumber")).toInt());
    });
    m_prontoCorta.setSingleShot(true);
    m_prontoCorta.setInterval(350);
    connect(&m_prontoCorta, &QTimer::timeout, this, &Cerebro::otraCorta);
    m_hilo.start();
}

Cerebro::~Cerebro() {
    m_hilo.quit();
    m_hilo.wait();
}

void Cerebro::pedir(const QString &nombre, const QJSValue &args, const QJSValue &ok, const QJSValue &mal) {
    const int id = ++m_id;
    m_esperan.insert(id, {ok, mal});
    emit pedido(id, nombre, args.isArray() ? m_motor->globalObject().property(QStringLiteral("JSON")).property(QStringLiteral("stringify")).call({args}).toString() : QStringLiteral("[]"));
}

void Cerebro::pedirCorta(const QString &clave) {
    const auto c = m_cortas.constFind(clave);
    if (c != m_cortas.constEnd() && c->hasta > QDateTime::currentMSecsSinceEpoch()) return;
    m_porPedir.removeAll(clave);
    m_porPedir.append(clave);
    if (m_porPedir.size() > 20) m_porPedir.removeFirst();
    m_prontoCorta.start();
}

void Cerebro::otraCorta() {
    if (m_corta || m_porPedir.isEmpty()) return;
    m_claveCorta = m_porPedir.takeLast();
    m_corta = ++m_id;
    emit pedido(m_corta, QStringLiteral("corta"), QString::fromUtf8(QJsonDocument(QJsonArray{m_claveCorta}).toJson(QJsonDocument::Compact)));
}

QVariantList Cerebro::heredar() {
    QVariantList r;
    QSettings s;
    if (qEnvironmentVariableIsSet("TMAX_PRUEBA") || s.value(QStringLiteral("heredadas")).toBool()) return r;
    s.setValue(QStringLiteral("heredadas"), true);
    for (const QString &t : {QStringLiteral("xtream"), QStringLiteral("m3u"), QStringLiteral("stalker")}) {
        QVariantMap f = s.value(QStringLiteral("fuentes/") + t).toMap();
        if (f.isEmpty() && s.value(QStringLiteral("fuente")).toMap().value(QStringLiteral("tipo")).toString() == t) f = s.value(QStringLiteral("fuente")).toMap();
        if (f.isEmpty()) continue;
        QVariantMap d{{QStringLiteral("tipo"), t}, {QStringLiteral("nombre"), t == QLatin1String("xtream") ? QStringLiteral("Mi Xtream") : t == QLatin1String("m3u") ? QStringLiteral("Mi lista M3U") : QStringLiteral("Mi portal")},
                      {t == QLatin1String("m3u") ? QStringLiteral("m3u") : QStringLiteral("servidor"), f[QStringLiteral("url")]}, {QStringLiteral("guia"), f[QStringLiteral("guia")]}, {QStringLiteral("mac"), f[QStringLiteral("mac")]},
                      {QStringLiteral("serie"), f[QStringLiteral("serie")]}, {QStringLiteral("aparato1"), f[QStringLiteral("aparato1")]}, {QStringLiteral("aparato2"), f[QStringLiteral("aparato2")]}};
        const bool p = t == QLatin1String("stalker");
        d[p ? QStringLiteral("portalUsuario") : QStringLiteral("usuario")] = f[QStringLiteral("usuario")];
        d[p ? QStringLiteral("portalClave") : QStringLiteral("clave")] = f[QStringLiteral("clave")];
        r << d;
    }
    return r;
}

const QVector<Programa> *Cerebro::de(const QString &fuente, const QString &epg, const QString &clave) const {
    if (!epg.isEmpty())
        if (const auto g = m_guias.constFind(fuente); g != m_guias.constEnd())
            if (const int i = (*g)->indice.value(epg, -1); i >= 0) return &(*g)->canales[i].programas;
    const auto c = m_cortas.constFind(clave);
    return c == m_cortas.constEnd() ? nullptr : &c->programas;
}

static QVariantMap mapa(const Programa &p) {
    return {{QStringLiteral("titulo"), p.titulo}, {QStringLiteral("descripcion"), p.descripcion}, {QStringLiteral("inicio"), double(p.inicio)}, {QStringLiteral("fin"), double(p.fin)}};
}

QVariantList Cerebro::programas(const QString &f, const QString &e, const QString &k, double desde, double hasta) const {
    QVariantList r;
    if (const auto *l = de(f, e, k))
        for (const auto &p : *l) {
            if (p.inicio >= hasta) break;
            if (p.fin > desde) r << mapa(p);
        }
    return r;
}

QVariantMap Cerebro::programaEn(const QString &f, const QString &e, const QString &k, double cuando) const {
    if (const auto *l = de(f, e, k))
        for (const auto &p : *l) {
            if (p.inicio > cuando) break;
            if (p.fin > cuando) return mapa(p);
        }
    return {};
}

QVariantMap Cerebro::siguiente(const QString &f, const QString &e, const QString &k, double cuando) const {
    if (const auto *l = de(f, e, k))
        for (const auto &p : *l)
            if (p.inicio > cuando) return mapa(p);
    return {};
}

bool Cerebro::guardarTexto(const QUrl &a, const QString &t) const {
    QFile f(a.isLocalFile() ? a.toLocalFile() : a.toString());
    return f.open(QIODevice::WriteOnly) && f.write(t.toUtf8()) >= 0;
}

QString Cerebro::leerTexto(const QUrl &a) const {
    QFile f(a.isLocalFile() ? a.toLocalFile() : a.toString());
    return f.open(QIODevice::ReadOnly) ? QString::fromUtf8(f.readAll()) : QString();
}
