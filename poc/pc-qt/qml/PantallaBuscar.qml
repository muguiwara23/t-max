import QtQuick
// Buscar en todo: canales, lo que va a pasar en la guía, películas y series de la lista abierta.
Rectangle {
    id: p
    property string lista
    property bool escribiendo: true
    property int fila: 0
    property var canales: []
    property var guia: []
    property var pelis: []
    property var series: []
    property int vuelta: 0
    property int faltan: 0
    signal salir()
    signal verCanal(var canal)
    signal programa(var hallazgo)
    signal abrirTitulo(var t)
    color: "#0A0B0D"
    readonly property var filas: {
        const r = [], pon = (t, l, tipo, n) => { if (l.length) { r.push({ titulo: t }); for (const x of l.slice(0, n)) r.push({ tipo: tipo, x: x }); } };
        pon("Canales", canales, "canal", 12); pon("En la guía", guia, "programa", 12); pon("Películas", pelis, "titulo", 12); pon("Series", series, "titulo", 12);
        return r;
    }
    onVisibleChanged: if (visible) { escribiendo = true; campo.tomar(); campo.campo.selectAll(); } else campo.soltar()
    Timer { id: espera; interval: 350; onTriggered: p.buscar() }
    function buscar() {
        const t = campo.texto.trim(), v = ++vuelta;
        canales = []; guia = []; pelis = []; series = []; fila = 0;
        if (t.length < 2 || !lista) return;
        faltan = 4;
        const pone = (k) => (r) => { if (v !== p.vuelta) return; p[k] = r.titulos || r; p.faltan--; }, falla = () => { if (v === p.vuelta) p.faltan--; };
        cerebro.pedir("buscarCanales", [lista, t], pone("canales"), falla); cerebro.pedir("buscarGuia", [lista, t], pone("guia"), falla);
        cerebro.pedir("buscarVod", [lista, "movie", t], pone("pelis"), falla); cerebro.pedir("buscarVod", [lista, "series", t], pone("series"), falla);
    }
    function mover(d) { let i = fila + d; while (filas[i] && filas[i].titulo) i += d; if (filas[i]) fila = i; else if (d < 0) { escribiendo = true; campo.tomar(); } }
    function abrir(i) { const f = filas[i]; if (!f || f.titulo) return; if (f.tipo === "canal") verCanal(f.x); else if (f.tipo === "programa") programa(f.x); else abrirTitulo(f.x); }
    function accion(a) {
        if (a === "atras") return salir();
        if (escribiendo) { if ((a === "abajo" || a === "ok") && filas.length) { escribiendo = false; campo.soltar(); fila = 0; mover(1); } return; }
        if (a === "arriba") mover(-1); else if (a === "abajo") mover(1); else if (a === "ok") abrir(fila); else if (a === "izquierda") salir();
    }
    function hora(ms) { const h = new Date(ms), hoy = new Date().toDateString() === h.toDateString(); return (hoy ? "Hoy" : h.toLocaleDateString(Qt.locale("es_MX"), "ddd d")) + ", " + h.toLocaleTimeString(Qt.locale("es_MX"), "h:mm ap"); }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} }
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.salir() }
    Texto { id: campo; x: 96; y: 25; width: Math.min(760, parent.width - 144); ejemplo: "Un canal, un programa, una película o una serie"; onTocado: p.escribiendo = true; onTextoChanged: espera.restart() }
    ListView {
        id: v
        x: 96; y: 96; width: Math.min(900, parent.width - 144); height: parent.height - y - 16
        clip: true; spacing: 2; model: p.filas; currentIndex: p.fila; boundsBehavior: Flickable.StopAtBounds; highlightMoveDuration: 90
        highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange; preferredHighlightBegin: height * 0.2; preferredHighlightEnd: height * 0.8
        delegate: Rectangle {
            id: f
            required property var modelData
            required property int index
            readonly property var x_: modelData.x || ({})
            readonly property string foto: modelData.tipo === "canal" ? x_.logo || "" : modelData.tipo === "programa" ? x_.canal.logo || "" : x_.poster || ""
            width: v.width; height: modelData.titulo ? 46 : 64; radius: 14
            color: modelData.titulo ? "transparent" : rb.containsMouse ? "#2B3038" : index === p.fila && !p.escribiendo && !control.conMouse ? "#252930" : "transparent"
            border { width: !modelData.titulo && index === p.fila && !p.escribiendo && !control.conMouse ? 2 : 0; color: tema.acento }
            Letra { visible: !!f.modelData.titulo; x: 4; y: 16; font.pixelSize: 18; font.weight: Font.Bold; text: f.modelData.titulo || "" }
            Image { visible: !f.modelData.titulo; x: 14; anchors.verticalCenter: parent.verticalCenter; width: 48; height: 48; source: f.foto; asynchronous: true; fillMode: Image.PreserveAspectFit; sourceSize: Qt.size(96, 96) }
            Letra { visible: !f.modelData.titulo; x: 78; y: f.modelData.tipo === "canal" ? 21 : 11; width: parent.width - 96; font.weight: Font.DemiBold; text: f.modelData.tipo === "canal" ? f.x_.nombre : f.x_.titulo || "" }
            Letra { visible: !f.modelData.titulo && f.modelData.tipo !== "canal"; x: 78; y: 35; width: parent.width - 96; font.pixelSize: 13; color: "#A4AAB4"
                text: f.modelData.tipo === "programa" ? f.x_.canal.nombre + "  ·  " + (f.x_.inicio <= Date.now() ? "ahora" : p.hora(f.x_.inicio)) : f.modelData.tipo === "titulo" ? [f.x_.anio || "", f.x_.calificacion ? "★ " + f.x_.calificacion : ""].filter((y) => y).join("  ·  ") : "" }
            MouseArea { id: rb; anchors.fill: parent; enabled: !f.modelData.titulo; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { p.fila = f.index; p.abrir(f.index); } }
        }
    }
    Barra { de: v }
    Letra { visible: !p.filas.length; anchors.centerIn: v; color: "#A4AAB4"; text: campo.texto.trim().length < 2 ? "Escribe al menos 2 letras." : p.faltan > 0 ? "Buscando…" : "No encontré nada." }
}
