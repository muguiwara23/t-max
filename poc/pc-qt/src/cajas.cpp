#include "cajas.h"
#include <QElapsedTimer>
#include <QFile>
#include <QTimer>
#include <quickjs.h>

struct Caja {
    Cajas *dueno = nullptr;
    QString clave;
    JSRuntime *rt = nullptr;
    JSContext *cx = nullptr;
    QHash<int, QTimer *> relojes;
    int reloj = 0;
    QElapsedTimer turno;
    ~Caja() {
        qDeleteAll(relojes);
        if (cx) JS_FreeContext(cx);
        if (rt) JS_FreeRuntime(rt);
    }
    /** Lo que quedó pendiente (promesas), con el mismo límite de tiempo. */
    void pendientes() {
        JSContext *c = nullptr;
        while (!turno.hasExpired(15000) && JS_ExecutePendingJob(rt, &c) != 0) {}
    }
    void soltar(JSValue v) {
        if (JS_IsException(v)) JS_FreeValue(cx, JS_GetException(cx));
        JS_FreeValue(cx, v);
    }
};

static Caja *de(JSContext *cx) { return static_cast<Caja *>(JS_GetContextOpaque(cx)); }

static QString texto(JSContext *cx, JSValueConst v) {
    size_t n = 0;
    const char *s = JS_ToCStringLen(cx, &n, v);
    const QString r = QString::fromUtf8(s ? s : "", qsizetype(n));
    if (s) JS_FreeCString(cx, s);
    return r;
}

static JSValue enviar(JSContext *cx, JSValueConst, int n, JSValueConst *a) {
    if (n > 0) emit de(cx)->dueno->mensaje(de(cx)->clave, texto(cx, a[0]));
    return JS_UNDEFINED;
}

/** __reloj(ms) → número; al cumplirse llama a __suena(número). */
static JSValue reloj(JSContext *cx, JSValueConst, int n, JSValueConst *a) {
    Caja *c = de(cx);
    double ms = 0;
    if (n > 0) JS_ToFloat64(cx, &ms, a[0]);
    if (c->relojes.size() > 200) return JS_ThrowRangeError(cx, "demasiados relojes");
    const int id = ++c->reloj;
    auto *t = new QTimer;
    t->setSingleShot(true);
    c->relojes.insert(id, t);
    QObject::connect(t, &QTimer::timeout, t, [c, id] {
        if (auto *x = c->relojes.take(id)) x->deleteLater();
        c->turno.start();
        const JSValue g = JS_GetGlobalObject(c->cx), f = JS_GetPropertyStr(c->cx, g, "__suena");
        JSValue num = JS_NewInt32(c->cx, id);
        c->soltar(JS_Call(c->cx, f, g, 1, &num));
        JS_FreeValue(c->cx, f);
        JS_FreeValue(c->cx, g);
        c->pendientes();
    });
    t->start(int(qBound(0.0, ms == ms ? ms : 0.0, 3600000.0)));
    return JS_NewInt32(cx, id);
}

static JSValue pararReloj(JSContext *cx, JSValueConst, int n, JSValueConst *a) {
    int id = 0;
    if (n > 0) JS_ToInt32(cx, &id, a[0]);
    delete de(cx)->relojes.take(id);
    return JS_UNDEFINED;
}

Cajas::Cajas() = default;
Cajas::~Cajas() { qDeleteAll(m_cajas); }

void Cajas::abrir(const QString &clave, const QString &codigo) {
    cerrar(clave);
    auto *c = new Caja;
    c->dueno = this;
    c->clave = clave;
    c->rt = JS_NewRuntime();
    JS_SetMemoryLimit(c->rt, 192u << 20);
    JS_SetMaxStackSize(c->rt, 1u << 20);
    // Un plugin que se queda dando vueltas se corta a los 15 segundos.
    JS_SetInterruptHandler(c->rt, [](JSContext *, void *d) { return int(static_cast<Caja *>(d)->turno.hasExpired(15000)); }, c);
    c->cx = JS_NewContext(c->rt);
    JS_SetContextOpaque(c->cx, c);
    m_cajas.insert(clave, c);
    c->turno.start();
    const JSValue g = JS_GetGlobalObject(c->cx);
    JS_SetPropertyStr(c->cx, g, "__enviar", JS_NewCFunction(c->cx, enviar, "__enviar", 1));
    JS_SetPropertyStr(c->cx, g, "__reloj", JS_NewCFunction(c->cx, reloj, "__reloj", 1));
    JS_SetPropertyStr(c->cx, g, "__pararReloj", JS_NewCFunction(c->cx, pararReloj, "__pararReloj", 1));
    JS_FreeValue(c->cx, g);
    QFile f(QStringLiteral(":/js/caja.js"));
    const QByteArray antes = f.open(QIODevice::ReadOnly) ? f.readAll() : QByteArray(), cod = codigo.toUtf8();
    c->soltar(JS_Eval(c->cx, antes.constData(), size_t(antes.size()), "caja.js", JS_EVAL_TYPE_GLOBAL));
    c->soltar(JS_Eval(c->cx, cod.constData(), size_t(cod.size()), "plugin.js", JS_EVAL_TYPE_GLOBAL));
    c->pendientes();
}

void Cajas::mandar(const QString &clave, const QString &t) {
    Caja *c = m_cajas.value(clave);
    if (!c) return;
    c->turno.start();
    const QByteArray u = t.toUtf8();
    const JSValue g = JS_GetGlobalObject(c->cx), f = JS_GetPropertyStr(c->cx, g, "__llega");
    JSValue v = JS_NewStringLen(c->cx, u.constData(), size_t(u.size()));
    c->soltar(JS_Call(c->cx, f, g, 1, &v));
    JS_FreeValue(c->cx, v);
    JS_FreeValue(c->cx, f);
    JS_FreeValue(c->cx, g);
    c->pendientes();
}

void Cajas::cerrar(const QString &clave) { delete m_cajas.take(clave); }
