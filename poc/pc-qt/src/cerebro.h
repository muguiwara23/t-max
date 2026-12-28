// Los canales de la persona. El trabajo lo hace packages/core (gen/cerebro.js) en su propio hilo; aquí llegan ya leídos.
#pragma once
#include "guia.h"
#include <QAbstractListModel>
#include <QJSValue>
#include <QNetworkAccessManager>
#include <QThread>
#include <QTimer>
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

/** Vive en el hilo del cerebro: el motor de JavaScript y la red que le presta. */
class Trabajador : public QObject {
    Q_OBJECT
public slots:
    void cargar(const QString &json);
    /** Muestra la guía guardada y, si ya es vieja (o `forzar`), baja la nueva. */
    void cargarGuia(bool forzar);
public:
    Q_INVOKABLE void pedir(const QString &url, const QVariantMap &cabeceras, int ms, bool porPedazos, const QJSValue &pedazo, const QJSValue &fin);
    Q_INVOKABLE void canales(const QString &json);
    Q_INVOKABLE void listo(const QString &error, const QString &guia);
signals:
    void tanda(const QVector<QStringList> &filas);
    void termino(const QString &error);
    void guiaLista(const GuiaP &guia, const QString &mensaje);
private:
    void emparejar(Guia &g);
    void bajarGuia();
    QString m_urlGuia;
    QByteArray m_fuente; // huella de la lista: la guía guardada solo sirve para esa
    qint64 m_cuando = 0;
    QByteArray m_lista; // huella de los canales leídos
    bool m_bajando = false;
    class QJSEngine *m_js = nullptr;
    QNetworkAccessManager *m_red = nullptr;
};

class Cerebro : public QObject {
    Q_OBJECT
    Q_PROPERTY(ListaGrupos *grupos READ grupos CONSTANT)
    Q_PROPERTY(ListaCanales *canales READ canales CONSTANT)
    Q_PROPERTY(bool cargando READ cargando NOTIFY cambio)
    Q_PROPERTY(QString mensaje READ mensaje NOTIFY cambio)
    Q_PROPERTY(QVariantMap fuente READ fuente NOTIFY cambio)
    Q_PROPERTY(bool hayGuia READ hayGuia NOTIFY cambioGuia)
    Q_PROPERTY(int versionGuia READ versionGuia NOTIFY cambioGuia) // cambia cuando llega guía nueva
    Q_PROPERTY(QString mensajeGuia READ mensajeGuia NOTIFY cambioGuia)
public:
    explicit Cerebro(QObject *parent = nullptr);
    ~Cerebro() override;
    ListaGrupos *grupos() { return &m_grupos; }
    ListaCanales *canales() { return &m_canales; }
    bool cargando() const { return m_cargando; }
    QString mensaje() const { return m_mensaje; }
    QVariantMap fuente() const { return m_fuente; }
    /** {tipo:'m3u'|'xtream', url, usuario, clave}. Se guarda en esta computadora para la próxima vez. */
    Q_INVOKABLE void cargar(const QVariantMap &fuente, bool guardar = true);
    Q_INVOKABLE void olvidar();
    bool hayGuia() const { return m_guia && m_guia->conGuia > 0; }
    int versionGuia() const { return m_version; }
    QString mensajeGuia() const { return m_mensajeGuia; }
    Q_INVOKABLE void actualizarGuia();
    /** Programas de un canal (por canalId) que tocan [desde, hasta): [{titulo, descripcion, inicio, fin}]. */
    Q_INVOKABLE QVariantList programas(int canalId, double desde, double hasta) const;
    Q_INVOKABLE QVariantMap programaEn(int canalId, double cuando) const;
    Q_INVOKABLE QVariantMap siguiente(int canalId, double cuando) const;
signals:
    void cambio();
    void pedirCarga(const QString &json);
    void pedirGuia(bool forzar);
    void cambioGuia();
    void listaNueva();
private:
    QThread m_hilo;
    ListaGrupos m_grupos;
    ListaCanales m_canales;
    QVector<Canal> m_nuevos;
    QVector<ListaGrupos::Grupo> m_nuevosGrupos;
    QHash<QString, int> m_indice;
    bool m_cargando = false;
    QString m_mensaje;
    QVariantMap m_fuente;
    qint64 m_inicio = 0;
    const QVector<Programa> *deCanal(int canalId) const;
    GuiaP m_guia;
    int m_version = 0;
    QString m_mensajeGuia;
    QTimer m_cadaHora;
};
