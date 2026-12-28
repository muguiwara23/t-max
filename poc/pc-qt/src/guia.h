// La guía de programas. Leer el XMLTV va en C++ (en el motor de JavaScript de Qt una guía grande tarda minutos), con las
// mismas reglas que packages/core/src/xmltv.ts: prueba-guia lo compara contra contracts/fixtures/xmltv.
#pragma once
#include <QByteArray>
#include <QHash>
#include <QSharedPointer>
#include <QString>
#include <QStringList>
#include <QVector>
#include <memory>

struct Programa { qint64 inicio = 0, fin = -1; QString titulo, descripcion; };
struct CanalGuia { QString id; QStringList nombres; QVector<Programa> programas; };

/** Lo que ve la pantalla. No cambia después de armarse, así que se puede pasar entre hilos sin copiarla. */
struct Guia {
    QVector<CanalGuia> canales;
    QVector<int> deCanal; // canal de la lista → canal de la guía (−1 = sin guía)
    qint64 cuando = 0;    // cuándo se bajó
    int conGuia = 0;
    QByteArray lista;     // huella de los canales con que se emparejó: si no cambiaron, no hay que repetirlo
};
using GuiaP = QSharedPointer<const Guia>;
Q_DECLARE_METATYPE(GuiaP)

class LectorXmltv {
public:
    /** Solo se guardan los programas que tocan [desde, hasta) (milisegundos UTC). */
    explicit LectorXmltv(qint64 desde = INT64_MIN, qint64 hasta = INT64_MAX) : m_desde(desde), m_hasta(hasta) {}
    void dar(const QByteArray &pedazo);
    QVector<CanalGuia> terminar();
    /** "YYYYMMDDhhmmss ±hhmm" → ms UTC. Sin zona = UTC. −1 si no se entiende. */
    static qint64 hora(const QByteArray &v);

private:
    void etiqueta(const QByteArray &t);
    void abre(const QByteArray &nombre, const QHash<QByteArray, QByteArray> &a);
    void cierra(const QByteArray &nombre);
    static QByteArray entidades(const QByteArray &s);
    qint64 m_desde, m_hasta;
    QByteArray m_buf, m_texto, m_campo;
    QVector<CanalGuia> m_canales;
    QHash<QByteArray, int> m_indice;
    QHash<QByteArray, QVector<Programa>> m_sueltos; // programas de canales que todavía no se declaran
    bool m_enCanal = false, m_enPrograma = false, m_tirar = false;
    QByteArray m_idCanal, m_deQuien;
    QStringList m_nombres;
    Programa m_p;
};

/** Descomprime .gz por pedazos; lo que no viene comprimido pasa tal cual. */
class Descompresor {
public:
    Descompresor();
    ~Descompresor();
    QByteArray dar(const QByteArray &d);
    bool mal() const { return m_mal; }
private:
    struct Z;
    std::unique_ptr<Z> z;
    int m_modo = 0; // 0 aún no se sabe · 1 tal cual · 2 gzip
    bool m_mal = false;
    QByteArray m_cabeza;
};

/** Copia en disco, para que la guía salga al instante al abrir la app. */
bool guardarGuia(const QString &archivo, const QByteArray &fuente, const Guia &g);
bool abrirGuia(const QString &archivo, const QByteArray &fuente, Guia *g);
