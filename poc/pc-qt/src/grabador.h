// Graba canales sin mostrarlos: un mpv sin ventana ni sonido por grabación, que guarda la señal tal como llega.
// Cuándo empezar, cuándo parar y qué hacer si se corta lo decide la parte de datos (js/grabar.ts).
#pragma once
#include <QHash>
#include <QObject>
#include <QVariantMap>

struct Toma;

class Grabador : public QObject {
    Q_OBJECT
public:
    using QObject::QObject;
    ~Grabador() override;
    Q_INVOKABLE void empezar(const QString &id, const QString &archivo, const QString &url, const QVariantMap &cabeceras, const QVariantList &props);
    Q_INVOKABLE void parar(const QString &id);
signals:
    void abrio(const QString &id);
    /** Ya se cerró el archivo. `cortada`: no fue porque alguien la parara. */
    void cerro(const QString &id, bool cortada, const QString &motivo);
private:
    void eventos(const QString &id);
    void cerrar(const QString &id, bool cortada, const QString &motivo);
    QHash<QString, Toma *> m_tomas;
};
