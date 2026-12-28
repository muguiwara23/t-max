// Control remoto y teclado: convierte cada botón en una acción ("arriba", "ok", "atras"…). Todas las pantallas se manejan
// con esas acciones, así que un control raro se arregla asignando sus botones, sin tocar las pantallas.
#pragma once
#include <QHash>
#include <QObject>
#include <QPointF>
#include <QSet>
#include <QVariantList>

class QKeyEvent;
class QQuickWindow;

class Control : public QObject {
    Q_OBJECT
    Q_PROPERTY(QVariantList acciones READ acciones NOTIFY cambioAsignaciones)
    Q_PROPERTY(bool conMouse READ conMouse NOTIFY cambioMouse) // lo último que se usó fue el mouse, no el control ni el teclado
    Q_PROPERTY(QString asignando READ asignando WRITE setAsignando NOTIFY cambioAsignando)
public:
    explicit Control(QObject *parent = nullptr);
    void vigilar(QQuickWindow *w);
    /** [{accion, titulo, boton}] para la pantalla del control. */
    QVariantList acciones() const;
    bool conMouse() const { return m_conMouse; }
    QString asignando() const { return m_asignando; }
    /** El siguiente botón que se presione queda asignado a esta acción. */
    void setAsignando(const QString &a);
    Q_INVOKABLE void restablecer();
    /** Aprieta un botón de mentira (lo usa la prueba automática). */
    Q_INVOKABLE void apretar(int tecla);
    Q_INVOKABLE void escribir(const QString &texto);
    /** Mouse de mentira (prueba automática): "mover", "clic" o "rueda". */
    Q_INVOKABLE void raton(const QString &que, double x, double y, int giro = 0);
    /** Esconde la flecha del mouse mientras se ve un video. */
    Q_INVOKABLE void esconderFlecha(bool si);
    /** 0 = normal · 1 = que la computadora no se duerma (grabando) · 2 = que tampoco se apague la pantalla (viendo algo). */
    Q_INVOKABLE void despierta(int cuanto);
    /** Ajustes sueltos de esta computadora (volumen…). */
    Q_INVOKABLE QVariant leerAjuste(const QString &nombre, const QVariant &porOmision) const;
    Q_INVOKABLE void guardarAjuste(const QString &nombre, const QVariant &valor);
    bool eventFilter(QObject *o, QEvent *e) override;
signals:
    /** Se movió el mouse (de verdad, no un temblor). */
    void mouse();
    void cambioMouse();
    void accion(const QString &nombre, bool repetida);
    /** Cada botón, con lo que manda (para la pantalla del control). */
    void boton(const QString &nombre, const QString &codigo, const QString &hace);
    void cambioAsignaciones();
    void cambioAsignando();
    void ajusteGuardado(const QString &nombre, const QVariant &valor);
private:
    static QString clave(const QKeyEvent *e);
    static QString nombre(const QString &clave);
    void leer();
    QHash<QString, QString> m_mapa;    // botón → acción
    QHash<QString, QString> m_propias; // acción → botón puesto por la persona
    QString m_asignando;
    QPointF m_punto;
    bool m_sinFlecha = false, m_conMouse = false, m_hayPunto = false;
    void ponerMouse(bool si) { if (si != m_conMouse) { m_conMouse = si; emit cambioMouse(); } }
    QQuickWindow *m_ventana = nullptr;
    int m_despierta = 0;
    unsigned m_permiso = 0; // Linux: el que dio el protector de pantalla
    class QTimer *m_toque = nullptr;
};
