// Lo que la persona ha visto: por dónde se quedó, qué ya terminó y "Mi lista". Es suyo: se guarda aparte de la copia del
// catálogo (que se puede borrar), en un archivo que se reemplaza entero para no quedar a medias si se va la luz.
#pragma once
#include <QHash>
#include <QJsonObject>
#include <QObject>
#include <QTimer>
#include <QVariantMap>

class Avance : public QObject {
    Q_OBJECT
    Q_PROPERTY(int version READ version NOTIFY cambio) // cambia con cualquier cosa guardada
public:
    explicit Avance(QObject *parent = nullptr);
    ~Avance() override { escribir(); }
    int version() const { return m_version; }
    /** {pos, dur, visto, fecha, …} o vacío. */
    Q_INVOKABLE QVariantMap de(const QString &clave) const { return m_vistos.value(clave).toObject().toVariantMap(); }
    /** `datos`: tipo (m|e), pos, dur, visto, id, ext, titulo, sub, poster y, en episodios, serie (id). */
    Q_INVOKABLE void guardar(const QString &clave, const QVariantMap &datos);
    Q_INVOKABLE void olvidar(const QString &clave);
    /** "Continuar viendo": películas a medias, o el último episodio tocado de cada serie. La más reciente primero. */
    Q_INVOKABLE QVariantList continuar(const QString &fuente, const QString &tipo, int cuantos) const;
    Q_INVOKABLE bool enMiLista(const QString &clave) const { return m_miLista.contains(clave); }
    Q_INVOKABLE void miLista(const QString &clave, const QVariantMap &titulo, bool si);
    Q_INVOKABLE QVariantList laLista(const QString &fuente, const QString &tipo) const;
    // Canales: favoritos y vistos hace poco, por lista. Se guardan sus claves, no sus direcciones.
    Q_PROPERTY(int versionCanales READ versionCanales NOTIFY cambioCanales)
    int versionCanales() const { return m_versionCanales; }
    Q_INVOKABLE bool esFavorito(const QString &fuente, const QString &canal) const { return m_favoritos.value(fuente).contains(canal); }
    Q_INVOKABLE void favorito(const QString &fuente, const QString &canal, bool si);
    Q_INVOKABLE void reciente(const QString &fuente, const QString &canal);
    QStringList favoritos(const QString &fuente) const { return m_favoritos.value(fuente); }
    QStringList recientes(const QString &fuente) const { return m_recientes.value(fuente); }
signals:
    void cambio();
    void cambioCanales();
private:
    void toco();
    void escribir();
    QJsonObject m_vistos, m_miLista;
    QHash<QString, QStringList> m_favoritos, m_recientes;
    int m_versionCanales = 0;
    void tocoCanales();
    QString m_archivo;
    QTimer m_pronto;
    bool m_sucio = false;
    int m_version = 0;
};
