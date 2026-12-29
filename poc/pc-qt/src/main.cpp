#include "cerebro.h"
#include "filas.h"
#include "control.h"
#include "grabador.h"
#include "mpvitem.h"
#include "registro.h"
#include <QFile>
#include <QFontDatabase>
#include <QGuiApplication>
#include <QLoggingCategory>
#include <QNetworkAccessManager>
#include <QNetworkDiskCache>
#include <QQmlNetworkAccessManagerFactory>
#include <QStandardPaths>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQmlPropertyMap>
#include <QColor>
#include <QQuickWindow>
#include <QTextStream>
#include <clocale>

/** Lo mínimo para la prueba automática: guardar una foto de la ventana y el resultado. */
class Prueba : public QObject {
    Q_OBJECT
    Q_PROPERTY(QString lista READ lista CONSTANT)
    Q_PROPERTY(int limite READ limite CONSTANT) // milisegundos que espera cada paso
public:
    Q_PROPERTY(QString desde READ desde CONSTANT) // empezar en ese paso (para no repetir todo al arreglar algo)
    QString desde() const { return qEnvironmentVariable("TMAX_DESDE"); }
    int limite() const { return qEnvironmentVariable("TMAX_LIMITE", QStringLiteral("20000")).toInt(); }
    QString lista() const { return qEnvironmentVariable("TMAX_PRUEBA"); }
    Q_INVOKABLE void foto(QQuickWindow *w, const QString &n) { w->grabWindow().save(n + QStringLiteral(".png")); }
    /** ¿Se ve bien la carta de colores de la prueba en ese cuadro? (rojo a la izquierda, celeste a la derecha, sin rayas) */
    Q_INVOKABLE QString imagen(QQuickWindow *w, double x, double y, double an, double al) {
        const QImage f = w->grabWindow().convertToFormat(QImage::Format_RGB32);
        const double e = f.width() / double(w->width());
        int negros = 0, rojos = 0, celestes = 0, total = 0;
        for (int i = 0; i < 40; i++)
            for (int j = 0; j < 97; j++) {
                const QColor izq = f.pixelColor(int((x + an * (0.03 + 0.10 * i / 40)) * e), int((y + al * (0.25 + 0.4 * j / 97)) * e));
                const QColor der = f.pixelColor(int((x + an * (0.87 + 0.10 * i / 40)) * e), int((y + al * (0.25 + 0.4 * j / 97)) * e));
                total++;
                negros += izq.lightness() < 25;
                negros += der.lightness() < 25;
                rojos += izq.red() > 180 && izq.blue() < 90;
                celestes += der.blue() > 180 && der.red() < 90;
            }
        // La carta trae un reloj con fondo oscuro arriba a la izquierda: si aparece abajo, la imagen está de cabeza.
        int arriba = 0, abajo = 0;
        for (int i = 0; i < 20; i++) {
            arriba += f.pixelColor(int((x + an * (0.012 + 0.03 * i / 20)) * e), int((y + al * 0.022) * e)).red();
            abajo += f.pixelColor(int((x + an * (0.012 + 0.03 * i / 20)) * e), int((y + al * 0.978) * e)).red();
        }
        if (arriba >= abajo) return QStringLiteral("de cabeza (%1 arriba, %2 abajo)").arg(arriba / 20).arg(abajo / 20);
        if (negros < total / 20 && rojos > total / 2 && celestes > total / 2) return {};
        return QStringLiteral("negros %1, rojos %2, celestes %3 de %4").arg(negros).arg(rojos).arg(celestes).arg(total);
    }
    Q_INVOKABLE void terminar(const QString &texto, bool bien) {
        QFile f(QStringLiteral("prueba.txt"));
        if (f.open(QIODevice::WriteOnly)) f.write(texto.toUtf8());
        QTextStream(stdout) << texto << Qt::endl;
        QCoreApplication::exit(bien ? 0 : 1);
    }
};

/** Logos y carteles guardados en disco (máximo 150 MB), para no bajarlos cada vez. */
class RedDeImagenes : public QQmlNetworkAccessManagerFactory {
public:
    QNetworkAccessManager *create(QObject *parent) override {
        auto *n = new QNetworkAccessManager(parent);
        auto *c = new QNetworkDiskCache(n);
        c->setCacheDirectory(QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + QStringLiteral("/imagenes"));
        c->setMaximumCacheSize(150LL << 20);
        n->setCache(c);
        n->setTransferTimeout(20000);
        return n;
    }
};

int main(int argc, char **argv) {
    // Qt 6.8 limpia la memoria de JavaScript «por partes» y con la parte de datos se cae (dentro de Qt6Qml, solo a veces).
    // Con 0 limpia de una vez, como en las versiones anteriores. No quitar sin pasar la prueba de esfuerzo (prueba/correr.py).
    qputenv("QV4_GC_TIMELIMIT", "0");
#ifdef Q_OS_LINUX
    // Con EGL, mpv puede usar la tarjeta de video (VA-API) sin copiar cada cuadro.
    if (!qEnvironmentVariableIsSet("QT_XCB_GL_INTEGRATION")) qputenv("QT_XCB_GL_INTEGRATION", "xcb_egl");
#endif
    // mpv dibuja con OpenGL dentro de la escena de Qt.
    QQuickWindow::setGraphicsApi(QSGRendererInterface::OpenGL);
    QLoggingCategory::setFilterRules(QStringLiteral("qt.qml.compiler.warning=false"));
    QGuiApplication app(argc, argv);
    std::setlocale(LC_NUMERIC, "C"); // mpv lo exige
    app.setOrganizationName(QStringLiteral("T-Max"));
    app.setApplicationName(qEnvironmentVariableIsSet("TMAX_PRUEBA") ? QStringLiteral("T-Max Qt (prueba automatica)") : QStringLiteral("T-Max Qt"));
    app.setApplicationVersion(QStringLiteral(VERSION_APP));
    app.setWindowIcon(QIcon(QStringLiteral(":/gen/icono.png")));
    for (const char *f : {"Regular", "SemiBold", "Bold"}) QFontDatabase::addApplicationFont(QStringLiteral(":/gen/Manrope-%1.ttf").arg(QLatin1String(f)));
    app.setFont(QFont(QStringLiteral("Manrope")));

    qRegisterMetaType<QVector<QStringList>>();
    qRegisterMetaType<GuiaP>();
    qmlRegisterType<MpvItem>("TMax", 1, 0, "Video");
    qmlRegisterType<Filas>("TMax", 1, 0, "Filas");

    Registro registro;
    // Windows avisa así que se va a apagar o a cerrar la sesión.
    QObject::connect(&app, &QGuiApplication::commitDataRequest, &registro, [&registro] { registro.limpio(); });
    Cerebro cerebro;
    Control control;
    Grabador grabador;
    // El color de la app: las pantallas lo toman de aquí, así cambia al momento en todas.
    QQmlPropertyMap tema;
    const auto pintar = [&tema](const QString &c) { const QColor a(c); tema.insert(QStringLiteral("acento"), a); tema.insert(QStringLiteral("acentoClaro"), a.lighter(112)); tema.insert(QStringLiteral("acentoOscuro"), QColor::fromHslF(a.hslHueF(), a.hslSaturationF() * 0.45f, 0.19f)); };
    pintar(control.leerAjuste(QStringLiteral("acento"), QStringLiteral("#D7F36A")).toString());
    QObject::connect(&control, &Control::ajusteGuardado, &tema, [&pintar](const QString &n, const QVariant &v) { if (n == QLatin1String("acento")) pintar(v.toString()); });
    Prueba prueba;
    RedDeImagenes red;
    QQmlApplicationEngine motor;
    motor.setNetworkAccessManagerFactory(&red);
    cerebro.usar(&motor);
    motor.rootContext()->setContextProperty(QStringLiteral("registro"), &registro);
    motor.rootContext()->setContextProperty(QStringLiteral("cerebro"), &cerebro);
    motor.rootContext()->setContextProperty(QStringLiteral("control"), &control);
    motor.rootContext()->setContextProperty(QStringLiteral("grabador"), &grabador);
    motor.rootContext()->setContextProperty(QStringLiteral("tema"), &tema);
    motor.rootContext()->setContextProperty(QStringLiteral("prueba"), &prueba);
    motor.load(QUrl(QStringLiteral("qrc:/qml/Principal.qml")));
    if (motor.rootObjects().isEmpty()) return 2;
    control.vigilar(qobject_cast<QQuickWindow *>(motor.rootObjects().constFirst()));
    return app.exec();
}
#include "main.moc"
