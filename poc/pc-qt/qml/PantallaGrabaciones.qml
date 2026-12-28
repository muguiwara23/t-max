import QtQuick
// Lo que se está grabando, lo programado y lo que ya está listo.
Rectangle {
    id: p
    property var lista: []
    property string carpeta
    signal salir()
    signal ver(var g)
    signal pregunta(var que, var si)
    signal aviso(string texto)
    signal cambiarCarpeta()
    color: "#0A0B0D"
    onVisibleChanged: if (visible) { leer(); op.alInicio(); }
    Timer { interval: 5000; repeat: true; running: p.visible && p.lista.some((g) => g.estado === "recording" || g.estado === "saving"); onTriggered: p.leer() }
    function leer() { cerebro.pedir("grabaciones", [], (x) => { p.carpeta = x.carpeta; if (JSON.stringify(x.grabaciones) !== JSON.stringify(p.lista)) p.lista = x.grabaciones; }, (e) => p.aviso(e)); }
    function accion(a) { op.accion(a); }
    function dia(ms) { return new Date(ms).toLocaleString(Qt.locale("es_MX"), "ddd d MMM, h:mm ap"); }
    function hora(ms) { return new Date(ms).toLocaleString(Qt.locale("es_MX"), "h:mm ap"); }
    function peso(b) { return b > 1e9 ? (b / 1e9).toFixed(1) + " GB" : b > 0 ? Math.max(1, Math.round(b / 1e6)) + " MB" : ""; }
    function fila(g) {
        const malo = g.estado === "failed" || g.estado === "missed", o = [];
        if (g.estado === "recording") o.push({ v: "parar", t: "Parar" });
        if (g.estado === "done" && g.archivo) o.push({ v: "ver", t: g.pos > 30 && g.dur - g.pos > 30 ? "Continuar" : "Ver" });
        if (g.estado !== "recording" && g.estado !== "saving") o.push({ v: "quitar", t: g.estado === "scheduled" ? "Cancelar" : "Borrar" });
        return { texto: g.titulo, opciones: o.length ? o : undefined, valor: "",
            sub: [g.canal, g.estado === "scheduled" ? dia(g.inicio) + " – " + hora(g.fin) : dia(g.inicio), g.estado === "recording" ? "Grabando · " + (peso(g.bytes) || "empezando…") : g.estado === "saving" ? "Terminando…" : malo ? "" : peso(g.bytes), g.error].filter((x) => x).join("  ·  "),
            al: (v) => {
                if (v === "ver") return p.ver(g);
                if (v === "parar") return cerebro.pedir("pararGrabacion", [g.id], () => {}, (e) => p.aviso(e));
                const quita = () => cerebro.pedir("quitarGrabacion", [g.id], p.leer, (e) => p.aviso(e));
                if (g.estado === "done") p.pregunta({ titulo: "¿Borrar esta grabación?", texto: "Se borra el archivo de la computadora.", si: "Borrar", peligro: true }, quita); else quita();
            } };
    }
    function grupo(t, l) { return l.length ? [{ titulo: t }].concat(l.map(p.fila)) : []; }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} }
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.salir() }
    Letra { x: 96; y: 30; font.pixelSize: 30; font.weight: Font.Bold; text: "Grabaciones" }
    Opciones {
        id: op
        x: 96; y: 96; width: Math.min(1100, parent.width - 130); height: parent.height - y - 24
        onSalir: p.salir()
        filas: p.grupo("Grabando", p.lista.filter((g) => g.estado === "recording" || g.estado === "saving")).concat(
            p.grupo("Programadas", p.lista.filter((g) => g.estado === "scheduled").reverse()),
            p.grupo("Listas", p.lista.filter((g) => g.estado === "done")),
            p.grupo("No se pudieron grabar", p.lista.filter((g) => g.estado === "failed" || g.estado === "missed")),
            p.lista.length ? [] : [{ texto: "Todavía no hay grabaciones", sub: "Para grabar lo que ves: la tecla R, o el botón redondo de los controles. Para programar: en la guía, elige un programa que no ha empezado. T-Max tiene que estar abierta a esa hora." }],
            [{ titulo: "Dónde se guardan" }, { texto: p.carpeta, sub: "Los archivos son .mkv: abren en cualquier reproductor.", opciones: [{ v: "a", t: "Abrir la carpeta" }, { v: "c", t: "Cambiar" }], valor: "", al: (v) => { if (v === "c") p.cambiarCarpeta(); else Qt.openUrlExternally(Qt.platform.os === "windows" ? "file:///" + p.carpeta : "file://" + p.carpeta); } }])
    }
}
