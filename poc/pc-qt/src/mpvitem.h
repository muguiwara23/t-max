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
    Q_PROPERTY(int nivel READ nivel WRITE setNivel NOTIFY cambioSilencio) // volumen, 0 a 100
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
    int nivel() const { return m_nivel; }
    void setNivel(int n);

    /** Un canal en vivo: si se corta, se vuelve a conectar solo. */
    Q_INVOKABLE void ver(const QString &url);
    /** Una película o un episodio, desde ese segundo. Al llegar al final avisa con termino(). */
    Q_INVOKABLE void verArchivo(const QString &url, double desde);
    Q_INVOKABLE void parar();
    Q_INVOKABLE void pausar();
    /** Responde a pideEnlace: la dirección de verdad, con las cabeceras que quiere el servidor. */
    Q_INVOKABLE void enlace(const QString &clave, const QString &url, const QVariantMap &cabeceras, const QVariantList &props, const QString &error);
    /** Un ajuste de mpv para lo que se está viendo (formato de imagen, letra de los subtítulos…). */
    Q_INVOKABLE void ajustar(const QVariantList &props);
    /** Las pistas de "audio" o "sub": [{id, texto, puesta}]; en subtítulos la primera es apagarlos. */
    Q_INVOKABLE QVariantList pistas(const QString &tipo) const;
    Q_INVOKABLE void ponerPista(const QString &tipo, const QString &id);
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
    /** Guarda lo que se está viendo en ese archivo, con la misma conexión ("" = dejar de guardar). */
    Q_INVOKABLE void grabar(const QString &archivo);
    /** Subtítulos que vienen aparte: [{url, lang, label, poner}]. Se agregan cuando el video ya empezó. */
    Q_INVOKABLE void subtitulosAparte(const QVariantList &l) { m_subs = l; }

signals:
    /** La dirección empieza con "tmax:": hay que preguntar cuál es la de verdad. Se pide en cada conexión, porque caducan. */
    void pideEnlace(const QString &clave, int intento);
    void cambioEstado();
    void cambioSilencio();
    void termino();
    /** Se cortó o se cambió de canal mientras se grababa: el archivo ya se cerró. */
    void grabacionCortada();

private slots:
    void escaladoSimple();

private:
    void eventos();
    void poner(const QString &estado, const QString &mensaje = {});
    void abrir();
    void reproducir(const QString &url, const QVariantMap &cabeceras);
    void soltar();
    void empezar(const QString &url);
    void falla(const QString &por);
    bool preparar();
    std::shared_ptr<MpvNucleo> m;
    QString m_url, m_estado = QStringLiteral("quieto"), m_mensaje;
    bool m_silencio = false, m_abierto = false, m_pausa = false, m_espera = false;
    bool m_enVivo = true, m_esperaEnlace = false, m_abrioAlguna = false;
    int m_nivel = 100;
    bool m_grabando = false;
    QVariantList m_subs;
    void soltarGrabacion();
    QByteArray m_agente; // cómo se presenta mpv si nadie pide otra cosa
    double m_desde = 0;
    mutable double m_ultima = 0;
    mutable double m_dura = 0;
    double m_corte = -1; // dónde fue el último corte de una película
    int m_conexiones = 0, m_intentos = 0;
    QTimer m_reintento, m_atorado;
};
