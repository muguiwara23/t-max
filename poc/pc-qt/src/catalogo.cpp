#include "catalogo.h"
#include <QDataStream>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QSaveFile>
#include <algorithm>
#include <numeric>

/** "Ñandú: El Regreso" → "nandu: el regreso" */
static QString sinAcentos(const QString &t) {
    QString r;
    r.reserve(t.size());
    for (const QChar c : t.normalized(QString::NormalizationForm_D))
        if (c.category() != QChar::Mark_NonSpacing) r += c.toLower();
    return r;
}

void Catalogo::poner(VodP dueno, const DatosCatalogo *d) {
    beginResetModel();
    m_filas.clear();
    m_dueno = std::move(dueno);
    m_d = d;
    m_buscables.clear();
    endResetModel();
    QVector<ListaGrupos::Grupo> g;
    if (d) {
        for (const auto &c : d->categorias) g.append({c, 0});
        for (const auto &t : d->titulos) if (t.categoria >= 0 && t.categoria < g.size()) g[t.categoria].canales++;
    }
    m_categorias.poner(std::move(g));
    m_version++;
    emit cambio();
    emit llego();
}

QVariantMap Catalogo::mapa(int i) const {
    const Titulo &t = m_d->titulos[i];
    return {{QStringLiteral("id"), t.id}, {QStringLiteral("titulo"), t.titulo}, {QStringLiteral("poster"), t.poster}, {QStringLiteral("ext"), t.ext}, {QStringLiteral("anio"), t.anio}, {QStringLiteral("calificacion"), t.calificacion > 0 ? QString::number(t.calificacion, 'f', 1) : QString()}};
}

void Catalogo::abrirCategoria(int c) {
    QVector<int> f;
    if (m_d) for (int i = 0; i < m_d->titulos.size(); i++) if (m_d->titulos[i].categoria == c) f << i;
    filas(std::move(f));
}

void Catalogo::buscar(const QString &texto) {
    const QStringList palabras = sinAcentos(texto).split(QLatin1Char(' '), Qt::SkipEmptyParts);
    QVector<int> f;
    if (m_d && !palabras.isEmpty()) {
        if (m_buscables.isEmpty()) for (const auto &t : m_d->titulos) m_buscables << sinAcentos(t.titulo);
        for (int i = 0; i < m_buscables.size() && f.size() < 500; i++)
            if (std::all_of(palabras.begin(), palabras.end(), [&](const QString &p) { return m_buscables[i].contains(p); })) f << i;
        // Primero los que empiezan con lo que se escribió.
        std::stable_partition(f.begin(), f.end(), [&](int i) { return m_buscables[i].startsWith(palabras.first()); });
    }
    filas(std::move(f));
}

QVariantList Catalogo::mejores(const QString &por, int cuantos) const {
    QVariantList r;
    if (!m_d) return r;
    const bool nuevo = por == QLatin1String("agregado");
    const auto &t = m_d->titulos;
    QVector<int> f;
    for (int i = 0; i < t.size(); i++) if (nuevo ? t[i].agregado > 0 : t[i].calificacion > 0) f << i;
    const auto n = std::min<qsizetype>(cuantos, f.size());
    std::partial_sort(f.begin(), f.begin() + n, f.end(), [&](int a, int b) {
        if (nuevo) return t[a].agregado != t[b].agregado ? t[a].agregado > t[b].agregado : a < b;
        if (t[a].calificacion != t[b].calificacion) return t[a].calificacion > t[b].calificacion;
        return t[a].anio != t[b].anio ? t[a].anio > t[b].anio : a < b;
    });
    for (int i = 0; i < n; i++) r << mapa(f[i]);
    return r;
}

static constexpr quint32 FORMATO = 0x544d5631; // "TMV1"

static void escribir(QDataStream &d, const DatosCatalogo &c) {
    d << c.categorias << qint32(c.titulos.size());
    for (const auto &t : c.titulos) d << t.id.toUtf8() << t.titulo.toUtf8() << t.poster.toUtf8() << t.ext.toUtf8() << t.categoria << t.anio << t.calificacion << t.agregado;
}

static void leer(QDataStream &d, DatosCatalogo *c) {
    qint32 n = 0;
    d >> c->categorias >> n;
    for (qint32 i = 0; i < n && d.status() == QDataStream::Ok; i++) {
        QByteArray id, ti, po, ex;
        Titulo t;
        d >> id >> ti >> po >> ex >> t.categoria >> t.anio >> t.calificacion >> t.agregado;
        t.id = QString::fromUtf8(id);
        t.titulo = QString::fromUtf8(ti);
        t.poster = QString::fromUtf8(po);
        t.ext = QString::fromUtf8(ex);
        c->titulos.append(std::move(t));
    }
}

bool guardarVod(const QString &archivo, const QByteArray &fuente, const DatosVod &v) {
    QDir().mkpath(QFileInfo(archivo).path());
    QSaveFile f(archivo);
    if (!f.open(QIODevice::WriteOnly)) return false;
    QDataStream d(&f);
    d.setVersion(QDataStream::Qt_6_4);
    d.setFloatingPointPrecision(QDataStream::SinglePrecision);
    d << FORMATO << fuente << v.cuando;
    escribir(d, v.peliculas);
    escribir(d, v.series);
    return d.status() == QDataStream::Ok && f.commit();
}

bool abrirVod(const QString &archivo, const QByteArray &fuente, DatosVod *v) {
    QFile f(archivo);
    if (!f.open(QIODevice::ReadOnly)) return false;
    QDataStream d(&f);
    d.setVersion(QDataStream::Qt_6_4);
    d.setFloatingPointPrecision(QDataStream::SinglePrecision);
    quint32 formato = 0;
    QByteArray de;
    d >> formato;
    if (formato != FORMATO) return false;
    d >> de >> v->cuando;
    if (de != fuente) return false;
    leer(d, &v->peliculas);
    leer(d, &v->series);
    return d.status() == QDataStream::Ok;
}
