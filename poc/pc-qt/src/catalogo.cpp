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
    m_porPaginas = m_dueno && m_dueno->porPaginas;
    m_vivo = {};
    m_lugar.clear();
    m_paginas.clear();
    m_clave.clear();
    if (m_porPaginas) m_vivo.categorias = d->categorias;
    m_d = m_porPaginas ? &m_vivo : d;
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
    if (m_porPaginas && !d->categorias.isEmpty()) { // lo más nuevo, para el Inicio
        m_paginas[QStringLiteral("r")].pidiendo = true;
        emit pide(QStringLiteral("r"), 1);
    }
}

void Catalogo::abrirPaginas(const QString &clave) {
    m_clave = clave;
    auto &p = m_paginas[clave];
    p.error.clear();
    filas(p.filas);
    if (p.n == 0) mas();
}

void Catalogo::mas(bool otraVez) {
    if (!m_porPaginas || m_clave.isEmpty()) return;
    auto &p = m_paginas[m_clave];
    if (p.pidiendo || !p.hayMas || (!p.error.isEmpty() && !otraVez)) return;
    p.pidiendo = true;
    p.error.clear();
    const int n = p.n + 1;
    emit cambio();
    emit pide(m_clave, n);
}

void Catalogo::pagina(const QString &clave, int n, QVector<Titulo> titulos, bool hayMas, const QString &error) {
    if (!m_porPaginas || !m_paginas.contains(clave)) return;
    auto &p = m_paginas[clave];
    p.pidiendo = false;
    p.error = error;
    if (error.isEmpty() && n == p.n + 1) {
        p.n = n;
        QVector<int> nuevas;
        for (auto &t : titulos) {
            const QString k = t.id + QLatin1Char('|') + t.ext;
            auto i = m_lugar.find(k);
            if (i == m_lugar.end()) {
                i = m_lugar.insert(k, m_vivo.titulos.size());
                m_vivo.titulos.append(std::move(t));
            }
            if (!p.filas.contains(*i) && !nuevas.contains(*i)) nuevas << *i;
        }
        p.hayMas = hayMas && !nuevas.isEmpty(); // hay portales que repiten la última página para siempre
        p.filas += nuevas;
        if (clave == m_clave && !nuevas.isEmpty()) { // se agregan al final: lo que se está mirando no se mueve
            beginInsertRows({}, m_filas.size(), m_filas.size() + nuevas.size() - 1);
            m_filas += nuevas;
            endInsertRows();
        }
    }
    if (clave == QLatin1String("r")) { m_versionInicio++; emit llegoInicio(); }
    if (clave == m_clave) emit cambio();
}

QVariantMap Catalogo::mapa(int i) const {
    const Titulo &t = m_d->titulos[i];
    return {{QStringLiteral("id"), t.id}, {QStringLiteral("titulo"), t.titulo}, {QStringLiteral("poster"), t.poster}, {QStringLiteral("ext"), t.ext}, {QStringLiteral("anio"), t.anio}, {QStringLiteral("calificacion"), t.calificacion > 0 ? QString::number(t.calificacion, 'f', 1) : QString()}, {QStringLiteral("serie"), t.categoria == -2}};
}

void Catalogo::abrirCategoria(int c) {
    if (m_porPaginas) return abrirPaginas(QStringLiteral("c:%1").arg(c));
    QVector<int> f;
    if (m_d) for (int i = 0; i < m_d->titulos.size(); i++) if (m_d->titulos[i].categoria == c) f << i;
    filas(std::move(f));
}

void Catalogo::buscar(const QString &texto) {
    if (m_porPaginas) { // busca el portal; con una letra traería medio catálogo
        if (texto.trimmed().size() >= 2) return abrirPaginas(QStringLiteral("b:") + texto.trimmed());
        m_clave.clear();
        return filas({});
    }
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
    if (m_porPaginas) {
        if (por == QLatin1String("agregado")) for (const int i : m_paginas.value(QStringLiteral("r")).filas.mid(0, cuantos)) r << mapa(i);
        return r;
    }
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
