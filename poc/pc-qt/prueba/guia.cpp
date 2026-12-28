// La lectura de la guía contra los casos comunes a todas las apps (contracts/fixtures/xmltv).
// Uso: prueba-guia <carpeta contracts/fixtures/xmltv> [guía grande para medir]
#include "../src/guia.h"
#include <QDateTime>
#include <QElapsedTimer>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTextStream>

static int fallas = 0;
static void revisa(bool bien, const QString &que) { if (!bien) fallas++; QTextStream(stdout) << (bien ? "✓ " : "✗ ") << que << Qt::endl; }

static QString plano(const QVector<CanalGuia> &g) {
    QString r;
    for (const auto &c : g) {
        r += c.id + QLatin1Char('|') + c.nombres.join(QLatin1Char(',')) + QLatin1Char('\n');
        for (const auto &p : c.programas) r += QStringLiteral("%1 %2 %3 %4\n").arg(p.inicio).arg(p.fin).arg(p.titulo, p.descripcion);
    }
    return r;
}

int main(int argc, char **argv) {
    const QString dir = QString::fromLocal8Bit(argc > 1 ? argv[1] : ".");
    QFile x(dir + QStringLiteral("/basic.xml")), j(dir + QStringLiteral("/basic.expected.json"));
    if (!x.open(QIODevice::ReadOnly) || !j.open(QIODevice::ReadOnly)) return 2;
    const QByteArray xml = x.readAll();
    const QJsonObject bien = QJsonDocument::fromJson(j.readAll()).object();
    QVector<CanalGuia> e;
    for (const auto &v : bien[QStringLiteral("channels")].toArray()) {
        CanalGuia c{v[QStringLiteral("id")].toString(), {}, {}};
        for (const auto &n : v[QStringLiteral("displayNames")].toArray()) c.nombres << n.toString();
        for (const auto &p : bien[QStringLiteral("programmes")].toArray())
            if (p[QStringLiteral("epgChannelId")].toString() == c.id)
                c.programas.append({QDateTime::fromString(p[QStringLiteral("startUtc")].toString(), Qt::ISODate).toMSecsSinceEpoch(), QDateTime::fromString(p[QStringLiteral("endUtc")].toString(), Qt::ISODate).toMSecsSinceEpoch(), p[QStringLiteral("title")].toString(), p[QStringLiteral("description")].toString()});
        e.append(c);
    }
    for (int paso : {1, 7, 4096}) {
        LectorXmltv l;
        for (int i = 0; i < xml.size(); i += paso) l.dar(xml.mid(i, paso));
        revisa(plano(l.terminar()) == plano(e), QStringLiteral("caso común, de %1 en %1 bytes").arg(paso));
    }
    const auto ms = [](const char *s) { return QDateTime::fromString(QString::fromLatin1(s), Qt::ISODate).toMSecsSinceEpoch(); };
    LectorXmltv v(ms("2026-11-23T02:00:00Z"), ms("2026-11-23T04:00:00Z"));
    v.dar(xml);
    QStringList t;
    for (const auto &c : v.terminar()) for (const auto &p : c.programas) t << p.titulo;
    revisa(t == QStringList({QStringLiteral("Café & Ciencia"), QStringLiteral("Sin zona horaria"), QStringLiteral("Sin hora de fin"), QStringLiteral("Programa solapado")}), QStringLiteral("solo lo que toca la ventana de tiempo"));

    LectorXmltv s;
    s.dar("<tv><programme start='20261123010000' stop='20261123020000' channel='a'><title><![CDATA[Uno & <dos>]]></title><desc>A & B &#241; &nada; C</desc></programme><!-- > --><channel id=\"a\"><display-name>A</display-name></channel></tv>");
    const auto r = s.terminar();
    revisa(r.size() == 1 && r[0].programas.size() == 1 && r[0].programas[0].titulo == QStringLiteral("Uno & <dos>") && r[0].programas[0].descripcion == QStringLiteral("A & B ñ &nada; C"), QStringLiteral("CDATA, & sueltos y programas antes que su canal"));

    if (argc > 2) {
        QFile f(QString::fromLocal8Bit(argv[2]));
        f.open(QIODevice::ReadOnly);
        QElapsedTimer c;
        c.start();
        Descompresor z;
        LectorXmltv l;
        while (!f.atEnd()) l.dar(z.dar(f.read(65536)));
        int n = 0;
        for (const auto &k : l.terminar()) n += k.programas.size();
        QTextStream(stdout) << n << " programas en " << c.elapsed() << " ms" << Qt::endl;
    }
    return fallas ? 1 : 0;
}
