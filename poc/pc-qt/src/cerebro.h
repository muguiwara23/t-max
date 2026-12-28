// Los canales de la persona. El trabajo lo hace packages/core (gen/cerebro.js) en su propio hilo; aquí llegan ya leídos.
#pragma once
#include "catalogo.h"
#include "cerebro_listas.h"
#include "guia.h"
#include <QJSValue>
#include <QNetworkAccessManager>
#include <QThread>
#include <QTimer>
#include <QVector>

/** Vive en el hilo del cerebro: el motor de JavaScript y la red que le presta. */
class Trabajador : public QObject {
    Q_OBJECT
public slots:
    void cargar(const QString &json);
    /** Muestra la guía guardada y, si ya es vieja (o `forzar`), baja la nueva. */
    void cargarGuia(bool forzar);
    /** El catálogo guardado y, si ya es viejo (o `forzar`), el nuevo. Se pide al entrar a Películas o Series. */
    void cargarVod(bool forzar);
    void pedirFicha(const QString &tipo, const QString &id, const QString &ext);
public:
    Q_INVOKABLE void pedir(const QString &url, const QVariantMap &cabeceras, int ms, bool porPedazos, const QJSValue &pedazo, const QJSValue &fin);
    Q_INVOKABLE void canales(const QString &json);
    /** Categorías de "m" (películas) o "s" (series), y luego sus títulos por tandas. */
    Q_INVOKABLE void categorias(const QString &tipo, const QString &json);
    Q_INVOKABLE void titulos(const QString &tipo, const QString &json);
    Q_INVOKABLE void vodListo(const QString &error);
    Q_INVOKABLE void ficha(const QString &json) { emit fichaLista(json); }
    Q_INVOKABLE void listo(const QString &error, const QString &guia);
signals:
    void tanda(const QVector<QStringList> &filas);
    void termino(const QString &error);
    void guiaLista(const GuiaP &guia, const QString &mensaje);
    void vodLista(const VodP &vod, const QString &mensaje);
    void fichaLista(const QString &json);
private:
    void emparejar(Guia &g);
    void bajarGuia();
    QSharedPointer<DatosVod> m_vod; // el que se está armando
    qint64 m_cuandoVod = 0;
    bool m_pidiendoVod = false;
    QByteArray m_fuenteVod;
    bool m_esM3u = false; // sus películas vienen en la misma lista: no se guardan aparte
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
    Q_PROPERTY(Catalogo *peliculas READ peliculas CONSTANT)
    Q_PROPERTY(Catalogo *series READ series CONSTANT)
    Q_PROPERTY(bool cargandoVod READ cargandoVod NOTIFY cambioVod)
    Q_PROPERTY(QString mensajeVod READ mensajeVod NOTIFY cambioVod)
    Q_PROPERTY(QString claveFuente READ claveFuente NOTIFY cambio) // con ella se guarda el avance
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
    Catalogo *peliculas() { return &m_peliculas; }
    Catalogo *series() { return &m_series; }
    bool cargandoVod() const { return m_cargandoVod; }
    QString mensajeVod() const { return m_mensajeVod; }
    /** Tipo, servidor y usuario, sin la contraseña: si la cambian, el avance se conserva. */
    QString claveFuente() const;
    Q_INVOKABLE void cargarVod(bool forzar = false);
    /** "m" o "s"; la respuesta llega en fichaLista. */
    Q_INVOKABLE void pedirFicha(const QString &tipo, const QString &id, const QString &ext) { emit fichaPedida(tipo, id, ext); }
    /** Programas de un canal (por canalId) que tocan [desde, hasta): [{titulo, descripcion, inicio, fin}]. */
    Q_INVOKABLE QVariantList programas(int canalId, double desde, double hasta) const;
    Q_INVOKABLE QVariantMap programaEn(int canalId, double cuando) const;
    Q_INVOKABLE QVariantMap siguiente(int canalId, double cuando) const;
signals:
    void cambio();
    void pedirCarga(const QString &json);
    void pedirGuia(bool forzar);
    void cambioGuia();
    void cambioVod();
    void pedirVod(bool forzar);
    void fichaPedida(const QString &tipo, const QString &id, const QString &ext);
    void fichaLista(const QVariantMap &ficha);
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
    void vaciarVod();
    Catalogo m_peliculas, m_series;
    bool m_cargandoVod = false;
    QString m_mensajeVod;
    GuiaP m_guia;
    int m_version = 0;
    QString m_mensajeGuia;
    QTimer m_cadaHora;
};
