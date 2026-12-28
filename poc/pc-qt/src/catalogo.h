// Películas y series de la lista. Los datos los arma el cerebro (packages/core) y aquí se guardan, filtran y buscan.
#pragma once
#include "cerebro_listas.h"
#include <QAbstractListModel>
#include <QHash>
#include <QSharedPointer>
#include <QVariantMap>

struct Titulo {
    QString id, titulo, poster, ext;
    qint32 categoria = -1, anio = 0;
    float calificacion = 0;
    qint64 agregado = 0;
};
struct DatosCatalogo { QStringList categorias; QVector<Titulo> titulos; };
/** `porPaginas`: el servidor da el catálogo de a poquito (portales Stalker); aquí solo vienen las categorías. */
struct DatosVod { DatosCatalogo peliculas, series; qint64 cuando = 0; bool porPaginas = false; };
using VodP = QSharedPointer<const DatosVod>;
Q_DECLARE_METATYPE(VodP)

bool guardarVod(const QString &archivo, const QByteArray &fuente, const DatosVod &v);
bool abrirVod(const QString &archivo, const QByteArray &fuente, DatosVod *v);

/** Un catálogo (películas o series). El modelo son los títulos que se están mirando: una categoría o una búsqueda. */
class Catalogo : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(ListaGrupos *categorias READ categorias CONSTANT)
    Q_PROPERTY(int cuantos READ cuantos NOTIFY cambio)
    Q_PROPERTY(int total READ total NOTIFY llego)
    Q_PROPERTY(int version READ version NOTIFY llego) // cambia cuando llega catálogo nuevo
    Q_PROPERTY(bool porPaginas READ porPaginas NOTIFY llego)
    Q_PROPERTY(bool pidiendo READ pidiendo NOTIFY cambio)      // por páginas: está llegando más de lo que se mira
    Q_PROPERTY(QString error READ error NOTIFY cambio)
    Q_PROPERTY(int versionInicio READ versionInicio NOTIFY llegoInicio)
public:
    explicit Catalogo(QObject *parent = nullptr) : QAbstractListModel(parent) {}
    ListaGrupos *categorias() { return &m_categorias; }
    int cuantos() const { return m_filas.size(); }
    int total() const { return m_d ? (m_porPaginas ? qMax(m_d->categorias.size(), m_d->titulos.size()) : m_d->titulos.size()) : 0; }
    int version() const { return m_version; }
    int rowCount(const QModelIndex & = {}) const override { return m_filas.size(); }
    QVariant data(const QModelIndex &i, int rol) const override { return i.row() < 0 || i.row() >= m_filas.size() ? QVariant() : QVariant(mapa(m_filas[i.row()])); }
    QHash<int, QByteArray> roleNames() const override { return {{Qt::UserRole, "titulo"}}; }
    /** `dueno` mantiene vivos los datos (`d` vive dentro). */
    void poner(VodP dueno, const DatosCatalogo *d);
    bool porPaginas() const { return m_porPaginas; }
    bool pidiendo() const { return m_paginas.value(m_clave).pidiendo; }
    QString error() const { return m_paginas.value(m_clave).error; }
    int versionInicio() const { return m_versionInicio; }
    /** Por páginas: pide la que sigue de lo que se está mirando. `otraVez` = aunque la anterior haya fallado. */
    Q_INVOKABLE void mas(bool otraVez = false);
    void pagina(const QString &clave, int n, QVector<Titulo> titulos, bool mas, const QString &error);
    Q_INVOKABLE QVariantMap en(int fila) const { return fila < 0 || fila >= m_filas.size() ? QVariantMap() : mapa(m_filas[fila]); }
    Q_INVOKABLE void abrirCategoria(int c);
    Q_INVOKABLE void buscar(const QString &texto);
    /** Filas del inicio: "agregado" (lo más nuevo) o "calificacion" (lo mejor calificado). */
    Q_INVOKABLE QVariantList mejores(const QString &por, int cuantos) const;
signals:
    void cambio();
    void llego();
    void llegoInicio();
    void pide(const QString &clave, int n);
private:
    QVariantMap mapa(int i) const;
    void filas(QVector<int> f) { beginResetModel(); m_filas = std::move(f); endResetModel(); emit cambio(); }
    VodP m_dueno;
    const DatosCatalogo *m_d = nullptr;
    ListaGrupos m_categorias;
    QVector<int> m_filas;
    struct Pagina { QVector<int> filas; int n = 0; bool hayMas = true, pidiendo = false; QString error; };
    void abrirPaginas(const QString &clave);
    bool m_porPaginas = false;
    DatosCatalogo m_vivo;             // por páginas: lo que va llegando
    QHash<QString, int> m_lugar;      // título → dónde quedó en m_vivo
    QHash<QString, Pagina> m_paginas; // "r", "c:<n>", "b:<texto>"
    QString m_clave;
    int m_versionInicio = 0;
    QStringList m_buscables; // títulos sin acentos ni mayúsculas; se arma en la primera búsqueda
    int m_version = 0;
};
