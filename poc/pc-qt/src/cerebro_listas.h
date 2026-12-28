// Lo que muestran las columnas: grupos (o categorías) y canales.
#pragma once
#include <QAbstractListModel>
#include <QHash>
#include <QVariantMap>
#include <QVector>
#include <functional>

/** `clave` identifica al canal en Favoritos y Recientes. */
struct Canal { QString nombre, direccion, logo; int grupo = 0, numero = 0; QString clave; };
/** Los dos primeros grupos no vienen de la lista: son de la persona. */
enum { FAVORITOS = 0, RECIENTES = 1, PROPIOS = 2 };

class ListaGrupos : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(int cuantos READ cuantos NOTIFY cambio)
public:
    struct Grupo { QString nombre; int canales = 0; };
    using QAbstractListModel::QAbstractListModel;
    int cuantos() const { return grupos.size(); }
    int rowCount(const QModelIndex & = {}) const override { return grupos.size(); }
    QVariant data(const QModelIndex &i, int rol) const override;
    QHash<int, QByteArray> roleNames() const override { return {{Qt::UserRole, "nombre"}, {Qt::UserRole + 1, "canales"}}; }
    Q_INVOKABLE QVariantMap en(int i) const { return i < 0 || i >= grupos.size() ? QVariantMap() : QVariantMap{{QStringLiteral("nombre"), grupos[i].nombre}, {QStringLiteral("canales"), grupos[i].canales}}; }
    void poner(QVector<Grupo> g) { beginResetModel(); grupos = std::move(g); endResetModel(); emit cambio(); }
    void cuenta(int i, int n) { if (i < grupos.size() && grupos[i].canales != n) { grupos[i].canales = n; emit dataChanged(index(i), index(i)); } }
    QVector<Grupo> grupos;
signals:
    void cambio();
};

class ListaCanales : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(int cuantos READ cuantos NOTIFY cambio)
    Q_PROPERTY(int grupo READ grupo NOTIFY cambio)
public:
    using QAbstractListModel::QAbstractListModel;
    int cuantos() const { return filas.size(); }
    int grupo() const { return m_grupo; }
    int rowCount(const QModelIndex & = {}) const override { return filas.size(); }
    QVariant data(const QModelIndex &i, int rol) const override;
    QHash<int, QByteArray> roleNames() const override { return {{Qt::UserRole, "nombre"}, {Qt::UserRole + 1, "numero"}, {Qt::UserRole + 2, "logo"}, {Qt::UserRole + 3, "canalId"}}; }
    Q_INVOKABLE QVariantMap canal(int fila) const;
    Q_INVOKABLE void abrirGrupo(int g);
    /** En qué fila del grupo abierto está un canal (−1 si no está). */
    Q_INVOKABLE int filaDe(const QString &clave) const { const int i = porClave.value(clave, -1); return i < 0 ? -1 : filas.indexOf(i); }
    void poner(QVector<Canal> c);
    std::function<QStringList(int)> especial; // claves de Favoritos o Recientes, en su orden
    QHash<QString, int> porClave;
    QVector<Canal> todos;
    QVector<int> filas;
signals:
    void cambio();
private:
    int m_grupo = -1;
};
