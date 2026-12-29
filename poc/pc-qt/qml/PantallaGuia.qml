import QtQuick
// La guía: canales hacia abajo y la hora hacia la derecha. El video sigue en la esquina (lo acomoda Principal.qml).
Rectangle {
    id: g
    property double ahora
    property string viendo // clave del canal que se ve
    property var canales    // Filas
    property real anchoVideo: 0
    signal salir()
    property bool hay: true
    function falta(c) { if (c && c.tipo === "stalker" && !cerebro.programaEn(c.fuente, c.epg, c.key, ahora).titulo) cerebro.pedirCorta(c.key); }
    signal elegir(int fila, bool enVivo, var programa)

    readonly property double media: 30 * 60 * 1000
    readonly property double alcance: 5 * media          // cuánto tiempo cabe en pantalla
    readonly property int anchoCanal: 270
    readonly property real porMs: (rejilla.width - anchoCanal) / alcance
    property int fila: 0
    property double cursor: 0                            // el momento marcado: manda en qué programa se está
    property double desde: 0                             // primera hora visible
    readonly property var canal: { canales.cuantos; return canales.en(fila); }
    readonly property var marcada: { cerebro.versionGuia; return celdaEn(canal, cursor); }

    color: "#0A0B0D"
    function hora(ms) { const d = new Date(ms), h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " a. m." : " p. m."); }
    function dia(ms) {
        const a = new Date(ahora), d = new Date(ms), n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
        return n === 0 ? "Hoy" : n === 1 ? "Mañana" : n === -1 ? "Ayer" : d.toLocaleDateString(Qt.locale("es_MX"), "dddd d");
    }
    function redonda(ms) { return Math.floor(ms / media) * media; }
    function abrir(f) { ahora = Date.now(); fila = Math.max(0, f); cursor = ahora; desde = redonda(ahora); rejilla.positionViewAtIndex(fila, ListView.Center); }

    /** Los programas de un canal entre dos horas, sin huecos: donde no hay datos va una celda vacía. */
    function celdas(c, a, b) {
        const r = []; let t = a;
        for (const p of cerebro.programas(c.fuente || "", c.epg || "", c.key || "", a, b)) {
            if (p.fin <= t) continue; // encimado con el anterior
            if (p.inicio > t) r.push({ titulo: "", inicio: t, fin: p.inicio, desde: t });
            r.push({ titulo: p.titulo, descripcion: p.descripcion, inicio: p.inicio, fin: p.fin, desde: Math.max(t, p.inicio) });
            t = p.fin;
        }
        if (t < b) r.push({ titulo: "", inicio: t, fin: b, desde: t });
        return r;
    }
    function celdaEn(canal, t) {
        for (const c of celdas(canal, desde, desde + alcance)) if (c.desde <= t && t < c.fin) return c;
        return { titulo: "", inicio: t, fin: t + media, desde: t };
    }
    function mover(d) { const n = canales.cuantos; if (n) fila = Math.max(0, Math.min(n - 1, fila + d)); }
    /** Mueve las horas a la vista (con el mouse), sin salirse de lo que hay. */
    function correr(d) { desde = Math.max(redonda(ahora) - 48 * media, Math.min(redonda(ahora) + 71 * 3600000 - alcance, desde + d * 3 * media)); cursor = Math.max(desde, Math.min(desde + alcance - 1, cursor)); }
    function aAhora() { desde = redonda(ahora); cursor = ahora; }
    function accion(a) {
        if (a === "arriba") mover(-1); else if (a === "abajo") mover(1);
        else if (a === "canalmas") mover(-6); else if (a === "canalmenos") mover(6);
        else if (a === "derecha") {
            const t = marcada.fin;
            if (t >= redonda(ahora) + 71 * 3600000) return;
            while (t > desde + alcance - media) desde += media;
            cursor = t;
        } else if (a === "izquierda") {
            const t = marcada.inicio - 1, tope = redonda(ahora) - 24 * 3600000;
            if (t < tope) return;
            while (t < desde) desde -= media;
            cursor = Math.max(tope, celdaEn(canal, t).desde);
        } else if (a === "opciones" || a === "ok") elegir(fila, marcada.inicio <= ahora && ahora < marcada.fin, marcada);
        else if (a === "atras") salir();
    }

    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} } // lo de atrás no recibe clics
    Boton { x: 24; y: 24; icono: "back"; ayuda: ""; onTocado: g.salir() }
    Column {
        x: 96; y: 26; width: parent.width - g.anchoVideo - 152; spacing: 8
        Letra { width: parent.width; color: "#A4AAB4"; text: g.canal.nombre ? g.canal.numero + " · " + g.canal.nombre : "" }
        Letra { width: parent.width; font.pixelSize: 28; font.weight: Font.Bold; text: g.marcada.titulo || "Sin información" }
        Letra { width: parent.width; color: tema.acento; font.weight: Font.DemiBold; text: g.marcada.titulo ? g.dia(g.marcada.inicio) + ", " + g.hora(g.marcada.inicio) + " – " + g.hora(g.marcada.fin) : "" }
        Letra { width: parent.width; color: "#A4AAB4"; wrapMode: Text.Wrap; maximumLineCount: 4; lineHeight: 1.15; text: g.marcada.descripcion || "" }
    }

    // Horas
    Item {
        id: horas
        x: 24; y: 268; width: parent.width - 48; height: 34; clip: true
        Letra { x: 8; anchors.verticalCenter: parent.verticalCenter; font.weight: Font.DemiBold; text: g.dia(g.desde) }
        Repeater {
            model: 5
            Letra { required property int index; x: g.anchoCanal + index * g.media * g.porMs + 8; anchors.verticalCenter: parent.verticalCenter; color: "#A4AAB4"; font.pixelSize: 14; text: g.hora(g.desde + index * g.media) }
        }
    }
    Row {
        visible: control.conMouse; spacing: 6; z: 6
        x: horas.x + g.anchoCanal - width - 8; y: horas.y - 6
        Boton { chico: true; icono: "reloj"; ayuda: "Ir a este momento"; onTocado: g.aAhora() }
        Boton { chico: true; icono: "izq"; ayuda: "Más temprano"; onTocado: g.correr(-1) }
        Boton { chico: true; icono: "chevron"; ayuda: "Más tarde"; onTocado: g.correr(1) }
    }
    ListView {
        id: rejilla
        x: 24; y: 304; width: parent.width - 48; height: parent.height - y - 20
        clip: true; reuseItems: true; spacing: 4
        model: g.visible ? g.canales : null
        currentIndex: g.fila
        highlightMoveDuration: 90; highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange
        preferredHighlightBegin: height * 0.2; preferredHighlightEnd: height * 0.8
        boundsBehavior: Flickable.StopAtBounds
        delegate: Item {
            id: f
            required property int index
            required property var dato
            // En portales, la guía corta de los canales a la vista.
            Component.onCompleted: g.falta(dato); onDatoChanged: g.falta(dato)
            readonly property bool mia: index === g.fila
            width: rejilla.width; height: 58
            Rectangle {
                width: g.anchoCanal - 6; height: parent.height; radius: 12; color: rn.containsMouse ? "#2B3038" : f.mia ? "#252930" : "#14161A"
                MouseArea { id: rn; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { g.fila = f.index; g.aAhora(); g.elegir(f.index, true, ({})); } }
                Image { id: im; x: 12; width: f.dato.logo ? 40 : 0; height: 32; anchors.verticalCenter: parent.verticalCenter; source: f.dato.logo; asynchronous: true; fillMode: Image.PreserveAspectFit; sourceSize: Qt.size(80, 64) }
                Letra { x: im.x + im.width + (f.dato.logo ? 10 : 0); width: parent.width - x - 10; anchors.verticalCenter: parent.verticalCenter; text: f.dato.numero + "  " + f.dato.nombre; font.pixelSize: 15; font.weight: f.mia ? Font.DemiBold : Font.Normal
                    color: g.viendo !== "" && f.dato.key === g.viendo ? tema.acento : "#F4F5F7" }
            }
            Item {
                x: g.anchoCanal; width: parent.width - x; height: parent.height; clip: true
                Repeater {
                    model: { cerebro.versionGuia; return g.celdas(f.dato, g.desde, g.desde + g.alcance); }
                    Rectangle {
                        required property var modelData
                        readonly property bool marcado: f.mia && modelData.desde <= g.cursor && g.cursor < modelData.fin
                        readonly property bool enVivo: modelData.inicio <= g.ahora && g.ahora < modelData.fin
                        x: (modelData.desde - g.desde) * g.porMs
                        width: Math.max(2, (Math.min(modelData.fin, g.desde + g.alcance) - modelData.desde) * g.porMs - 4)
                        height: parent.height; radius: 12
                        color: marcado ? tema.acento : rp.containsMouse ? "#343943" : !modelData.titulo ? "#101216" : enVivo ? "#252930" : "#1C1F24"
                        Letra { x: 12; width: parent.width - 20; anchors.verticalCenter: parent.verticalCenter; visible: parent.width > 40; font.pixelSize: 15
                            text: parent.modelData.titulo || "Sin información"; font.weight: parent.enVivo ? Font.DemiBold : Font.Normal
                            color: parent.marcado ? "#0A0B0D" : !parent.modelData.titulo ? "#6C727C" : "#F4F5F7" }
                        // Un clic en lo que está al aire lo pone (otro clic: pantalla completa); en lo demás, muestra de qué trata.
                        MouseArea { id: rp; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { g.fila = f.index; g.cursor = Math.max(parent.modelData.desde, g.desde); if (parent.modelData.titulo || parent.enVivo) g.accion("ok"); } }
                    }
                }
            }
        }
    }
    // La raya de "ahora"
    Rectangle {
        readonly property real lugar: (g.ahora - g.desde) * g.porMs
        visible: lugar >= 0 && lugar < rejilla.width - g.anchoCanal
        x: rejilla.x + g.anchoCanal + lugar - 1; y: horas.y + 28; width: 2; height: rejilla.y + rejilla.height - y; color: tema.acento; opacity: 0.5
    }
    Rectangle {
        visible: { cerebro.versionGuia; return !g.hay; }
        anchors.centerIn: rejilla
        width: sin.implicitWidth + 48; height: 56; radius: 28; color: "#252930"
        Letra { id: sin; anchors.centerIn: parent; text: "Esta lista no trae guía, o todavía se está bajando." }
    }
    Barra { de: rejilla }
}
