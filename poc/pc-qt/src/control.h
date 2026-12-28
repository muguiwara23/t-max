// Control remoto y teclado: convierte cada botón en una acción ("arriba", "ok", "atras"…). Todas las pantallas se manejan
// con esas acciones, así que un control raro se arregla asignando sus botones, sin tocar las pantallas.
#pragma once
#include <QHash>
#include <QObject>
#include <QSet>
#include <QVariantList>

class QKeyEvent;
class QQuickWindow;

class Control : public QObject {
    Q_OBJECT
    Q_PROPERTY(QVariantList acciones READ acciones NOTIFY cambioAsignaciones)
    Q_PROPERTY(QString asignando READ asignando WRITE setAsignando NOTIFY cambioAsignando)
public:
    explicit Control(QObject *parent = nullptr);
    void vigilar(QQuickWindow *w);
    /** [{accion, titulo, boton}] para la pantalla del control. */
    QVariantList acciones() const;
    QString asignando() const { return m_asignando; }
    /** El siguiente botón que se presione queda asignado a esta acción. */
    void setAsignando(const QString &a);
    Q_INVOKABLE void restablecer();
    /** Aprieta un botón de mentira (lo usa la prueba automática). */
    Q_INVOKABLE void apretar(int tecla);
    Q_INVOKABLE void escribir(const QString &texto);
    bool eventFilter(QObject *o, QEvent *e) override;
signals:
    void accion(const QString &nombre, bool repetida);
    /** Cada botón, con lo que manda (para la pantalla del control). */
    void boton(const QString &nombre, const QString &codigo, const QString &hace);
    void cambioAsignaciones();
    void cambioAsignando();
private:
    static QString clave(const QKeyEvent *e);
    static QString nombre(const QString &clave);
    void leer();
    QHash<QString, QString> m_mapa;    // botón → acción
    QHash<QString, QString> m_propias; // acción → botón puesto por la persona
    QString m_asignando;
    QQuickWindow *m_ventana = nullptr;
};
