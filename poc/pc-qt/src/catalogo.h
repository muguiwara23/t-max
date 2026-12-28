// Películas y series de la lista. Los datos los arma el cerebro (packages/core) y aquí se guardan, filtran y buscan.
#pragma once
#include "cerebro_listas.h"
#include <QAbstractListModel>
#include <QSharedPointer>
#include <QVariantMap>

struct Titulo {
    QString id, titulo, poster, ext;
    qint32 categoria = -1, anio = 0;
    float calificacion = 0;
    qint64 agregado = 0;
};
struct DatosCatalogo { QStringList categorias; QVector<Titulo> titulos; };
struct DatosVod { DatosCatalogo peliculas, series; qint64 cuando = 0; };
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
public:
    explicit Catalogo(QObject *parent = nullptr) : QAbstractListModel(parent) {}
    ListaGrupos *categorias() { return &m_categorias; }
    int cuantos() const { return m_filas.size(); }
    int total() const { return m_d ? m_d->titulos.size() : 0; }
    int version() const { return m_version; }
    int rowCount(const QModelIndex & = {}) const override { return m_filas.size(); }
    QVariant data(const QModelIndex &i, int rol) const override { return i.row() < 0 || i.row() >= m_filas.size() ? QVariant() : QVariant(mapa(m_filas[i.row()])); }
    QHash<int, QByteArray> roleNames() const override { return {{Qt::UserRole, "titulo"}}; }
    /** `dueno` mantiene vivos los datos (`d` vive dentro). */
    void poner(VodP dueno, const DatosCatalogo *d);
    Q_INVOKABLE QVariantMap en(int fila) const { return fila < 0 || fila >= m_filas.size() ? QVariantMap() : mapa(m_filas[fila]); }
    Q_INVOKABLE void abrirCategoria(int c);
    Q_INVOKABLE void buscar(const QString &texto);
    /** Filas del inicio: "agregado" (lo más nuevo) o "calificacion" (lo mejor calificado). */
    Q_INVOKABLE QVariantList mejores(const QString &por, int cuantos) const;
signals:
    void cambio();
    void llego();
private:
    QVariantMap mapa(int i) const;
    void filas(QVector<int> f) { beginResetModel(); m_filas = std::move(f); endResetModel(); emit cambio(); }
    VodP m_dueno;
    const DatosCatalogo *m_d = nullptr;
    ListaGrupos m_categorias;
    QVector<int> m_filas;
    QStringList m_buscables; // títulos sin acentos ni mayúsculas; se arma en la primera búsqueda
    int m_version = 0;
};
