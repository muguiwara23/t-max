#include "cerebro.h"
#include <QDateTime>
#include <QFile>
#include <QJSEngine>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QSettings>
#include <QStringDecoder>

QVariant ListaGrupos::data(const QModelIndex &i, int rol) const {
    if (i.row() < 0 || i.row() >= grupos.size()) return {};
    const Grupo &g = grupos[i.row()];
    return rol == Qt::UserRole ? QVariant(g.nombre) : QVariant(g.canales);
}

QVariant ListaCanales::data(const QModelIndex &i, int rol) const {
    if (i.row() < 0 || i.row() >= filas.size()) return {};
    const Canal &c = todos[filas[i.row()]];
    return rol == Qt::UserRole ? QVariant(c.nombre) : rol == Qt::UserRole + 1 ? QVariant(c.numero) : QVariant(c.logo);
}

QVariantMap ListaCanales::canal(int fila) const {
    if (fila < 0 || fila >= filas.size()) return {};
    const Canal &c = todos[filas[fila]];
    return {{QStringLiteral("nombre"), c.nombre}, {QStringLiteral("numero"), c.numero}, {QStringLiteral("direccion"), c.direccion}};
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

void Trabajador::canales(const QString &json) {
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

void Cerebro::olvidar() {
    QSettings().remove(QStringLiteral("fuente"));
    m_fuente.clear();
    m_canales.todos.clear();
    m_canales.abrirGrupo(-1);
    m_grupos.poner({});
    m_mensaje.clear();
    emit cambio();
}
