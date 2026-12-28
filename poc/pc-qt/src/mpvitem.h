// Un video de mpv como una pieza más de la pantalla: se puede mover, agrandar y poner botones encima. Cada pieza lleva
// su propio mpv, así que puede haber varias a la vez y cambiar de tamaño no vuelve a conectar el canal.
#pragma once
#include <QQuickFramebufferObject>
#include <QTimer>
#include <QVariantMap>
#include <memory>

struct MpvNucleo;

class MpvItem : public QQuickFramebufferObject {
    Q_OBJECT
    Q_PROPERTY(QString direccion READ direccion NOTIFY cambioEstado)
    Q_PROPERTY(QString estado READ estado NOTIFY cambioEstado) // quieto · cargando · viendo · pausa · error
    Q_PROPERTY(QString mensaje READ mensaje NOTIFY cambioEstado)
    Q_PROPERTY(bool silencio READ silencio WRITE setSilencio NOTIFY cambioSilencio)
    Q_PROPERTY(int conexiones READ conexiones NOTIFY cambioEstado) // cuántas veces se abrió la dirección actual
public:
    explicit MpvItem(QQuickItem *parent = nullptr);
    ~MpvItem() override;
    Renderer *createRenderer() const override;

    QString direccion() const { return m_url; }
    QString estado() const { return m_estado; }
    QString mensaje() const { return m_mensaje; }
    bool silencio() const { return m_silencio; }
    int conexiones() const { return m_conexiones; }
    void setSilencio(bool s);

    /** Un canal en vivo: si se corta, se vuelve a conectar solo. */
    Q_INVOKABLE void ver(const QString &url);
    /** Una película o un episodio, desde ese segundo. Al llegar al final avisa con termino(). */
    Q_INVOKABLE void verArchivo(const QString &url, double desde);
    Q_INVOKABLE void parar();
    Q_INVOKABLE void pausar();
    Q_INVOKABLE void volumen(int cambio);
    /** Pasa a la siguiente pista ("audio" o "sub") y devuelve cómo se llama. */
    Q_INVOKABLE QString siguientePista(const QString &tipo);
    /** Datos para la pantalla de información: resolución, cuadros, decodificación, HDR… */
    Q_INVOKABLE QVariantMap datos() const;
    /** Segundos reproducidos (−1 si no hay). */
    Q_INVOKABLE double posicion() const;
    Q_INVOKABLE double duracion() const;
    /** Salta a ese segundo. */
    Q_INVOKABLE void irA(double segundo);
    Q_INVOKABLE void velocidad(double v);

signals:
    void cambioEstado();
    void cambioSilencio();
    void termino();

private slots:
    void escaladoSimple();

private:
    void eventos();
    void poner(const QString &estado, const QString &mensaje = {});
    void abrir();
    void empezar(const QString &url);
    void falla(const QString &por);
    bool preparar();
    std::shared_ptr<MpvNucleo> m;
    QString m_url, m_estado = QStringLiteral("quieto"), m_mensaje;
    bool m_silencio = false, m_abierto = false, m_pausa = false, m_espera = false;
    bool m_enVivo = true;
    double m_desde = 0;
    mutable double m_ultima = 0;
    mutable double m_dura = 0;
    double m_corte = -1; // dónde fue el último corte de una película
    int m_conexiones = 0, m_intentos = 0;
    QTimer m_reintento;
};
