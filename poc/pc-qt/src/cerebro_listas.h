// Lo que muestran las columnas: grupos (o categorías) y canales.
#pragma once
#include <QAbstractListModel>
#include <QVariantMap>
#include <QVector>

struct Canal { QString nombre, direccion, logo; int grupo = 0, numero = 0; };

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
    QVector<Canal> todos;
    QVector<int> filas;
signals:
    void cambio();
private:
    int m_grupo = -1;
};
