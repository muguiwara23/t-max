#include "base.h"
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QSaveFile>
#include <QSqlError>
#include <QSqlField>
#include <QSqlQuery>
#include <QSqlRecord>
#include <cmath>

Base::Base(const QString &carpeta) {
    QDir().mkpath(carpeta);
    m_db = QSqlDatabase::addDatabase(QStringLiteral("QSQLITE"), QStringLiteral("tmax"));
    m_db.setDatabaseName(carpeta + QStringLiteral("/tmax.db"));
    if (!m_db.open()) m_error = m_db.lastError().text();
    else QSqlQuery(m_db).exec(QStringLiteral("PRAGMA synchronous = NORMAL"));
    m_archivoLlaves = carpeta + QStringLiteral("/llaves.json");
    if (QFile f(m_archivoLlaves); f.open(QIODevice::ReadOnly)) m_llaves = QJsonDocument::fromJson(f.readAll()).object();
}

Base::~Base() {
    m_db.close();
    m_db = {};
    QSqlDatabase::removeDatabase(QStringLiteral("tmax"));
}

static void texto(QByteArray &r, const QString &s) { // una cadena en JSON
    const QByteArray u = s.toUtf8();
    r += '"';
    for (const char c : u) {
        if (c == '"' || c == '\\') { r += '\\'; r += c; }
        else if (c == '\n') r += "\\n";
        else if (uchar(c) < 0x20) r += "\\u" + QByteArray::number(uchar(c), 16).rightJustified(4, '0');
        else r += c;
    }
    r += '"';
}

static QVariant valor(const QJsonValue &p) {
    if (p.isDouble()) { const double d = p.toDouble(); return d == std::floor(d) && std::abs(d) < 9e15 ? QVariant(qint64(d)) : QVariant(d); }
    if (p.isBool()) return p.toBool() ? 1 : 0;
    return p.isString() ? QVariant(p.toString()) : QVariant();
}

QString Base::meter(const QString &tabla, const QString &cols, const QString &filasJson) {
    if (!m_error.isEmpty()) return m_error;
    const QStringList c = cols.split(QLatin1Char(','));
    QSqlQuery q(m_db);
    if (!q.prepare(QStringLiteral("INSERT OR REPLACE INTO %1 (%2) VALUES (%3)").arg(tabla, cols, QStringList(c.size(), QStringLiteral("?")).join(QLatin1Char(','))))) return q.lastError().text();
    const auto filas = QJsonDocument::fromJson(filasJson.toUtf8()).array();
    for (const auto &f : filas) {
        const QJsonObject o = f.toObject();
        for (int i = 0; i < c.size(); i++) q.bindValue(i, valor(o.value(c[i])));
        if (!q.exec()) return q.lastError().text();
    }
    return {};
}

QString Base::sql(const QString &modo, const QString &orden, const QString &paramsJson) {
    if (!m_error.isEmpty()) return QLatin1Char('!') + m_error;
    QSqlQuery q(m_db);
    if (modo == QLatin1String("exec")) { // aquí no van textos con ";" adentro: son las tablas y los borrados del código
        for (const QString &o : orden.split(QLatin1Char(';'))) {
            if (o.trimmed().isEmpty()) continue;
            if (!q.exec(o)) return QLatin1Char('!') + q.lastError().text();
        }
        return {};
    }
    q.setForwardOnly(true);
    if (!q.prepare(orden)) return QLatin1Char('!') + q.lastError().text();
    if (!paramsJson.isEmpty()) {
        const auto ps = QJsonDocument::fromJson(paramsJson.toUtf8()).array();
        for (const auto &p : ps) q.addBindValue(valor(p));
    }
    if (!q.exec()) return QLatin1Char('!') + q.lastError().text();
    if (modo == QLatin1String("run")) return QStringLiteral("{\"changes\":%1}").arg(q.numRowsAffected());
    const QSqlRecord rec = q.record();
    QVector<QByteArray> campos;
    for (int i = 0; i < rec.count(); i++) { QByteArray k; texto(k, rec.fieldName(i)); campos << k + ':'; }
    QByteArray r = "[";
    while (q.next()) {
        r += r.size() > 1 ? ",{" : "{";
        for (int i = 0; i < campos.size(); i++) {
            if (i) r += ',';
            r += campos[i];
            const QVariant v = q.value(i);
            if (v.isNull()) r += "null";
            else if (v.typeId() == QMetaType::LongLong || v.typeId() == QMetaType::Int) r += QByteArray::number(v.toLongLong());
            else if (v.typeId() == QMetaType::Double) r += QByteArray::number(v.toDouble(), 'g', 17);
            else texto(r, v.toString());
        }
        r += '}';
        if (modo == QLatin1String("uno")) break;
    }
    r += ']';
    return QString::fromUtf8(r);
}

QString Base::llave(const QString &modo, const QString &nombre, const QString &valor) {
    if (modo == QLatin1String("leer")) return m_llaves[nombre].toString();
    if (modo == QLatin1String("borrar")) m_llaves.remove(nombre); else m_llaves[nombre] = valor;
    QSaveFile f(m_archivoLlaves);
    if (f.open(QIODevice::WriteOnly)) {
        f.setPermissions(QFileDevice::ReadOwner | QFileDevice::WriteOwner);
        f.write(QJsonDocument(m_llaves).toJson(QJsonDocument::Compact));
        f.commit();
    }
    return {};
}
