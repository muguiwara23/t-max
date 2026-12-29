// Una lista para las pantallas: filas con lo que mande el cerebro. Agregar al final o cambiar una no mueve lo que se mira.
#pragma once
#include <QAbstractListModel>
#include <QVariantList>

class Filas : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(int cuantos READ cuantos NOTIFY cambio)
public:
    using QAbstractListModel::QAbstractListModel;
    int cuantos() const { return m.size(); }
    int rowCount(const QModelIndex & = {}) const override { return m.size(); }
    QVariant data(const QModelIndex &i, int) const override { return i.row() < 0 || i.row() >= m.size() ? QVariant() : m[i.row()]; }
    QHash<int, QByteArray> roleNames() const override { return {{Qt::UserRole, "dato"}}; }
    Q_INVOKABLE QVariant en(int i) const { return i < 0 || i >= m.size() ? QVariant(QVariantMap()) : m[i]; }
    Q_INVOKABLE void poner(const QVariantList &l) { beginResetModel(); m = l; endResetModel(); emit cambio(); }
    Q_INVOKABLE void agregar(const QVariantList &l) {
        if (l.isEmpty()) return;
        beginInsertRows({}, m.size(), m.size() + l.size() - 1); m += l; endInsertRows(); emit cambio();
    }
    /** Cambia solo esos campos de una fila. */
    Q_INVOKABLE void cambiar(int i, const QVariantMap &que) {
        if (i < 0 || i >= m.size()) return;
        QVariantMap d = m[i].toMap();
        for (auto k = que.begin(); k != que.end(); ++k) d[k.key()] = k.value();
        m[i] = d; emit dataChanged(index(i), index(i));
    }
    Q_INVOKABLE void quitar(int i) { if (i < 0 || i >= m.size()) return; beginRemoveRows({}, i, i); m.removeAt(i); endRemoveRows(); emit cambio(); }
    Q_INVOKABLE void mover(int de, int a) {
        if (de == a || de < 0 || a < 0 || de >= m.size() || a >= m.size()) return;
        beginMoveRows({}, de, de, {}, a > de ? a + 1 : a); m.move(de, a); endMoveRows(); emit cambio();
    }
    /** En qué fila está el que tiene ese valor (−1 si no está). */
    Q_INVOKABLE int donde(const QString &campo, const QString &valor) const {
        for (int i = 0; i < m.size(); i++) if (m[i].toMap().value(campo).toString() == valor) return i;
        return -1;
    }
    /** Un campo de todas, en orden. */
    Q_INVOKABLE QVariantList campo(const QString &c) const { QVariantList r; for (const auto &v : m) r << v.toMap().value(c); return r; }
signals:
    void cambio();
private:
    QVariantList m;
};
