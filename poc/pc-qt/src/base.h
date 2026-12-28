// La base de datos (SQLite) y las contraseñas, para la parte de datos compartida. Vive en el hilo del cerebro.
#pragma once
#include <QJsonObject>
#include <QSqlDatabase>
#include <QString>

class Base {
public:
    explicit Base(const QString &carpeta);
    ~Base();
    /** modo: exec (varias órdenes) · run · all · uno. Resultado en JSON; con "!" al principio es un error. */
    QString sql(const QString &modo, const QString &orden, const QString &paramsJson);
    QString meter(const QString &tabla, const QString &cols, const QString &filasJson);
    QString llave(const QString &modo, const QString &nombre, const QString &valor);
private:
    QSqlDatabase m_db;
    QString m_error, m_archivoLlaves;
    QJsonObject m_llaves;
};
