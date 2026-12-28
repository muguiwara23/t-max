// El cerebro: la parte de datos de T-Max (la misma de iPad y TV, gen/cerebro.js) en su propio hilo. Las pantallas le piden
// cosas por su nombre (js/cerebro.ts, objeto «api») y contesta cuando las tiene. La guía sí se guarda y se lee en C++.
#pragma once
#include "guia.h"
#include <QHash>
#include <QJSValue>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QObject>
#include <QThread>
#include <QTimer>
#include <QVariantList>
#include <memory>

class Base;
class Cajas;
class QQmlEngine;

/** Vive en el hilo del cerebro: el motor de JavaScript y todo lo que le presta (js/piezas/nativo.ts). */
class Trabajador : public QObject {
    Q_OBJECT
    Q_PROPERTY(QString zona READ zona CONSTANT)
    Q_PROPERTY(QString videos READ videos CONSTANT) // carpeta de grabaciones, si no se eligió otra
public:
    Trabajador();
    ~Trabajador() override;
    QString zona() const;
    QString videos() const;
    Q_INVOKABLE void pedir(const QString &url, const QVariantMap &cabeceras, int ms, const QJSValue &fin);
    /** Lo mismo con otro método (POST, HEAD…) y cuerpo. */
    Q_INVOKABLE void mandar(const QString &metodo, const QString &url, const QVariantMap &cabeceras, const QString &cuerpo, int ms, const QJSValue &fin);
    /** Archivos de grabaciones: "mide" (bytes, −1 si no está) · "borra" · "carpeta" (la crea). */
    Q_INVOKABLE double archivo(const QString &modo, const QString &ruta);
    /** Cajas de los plugins (src/cajas.h). `alLlegar(clave, texto)` recibe lo que mandan. */
    Q_INVOKABLE void cajas(const QJSValue &alLlegar);
    Q_INVOKABLE void cajaAbrir(const QString &clave, const QString &codigo) { emit abrirCaja(clave, codigo); }
    Q_INVOKABLE void cajaMandar(const QString &clave, const QString &texto) { emit mandarCaja(clave, texto); }
    Q_INVOKABLE void cajaCerrar(const QString &clave) { emit cerrarCaja(clave); }
    Q_INVOKABLE QString sql(const QString &modo, const QString &orden, const QString &params);
    Q_INVOKABLE QString meter(const QString &tabla, const QString &cols, const QString &filas);
    Q_INVOKABLE QString llave(const QString &modo, const QString &nombre, const QString &valor);
    Q_INVOKABLE int despues(double ms, const QJSValue &f);
    Q_INVOKABLE void cancelar(int id) { delete m_relojes.take(id); }
    Q_INVOKABLE void guia(const QString &fuente, const QString &url, const QVariantMap &cabeceras, double desde, double hasta, double minutos, const QJSValue &fin);
    Q_INVOKABLE QString buscarGuia(const QString &fuente, const QString &texto, int cuantos);
    Q_INVOKABLE void olvidarGuia(const QString &fuente);
    Q_INVOKABLE QString partes(double ms, const QString &zona) const;
    Q_INVOKABLE void contesta(int id, const QString &json, const QString &error) { emit contestado(id, json, error); }
    Q_INVOKABLE void avisa(const QString &que, const QString &json) { emit avisado(que, json); }
public slots:
    void atender(int id, const QString &nombre, const QString &json);
    void abrirGuia(const QString &fuente);
signals:
    void contestado(int id, const QString &json, const QString &error);
    void avisado(const QString &que, const QString &json);
    void guiaLista(const QString &fuente, const GuiaP &guia);
    void abrirCaja(const QString &clave, const QString &codigo);
    void mandarCaja(const QString &clave, const QString &texto);
    void cerrarCaja(const QString &clave);
private:
    void alTerminar(QNetworkReply *r, const QJSValue &fin);
    bool arrancar();
    QNetworkRequest peticion(const QString &url, const QVariantMap &cabeceras, int ms) const;
    class QJSEngine *m_js = nullptr;
    QNetworkAccessManager *m_red = nullptr;
    std::unique_ptr<Base> m_base;
    QHash<int, QTimer *> m_relojes;
    QHash<QString, GuiaP> m_guias;
    int m_reloj = 0;
    QThread m_hiloCajas;
    QJSValue m_alLlegar;
    QString m_falla;
};

class Cerebro : public QObject {
    Q_OBJECT
    Q_PROPERTY(int versionGuia READ versionGuia NOTIFY cambioGuia) // cambia cuando llega guía nueva
public:
    explicit Cerebro(QObject *parent = nullptr);
    ~Cerebro() override;
    void usar(QQmlEngine *e) { m_motor = e; }
    /** Pide algo por su nombre. `args` es un arreglo; `ok(respuesta)` o `mal(mensaje)` se llaman al terminar. */
    Q_INVOKABLE void pedir(const QString &nombre, const QJSValue &args = {}, const QJSValue &ok = {}, const QJSValue &mal = {});
    /** Listas de la primera versión de prueba, que se guardaba de otra forma. Solo se entregan una vez. */
    Q_INVOKABLE QVariantList heredar();
    int versionGuia() const { return m_version; }
    Q_INVOKABLE void abrirGuia(const QString &fuente) { emit guiaPedida(fuente); }
    Q_INVOKABLE bool hayGuia(const QString &fuente) const { return m_guias.contains(fuente); }
    /** Programas de un canal que tocan [desde, hasta): [{titulo, descripcion, inicio, fin}]. `clave`: la del canal (guía corta de portales). */
    Q_INVOKABLE QVariantList programas(const QString &fuente, const QString &epg, const QString &clave, double desde, double hasta) const;
    Q_INVOKABLE QVariantMap programaEn(const QString &fuente, const QString &epg, const QString &clave, double cuando) const;
    Q_INVOKABLE QVariantMap siguiente(const QString &fuente, const QString &epg, const QString &clave, double cuando) const;
    /** Pide al portal la guía corta de ese canal, si no se tiene. De una en una, y primero la última que se pidió. */
    Q_INVOKABLE void pedirCorta(const QString &clave);
    Q_INVOKABLE bool guardarTexto(const QUrl &archivo, const QString &texto) const;
    Q_INVOKABLE QString leerTexto(const QUrl &archivo) const;
signals:
    void cambioGuia();
    void pedido(int id, const QString &nombre, const QString &json);
    void guiaPedida(const QString &fuente);
    /** Algo que nadie preguntó: "progreso" de una lista, "recordatorio"… */
    void aviso(const QString &que, const QVariantMap &datos);
private:
    const QVector<Programa> *de(const QString &fuente, const QString &epg, const QString &clave) const;
    void otraCorta();
    QThread m_hilo;
    QQmlEngine *m_motor = nullptr;
    QHash<int, QPair<QJSValue, QJSValue>> m_esperan;
    int m_id = 0, m_version = 0;
    QHash<QString, GuiaP> m_guias;
    struct Corta { QVector<Programa> programas; qint64 hasta = 0; };
    QHash<QString, Corta> m_cortas;
    QStringList m_porPedir;
    QTimer m_prontoCorta;
    int m_corta = 0; // la que se está pidiendo
    QString m_claveCorta;
};
