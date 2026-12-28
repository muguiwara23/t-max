#include "avance.h"
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QSaveFile>
#include <QStandardPaths>
#include <QSet>
#include <algorithm>

static QHash<QString, QStringList> listas(const QJsonObject &o) {
    QHash<QString, QStringList> r;
    for (auto i = o.begin(); i != o.end(); ++i)
        for (const auto &v : i.value().toArray()) r[i.key()] << v.toString();
    return r;
}
static QJsonObject json(const QHash<QString, QStringList> &l) {
    QJsonObject r;
    for (auto i = l.begin(); i != l.end(); ++i) r[i.key()] = QJsonArray::fromStringList(i.value());
    return r;
}

Avance::Avance(QObject *parent) : QObject(parent) {
    const QString dir = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
    QDir().mkpath(dir);
    m_archivo = dir + QStringLiteral("/avance.json");
    if (qEnvironmentVariableIsSet("TMAX_PRUEBA")) QFile::remove(m_archivo); // la prueba usa su propia carpeta y empieza de cero
    QFile f(m_archivo);
    if (f.open(QIODevice::ReadOnly)) {
        const QByteArray crudo = f.readAll();
        const QJsonObject o = QJsonDocument::fromJson(crudo).object();
        m_vistos = o[QStringLiteral("vistos")].toObject();
        m_miLista = o[QStringLiteral("miLista")].toObject();
        m_favoritos = listas(o[QStringLiteral("favoritos")].toObject());
        m_recientes = listas(o[QStringLiteral("recientes")].toObject());
        // Si algún día no se entiende, se aparta en vez de pisarlo.
        if (o.isEmpty() && !crudo.trimmed().isEmpty()) QFile::copy(m_archivo, m_archivo + QStringLiteral(".no-se-pudo-leer"));
    }
    m_pronto.setSingleShot(true);
    m_pronto.setInterval(1500);
    connect(&m_pronto, &QTimer::timeout, this, &Avance::escribir);
}

void Avance::toco() {
    m_sucio = true;
    if (!m_pronto.isActive()) m_pronto.start();
    m_version++;
    emit cambio();
}

void Avance::tocoCanales() {
    m_sucio = true;
    if (!m_pronto.isActive()) m_pronto.start();
    m_versionCanales++;
    emit cambioCanales();
}

void Avance::favorito(const QString &fuente, const QString &canal, bool si) {
    auto &l = m_favoritos[fuente];
    if (canal.isEmpty() || l.contains(canal) == si) return;
    if (si) l << canal; else l.removeAll(canal);
    tocoCanales();
}

void Avance::reciente(const QString &fuente, const QString &canal) {
    auto &l = m_recientes[fuente];
    if (canal.isEmpty() || (!l.isEmpty() && l.first() == canal)) return;
    l.removeAll(canal);
    l.prepend(canal);
    while (l.size() > 30) l.removeLast();
    tocoCanales();
}

void Avance::escribir() {
    if (!m_sucio) return;
    QSaveFile f(m_archivo);
    if (!f.open(QIODevice::WriteOnly)) return;
    f.write(QJsonDocument(QJsonObject{{QStringLiteral("formato"), 1}, {QStringLiteral("vistos"), m_vistos}, {QStringLiteral("miLista"), m_miLista}, {QStringLiteral("favoritos"), json(m_favoritos)}, {QStringLiteral("recientes"), json(m_recientes)}}).toJson(QJsonDocument::Compact));
    if (f.commit()) m_sucio = false;
}

void Avance::guardar(const QString &clave, const QVariantMap &datos) {
    QJsonObject o = m_vistos.value(clave).toObject();
    const QJsonObject n = QJsonObject::fromVariantMap(datos);
    for (auto i = n.begin(); i != n.end(); ++i) o[i.key()] = i.value();
    o[QStringLiteral("fecha")] = double(QDateTime::currentMSecsSinceEpoch());
    m_vistos[clave] = o;
    toco();
}

void Avance::olvidar(const QString &clave) {
    if (!m_vistos.contains(clave)) return;
    m_vistos.remove(clave);
    toco();
}

static QVariantList enOrden(QVector<QJsonObject> l) {
    std::stable_sort(l.begin(), l.end(), [](const QJsonObject &a, const QJsonObject &b) { return a[QStringLiteral("fecha")].toDouble() > b[QStringLiteral("fecha")].toDouble(); });
    QVariantList r;
    for (const auto &o : l) r << o.toVariantMap();
    return r;
}

QVariantList Avance::continuar(const QString &fuente, const QString &tipo, int cuantos) const {
    QVector<QJsonObject> l;
    const QString cual = tipo == QLatin1String("m") ? QStringLiteral("m") : QStringLiteral("e");
    for (auto i = m_vistos.begin(); i != m_vistos.end(); ++i) {
        const QJsonObject o = i.value().toObject();
        if (!i.key().startsWith(fuente + QLatin1Char(':')) || o[QStringLiteral("tipo")].toString() != cual) continue;
        if (cual == QLatin1String("m") && (o[QStringLiteral("visto")].toBool() || o[QStringLiteral("pos")].toDouble() < 30)) continue;
        l << o;
    }
    QVariantList r;
    QSet<QString> series;
    for (const auto &v : enOrden(l)) {
        const QString s = v.toMap().value(QStringLiteral("serie")).toString();
        if (cual == QLatin1String("e")) {
            if (s.isEmpty() || series.contains(s)) continue;
            series.insert(s);
        }
        r << v;
        if (r.size() >= cuantos) break;
    }
    return r;
}

void Avance::miLista(const QString &clave, const QVariantMap &titulo, bool si) {
    if (si) {
        QJsonObject o = QJsonObject::fromVariantMap(titulo);
        o[QStringLiteral("fecha")] = double(QDateTime::currentMSecsSinceEpoch());
        m_miLista[clave] = o;
    } else m_miLista.remove(clave);
    toco();
}

QVariantList Avance::laLista(const QString &fuente, const QString &tipo) const {
    QVector<QJsonObject> l;
    for (auto i = m_miLista.begin(); i != m_miLista.end(); ++i)
        if (i.key().startsWith(fuente + QLatin1Char(':') + tipo + QLatin1Char(':'))) l << i.value().toObject();
    return enOrden(l);
}
