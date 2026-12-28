// Las cajas de los plugins: cada uno corre en su propio motor de JavaScript (QuickJS-ng, MIT), sin red, sin archivos y sin
// ver nada de T-Max. Lo único que puede hacer es mandar y recibir textos; quién le contesta y a qué sitios lo deja
// conectarse lo decide la parte compartida (clients/ios/src/plugins/runtime.ts).
#pragma once
#include <QHash>
#include <QObject>
#include <QString>

struct Caja;

/** Vive en su propio hilo: un plugin lento no congela ni las pantallas ni los datos. */
class Cajas : public QObject {
    Q_OBJECT
public:
    Cajas();
    ~Cajas() override;
public slots:
    void abrir(const QString &clave, const QString &codigo);
    void mandar(const QString &clave, const QString &texto);
    void cerrar(const QString &clave);
signals:
    void mensaje(const QString &clave, const QString &texto);
private:
    QHash<QString, Caja *> m_cajas;
};
