#include "guia.h"
#include <QDataStream>
#include <QDate>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QSaveFile>
#include <algorithm>
#if __has_include(<QtZlib/zlib.h>)
#include <QtZlib/zlib.h>
#else
#include <zlib.h>
#endif

static constexpr qint64 MARGEN = 6 * 3600 * 1000LL;

qint64 LectorXmltv::hora(const QByteArray &v0) {
    const QByteArray v = v0.trimmed();
    int n = 0;
    while (n < v.size() && n < 14 && v[n] >= '0' && v[n] <= '9') n++;
    if (n < 12) return -1;
    auto num = [&v](int i, int c) { int r = 0; for (int k = i; k < i + c; k++) r = r * 10 + (v[k] - '0'); return r; };
    const QDate d(num(0, 4), num(4, 2), num(6, 2));
    if (!d.isValid()) return -1;
    qint64 ms = (d.toJulianDay() - 2440588) * 86400000LL + num(8, 2) * 3600000LL + num(10, 2) * 60000LL + (n == 14 ? num(12, 2) * 1000LL : 0);
    int i = n == 14 ? 14 : 12;
    while (i < v.size() && v[i] == ' ') i++;
    if (i + 5 <= v.size() && (v[i] == '+' || v[i] == '-')) ms -= (v[i] == '-' ? -1 : 1) * (num(i + 1, 2) * 60 + num(i + 3, 2)) * 60000LL;
    return ms;
}

QByteArray LectorXmltv::entidades(const QByteArray &s) {
    int a = s.indexOf('&');
    if (a < 0) return s;
    QByteArray r;
    r.reserve(s.size());
    int de = 0;
    for (; a >= 0; a = s.indexOf('&', a)) {
        const int f = s.indexOf(';', a);
        if (f < 0) break;
        const QByteArray e = s.mid(a + 1, f - a - 1);
        QByteArray c;
        bool ok = false;
        if (e == "amp") c = "&"; else if (e == "lt") c = "<"; else if (e == "gt") c = ">"; else if (e == "quot") c = "\""; else if (e == "apos") c = "'";
        else if (e.startsWith("#x")) { const uint u = e.mid(2).toUInt(&ok, 16); if (ok && u && u <= 0x10ffff) c = QString::fromUcs4(reinterpret_cast<const char32_t *>(&u), 1).toUtf8(); }
        else if (e.startsWith('#')) { const uint u = e.mid(1).toUInt(&ok); if (ok && u && u <= 0x10ffff) c = QString::fromUcs4(reinterpret_cast<const char32_t *>(&u), 1).toUtf8(); }
        if (c.isEmpty()) { a++; continue; } // "&" suelto: se deja como venía
        r += s.mid(de, a - de) + c;
        a = de = f + 1;
    }
    return r + s.mid(de);
}

void LectorXmltv::dar(const QByteArray &pedazo) {
    m_buf += pedazo;
    const QByteArray b = m_buf;
    int p = 0;
    while (p < b.size()) {
        const int lt = b.indexOf('<', p);
        if (lt < 0) break; // texto incompleto: sigue en el próximo pedazo
        if (lt > p && !m_campo.isEmpty()) m_texto += entidades(b.mid(p, lt - p));
        p = lt;
        const QByteArrayView v = QByteArrayView(b).sliced(p);
        if (v.size() < 9 && (QByteArrayView("<![CDATA[").startsWith(v) || QByteArrayView("<!--").startsWith(v))) break;
        auto salta = [&](const char *fin, int desde, int largo) {
            const int e = b.indexOf(fin, p + desde);
            if (e < 0) return false;
            if (desde == 9 && !m_campo.isEmpty()) m_texto += b.mid(p + 9, e - p - 9);
            p = e + largo;
            return true;
        };
        if (v.startsWith("<!--")) { if (!salta("-->", 4, 3)) break; }
        else if (v.startsWith("<![CDATA[")) { if (!salta("]]>", 9, 3)) break; }
        else if (v.startsWith("<?")) { if (!salta("?>", 2, 2)) break; }
        else if (v.startsWith("<!")) { if (!salta(">", 2, 1)) break; }
        else {
            char comilla = 0;
            int e = p + 1;
            for (; e < b.size(); e++) {
                const char c = b[e];
                if (comilla) { if (c == comilla) comilla = 0; }
                else if (c == '"' || c == '\'') comilla = c;
                else if (c == '>') break;
            }
            if (e >= b.size()) break;
            etiqueta(b.mid(p + 1, e - p - 1));
            p = e + 1;
        }
    }
    m_buf = b.mid(p);
}

void LectorXmltv::etiqueta(const QByteArray &t) {
    if (t.startsWith('/')) return cierra(t.mid(1).trimmed());
    const bool sola = t.endsWith('/');
    const int fin = sola ? t.size() - 1 : t.size();
    int i = 0;
    auto blanco = [](char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r'; };
    while (i < fin && !blanco(t[i])) i++;
    const QByteArray nombre = t.left(i);
    QHash<QByteArray, QByteArray> a;
    if (nombre == "channel" || nombre == "programme") {
        while (i < fin) {
            while (i < fin && blanco(t[i])) i++;
            const int n = i;
            while (i < fin && t[i] != '=' && !blanco(t[i])) i++;
            const QByteArray k = t.mid(n, i - n);
            while (i < fin && blanco(t[i])) i++;
            if (i >= fin || t[i] != '=') { if (i == n) i++; continue; }
            i++;
            while (i < fin && blanco(t[i])) i++;
            if (i >= fin || (t[i] != '"' && t[i] != '\'')) continue;
            const int f = t.indexOf(t[i], i + 1);
            if (f < 0) break;
            a.insert(k, entidades(t.mid(i + 1, f - i - 1)));
            i = f + 1;
        }
    }
    abre(nombre, a);
    if (sola) cierra(nombre);
}

void LectorXmltv::abre(const QByteArray &n, const QHash<QByteArray, QByteArray> &a) {
    if (n == "channel" && !m_enPrograma) {
        m_enCanal = true;
        m_idCanal = a.value("id");
        m_nombres.clear();
    } else if (n == "programme") {
        m_enPrograma = true;
        m_p = {};
        m_deQuien = a.value("channel");
        m_p.inicio = hora(a.value("start"));
        m_p.fin = a.contains("stop") ? hora(a.value("stop")) : -1;
        m_tirar = m_p.inicio < 0 || m_deQuien.isEmpty() || (m_hasta != INT64_MAX && m_p.inicio >= m_hasta + MARGEN) || (m_desde != INT64_MIN && m_p.fin >= 0 && m_p.fin <= m_desde - MARGEN);
    } else if ((m_enCanal && n == "display-name") || (m_enPrograma && !m_tirar && (n == "title" || n == "desc"))) {
        m_campo = n;
        m_texto.clear();
    }
}

void LectorXmltv::cierra(const QByteArray &n) {
    if (!m_campo.isEmpty() && m_campo == n) {
        const QString v = QString::fromUtf8(m_texto).trimmed();
        m_campo.clear();
        if (v.isEmpty()) return;
        if (n == "display-name") m_nombres << v;
        else if (n == "title") { if (m_p.titulo.isEmpty()) m_p.titulo = v; }
        else if (m_p.descripcion.isEmpty()) m_p.descripcion = v;
        return;
    }
    if (n == "channel" && m_enCanal) {
        m_enCanal = false;
        if (m_idCanal.isEmpty()) return;
        m_indice.insert(m_idCanal, m_canales.size());
        m_canales.append({QString::fromUtf8(m_idCanal), m_nombres, m_sueltos.take(m_idCanal)});
    } else if (n == "programme" && m_enPrograma) {
        m_enPrograma = false;
        if (m_tirar || m_p.titulo.isEmpty()) return;
        const auto i = m_indice.constFind(m_deQuien);
        if (i != m_indice.constEnd()) m_canales[*i].programas.append(m_p);
        else m_sueltos[m_deQuien].append(m_p);
    }
}

QVector<CanalGuia> LectorXmltv::terminar() {
    for (auto &c : m_canales) {
        auto &l = c.programas;
        std::stable_sort(l.begin(), l.end(), [](const Programa &a, const Programa &b) { return a.inicio < b.inicio; });
        QVector<Programa> r;
        r.reserve(l.size());
        for (int i = 0; i < l.size(); i++) {
            Programa &p = l[i];
            if (p.fin < 0) { if (i + 1 >= l.size()) continue; p.fin = l[i + 1].inicio; } // sin hora de fin: hasta el siguiente
            if (p.fin <= p.inicio || p.inicio >= m_hasta || p.fin <= m_desde) continue;
            r.append(std::move(p));
        }
        l = std::move(r);
    }
    m_buf.clear();
    m_sueltos.clear();
    return std::move(m_canales);
}

struct Descompresor::Z { z_stream s{}; };
Descompresor::Descompresor() : z(std::make_unique<Z>()) {}
Descompresor::~Descompresor() { if (m_modo == 2) inflateEnd(&z->s); }

QByteArray Descompresor::dar(const QByteArray &d0) {
    QByteArray d = d0;
    if (m_modo == 0) {
        m_cabeza += d;
        if (m_cabeza.size() < 2) return {};
        d = std::exchange(m_cabeza, {});
        m_modo = uchar(d[0]) == 0x1f && uchar(d[1]) == 0x8b ? 2 : 1;
        if (m_modo == 2 && inflateInit2(&z->s, 47) != Z_OK) m_mal = true;
    }
    if (m_modo == 1) return d;
    QByteArray r;
    char sal[65536];
    z->s.next_in = reinterpret_cast<Bytef *>(d.data());
    z->s.avail_in = uInt(d.size());
    while (!m_mal) {
        z->s.next_out = reinterpret_cast<Bytef *>(sal);
        z->s.avail_out = sizeof sal;
        const int e = inflate(&z->s, Z_NO_FLUSH);
        r.append(sal, sizeof sal - z->s.avail_out);
        if (e == Z_STREAM_END) { if (!z->s.avail_in) break; inflateReset(&z->s); continue; } // varios .gz pegados
        if (e == Z_BUF_ERROR) break;
        if (e != Z_OK) m_mal = true;
        if (!z->s.avail_in && z->s.avail_out) break;
    }
    return r;
}

static constexpr quint32 FORMATO = 0x544d4732; // "TMG2": si cambia lo guardado, cambia el número y se vuelve a bajar

bool guardarGuia(const QString &archivo, const QByteArray &fuente, const Guia &g) {
    QDir().mkpath(QFileInfo(archivo).path());
    QSaveFile f(archivo);
    if (!f.open(QIODevice::WriteOnly)) return false;
    QDataStream d(&f);
    d.setVersion(QDataStream::Qt_6_4);
    d << FORMATO << fuente << g.cuando << g.lista << g.deCanal << qint32(g.conGuia) << qint32(g.canales.size());
    for (const auto &c : g.canales) {
        d << c.id << c.nombres << qint32(c.programas.size());
        for (const auto &p : c.programas) d << p.inicio << p.fin << p.titulo.toUtf8() << p.descripcion.toUtf8();
    }
    return d.status() == QDataStream::Ok && f.commit();
}

bool abrirGuia(const QString &archivo, const QByteArray &fuente, Guia *g) {
    QFile f(archivo);
    if (!f.open(QIODevice::ReadOnly)) return false;
    QDataStream d(&f);
    d.setVersion(QDataStream::Qt_6_4);
    quint32 formato = 0;
    QByteArray de;
    qint32 n = 0, con = 0;
    d >> formato;
    if (formato != FORMATO) return false;
    d >> de >> g->cuando >> g->lista >> g->deCanal >> con >> n;
    g->conGuia = con;
    if (de != fuente || n < 0) return false;
    for (qint32 i = 0; i < n && d.status() == QDataStream::Ok; i++) {
        CanalGuia c;
        qint32 m = 0;
        d >> c.id >> c.nombres >> m;
        for (qint32 k = 0; k < m && d.status() == QDataStream::Ok; k++) {
            Programa p;
            QByteArray t, x;
            d >> p.inicio >> p.fin >> t >> x;
            p.titulo = QString::fromUtf8(t);
            p.descripcion = QString::fromUtf8(x);
            c.programas.append(std::move(p));
        }
        g->canales.append(std::move(c));
    }
    for (int i : g->deCanal) if (i < -1 || i >= g->canales.size()) return false;
    return d.status() == QDataStream::Ok;
}
