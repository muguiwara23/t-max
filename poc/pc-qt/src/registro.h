// Registro de cierres: si la app se cierra sola, la próxima vez lo dice y deja un archivo con los últimos pasos.
// Se queda en esta computadora; no lleva direcciones, usuarios ni contraseñas.
#pragma once
#include <QFile>
#include <QLockFile>
#include <QObject>
#include <QString>
#include <memory>

class Registro : public QObject {
    Q_OBJECT
    Q_PROPERTY(QString cierre READ cierre CONSTANT) // archivo del cierre anterior; vacío si cerró bien
public:
    explicit Registro(QObject *parent = nullptr);
    ~Registro() override;
    QString cierre() const { return m_cierre; }
    Q_INVOKABLE void paso(const QString &texto);
    Q_INVOKABLE void abrirCarpeta() const;
    void limpio(); // se cerró bien
private:
    QString m_dir, m_cierre;
    std::unique_ptr<QLockFile> m_candado;
    QFile m_f;
};
