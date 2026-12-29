import QtQuick
import "../gen/vod.js" as V
// Lo que se ve encima de una película o episodio: barra, botones y aviso del siguiente. Lleva la cuenta del avance.
Item {
    id: c
    property var video
    property var peli: null     // {clave, titulo, sub, direccion, desde, dur, …}
    property var lista: []      // episodios de la serie, en orden
    property int cual: 0
    property bool visibles: false
    property string fila: "botones" // barra · botones
    property int boton: 0
    property double pos: 0
    property double dur: 0
    property double destino: -1 // a dónde se está moviendo la barra
    property double vel: 1
    property bool sinSiguiente: false
    readonly property var siguiente: peli && peli.tipo === "e" && cual + 1 < lista.length ? lista[cual + 1] : null
    readonly property bool avisa: !!siguiente && !sinSiguiente && dur > 60 && pos > 0 && dur - pos <= 20 && destino < 0
    readonly property var botones: {
        const r = [{ icono: "restart", texto: "Desde el inicio", hace: "inicio" }, { icono: "atras10", texto: "Regresar 10 segundos", hace: "menos" },
            { icono: video && video.estado === "pausa" ? "play" : "pause", texto: "Pausa", hace: "pausa", grande: true }, { icono: "adelante10", texto: "Adelantar 10 segundos", hace: "mas" }];
        if (siguiente) r.push({ icono: "next", texto: "Siguiente episodio", hace: "siguiente" });
        return r.concat([{ icono: "pistas", texto: "Audio", hace: "audio" }, { icono: "subtitles", texto: "Subtítulos", hace: "subtitulos" }, { icono: "speed", texto: "Velocidad " + vel + "×", hace: "velocidad" },
            { icono: "flotante", texto: "Ventana flotante", hace: "flotante" }, { icono: "info", texto: "Información", hace: "info" }, { icono: "close", texto: "Salir", hace: "salir" }]);
    }
    // Saltar intro, resumen y créditos (se enciende en Ajustes → Películas y series)
    property var partes: ({ modo: "off", partes: [] })
    property var saltadas: []
    readonly property var parte: { if (!peli || partes.modo === "off" || destino >= 0) return null; for (const s of partes.partes) if (pos >= s.start && pos < (s.end === null ? (dur > 0 ? dur : 1e9) : s.end) - 1) return s; return null; }
    readonly property bool ofrece: !!parte && partes.modo === "button"
    readonly property string queSalta: !parte ? "" : parte.kind === "intro" ? "Saltar intro" : parte.kind === "recap" ? "Saltar resumen" : siguiente ? "Siguiente episodio" : "Saltar créditos"
    onParteChanged: if (parte && partes.modo === "auto" && saltadas.indexOf(parte.start) < 0 && video.estado === "viendo") saltarParte()
    function saltarParte() {
        const s = parte; if (!s) return;
        saltadas = saltadas.concat([s.start]);
        if (s.kind === "credits" && siguiente) return alSiguiente();
        destino = s.end === null ? Math.max(0, dur - 2) : s.end; llegar.stop(); brincar.restart();
        if (partes.modo === "auto") aviso(s.kind === "intro" ? "Intro saltada" : s.kind === "recap" ? "Resumen saltado" : "Créditos saltados");
    }
    property string enTrakt
    function trakt(que, pct) { if (!peli || peli.tipo === "p" || peli.tipo === "g" || enTrakt === peli.clave + que) return; enTrakt = peli.clave + que; cerebro.pedir("trakt", [que, peli.direccion, pct === undefined ? (dur > 0 ? pos / dur * 100 : 0) : pct], () => {}, () => {}); }
    Connections { target: c.video; enabled: c.peli !== null; function onEstadoChanged() { if (c.video.estado === "viendo") c.trakt("start"); else if (c.video.estado === "pausa") c.trakt("pause"); } }
    property int nivel: 100
    property bool mudo: false
    signal nuevoNivel(int n)
    signal callar()
    signal salir()
    signal pide(string accion) // audio, subtítulos, flotante, info: los hace la ventana
    signal aviso(string texto)

    function empezar(peli_, lista_, cual_) {
        peli = peli_; lista = lista_; cual = cual_; pos = peli.desde || 0; dur = peli.dur || 0; destino = -1; vel = 1; sinSiguiente = false; fila = "botones"; boton = 2; visibles = true; esconder.restart(); saltadas = []; partes = { modo: "off", partes: [] };
        const k = peli.clave; cerebro.pedir("saltos", [peli.direccion], (x) => { if (c.peli && c.peli.clave === k) c.partes = x; }, () => {});
        video.verArchivo(peli.direccion, peli.desde || 0);
    }
    function guardar(fin) {
        if (!peli || (!fin && pos < 1)) return;
        if (peli.tipo === "p") return; // un programa pasado no lleva cuenta
        cerebro.pedir("avance", [{ key: peli.clave, kind: peli.tipo === "e" ? "episode" : "movie", position: pos, duration: dur, ended: !!fin, parentKey: peli.serie || null, title: peli.titulo, subtitle: peli.sub || null, poster: peli.poster || null }, peli.direccion]);
    }
    function terminar() { guardar(false); trakt("stop"); video.parar(); peli = null; visibles = false; }
    function alSiguiente() { const n = siguiente; if (!n) return; guardar(true); trakt("stop", 100); empezar(n, lista, cual + 1); }
    function mostrar() { visibles = true; esconder.restart(); }
    /** Varios toques seguidos se juntan en un solo salto. */
    function saltar(s) {
        if (dur <= 0) return;
        destino = Math.max(0, Math.min(dur - 3, (destino >= 0 ? destino : pos) + s));
        llegar.stop(); mostrar(); brincar.restart();
    }
    Timer { id: brincar; interval: 450; onTriggered: { c.video.irA(c.destino); c.pos = c.destino; llegar.restart(); } }
    Timer { id: llegar; interval: 700; onTriggered: { c.destino = -1; c.guardar(false); } }
    Timer { id: esconder; interval: control.conMouse ? 3000 : 5000; onTriggered: if (c.video && c.video.estado === "pausa") restart(); else c.visibles = false }
    Timer {
        property int n: 0
        interval: 500; repeat: true; running: c.peli !== null
        onTriggered: {
            const t = c.video.posicion();
            if (t >= 0 && c.destino < 0) c.pos = t;
            const d = c.video.duracion(); if (d > 0) c.dur = d;
            if (++n % 10 === 0 && c.video.estado === "viendo") c.guardar(false);
        }
    }
    Connections { target: c.video; enabled: c.peli !== null; function onTermino() { if (c.siguiente && !c.sinSiguiente) c.alSiguiente(); else { c.guardar(true); c.trakt("stop", 100); c.pos = 0; c.salir(); } } }

    function tocar(h) {
        mostrar();
        if (h === "pausa") { video.pausar(); guardar(false); }
        else if (h === "menos") saltar(-10); else if (h === "mas") saltar(10);
        else if (h === "inicio") { destino = 0; llegar.stop(); brincar.restart(); }
        else if (h === "siguiente") alSiguiente();
        else if (h === "velocidad") { const v = [1, 1.25, 1.5, 2, 0.75]; vel = v[(v.indexOf(vel) + 1) % v.length]; video.velocidad(vel); aviso("Velocidad " + vel + "×"); }
        else if (h === "salir") salir(); else pide(h);
    }
    function accion(a) {
        if (ofrece && !visibles && a === "ok") return saltarParte();
        if (avisa && !visibles) { if (a === "ok") return alSiguiente(); if (a === "atras") { sinSiguiente = true; return; } }
        if (a === "pausa") return tocar("pausa");
        if (a === "canalmas") return siguiente ? alSiguiente() : saltar(60); if (a === "canalmenos") return saltar(-60);
        if (!visibles) {
            if (a === "ok") { boton = 2; fila = "botones"; tocar("pausa"); } else if (a === "izquierda" || a === "derecha") { fila = "barra"; saltar(a === "derecha" ? 10 : -10); }
            else if (a === "arriba" || a === "abajo") { boton = 2; fila = "botones"; mostrar(); } else if (a === "atras") salir();
            return;
        }
        mostrar();
        if (a === "atras") { if (video.estado === "pausa" || video.estado === "error") salir(); else visibles = false; }
        else if (a === "arriba") fila = "barra"; else if (a === "abajo") { if (fila === "barra") boton = 2; fila = "botones"; }
        else if (fila === "barra") { if (a === "izquierda") saltar(-10); else if (a === "derecha") saltar(10); else if (a === "ok") tocar("pausa"); }
        else if (a === "izquierda") boton = Math.max(0, boton - 1); else if (a === "derecha") boton = Math.min(botones.length - 1, boton + 1);
        else if (a === "ok") tocar(botones[boton].hace);
    }

    Rectangle {
        visible: c.visibles && c.peli !== null
        anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
        height: 320
        gradient: Gradient { GradientStop { position: 0; color: "#00000000" } GradientStop { position: 1; color: "#E6000000" } }
        Letra { x: 48; y: 78; width: parent.width - 96; font.pixelSize: 26; font.weight: Font.Bold; text: c.peli ? c.peli.titulo : "" }
        Letra { x: 48; y: 113; width: parent.width - 96; color: "#D3D6DB"; text: c.peli ? c.peli.sub || "" : "" }
        Rectangle {
            id: barra
            readonly property double punto: c.dur > 0 ? Math.max(0, Math.min(1, (c.destino >= 0 ? c.destino : c.pos) / c.dur)) : 0
            x: 48; y: 154; width: parent.width - 96; height: c.fila === "barra" || rb.containsMouse ? 8 : 5; radius: 4; color: "#59FFFFFF"
            Rectangle { height: parent.height; radius: 4; color: tema.acento; width: parent.width * barra.punto }
            Rectangle { width: 18; height: 18; radius: 9; color: tema.acento; anchors.verticalCenter: parent.verticalCenter; x: parent.width * barra.punto - 9; visible: c.fila === "barra" || c.destino >= 0 || rb.containsMouse }
            Rectangle { visible: rb.containsMouse && c.dur > 0; x: Math.max(0, Math.min(parent.width - width, rb.mouseX - 12 - width / 2)); y: -44; width: aqui.implicitWidth + 20; height: 28; radius: 9; color: "#F2252930"; Letra { id: aqui; anchors.centerIn: parent; font.pixelSize: 13; text: V.Vod.clock(Math.max(0, Math.min(1, (rb.mouseX - 12) / barra.width)) * c.dur) } }
            MouseArea { id: rb; anchors { fill: parent; margins: -12 } hoverEnabled: true; cursorShape: Qt.PointingHandCursor; function va(x) { if (c.dur > 0) { c.destino = Math.max(0, Math.min(c.dur - 3, (x - 12) / barra.width * c.dur)); c.mostrar(); } } onPressed: (e) => va(e.x); onPositionChanged: (e) => { if (pressed) va(e.x); } onReleased: { llegar.stop(); brincar.restart(); } }
        }
        Letra { x: 48; y: 170; font.pixelSize: 14; text: V.Vod.clock(c.destino >= 0 ? c.destino : c.pos) }
        Letra { anchors { right: parent.right; rightMargin: 48 } y: 170; font.pixelSize: 14; color: "#A4AAB4"; text: c.dur > 0 ? V.Vod.clock(c.dur) : "" }
        Row {
            anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 50 }
            spacing: 14
            Repeater {
                model: c.botones
                Boton {
                    required property var modelData
                    required property int index
                    icono: modelData.icono; grande: !!modelData.grande; marcado: c.fila === "botones" && index === c.boton && !control.conMouse
                    onEncima: { c.fila = "botones"; c.boton = index; }
                    anchors.verticalCenter: parent.verticalCenter
                    onTocado: { c.fila = "botones"; c.boton = index; c.tocar(modelData.hace); }
                }
            }
        }
        Volumen { visible: control.conMouse && parent.width > 1250; anchors { right: parent.right; rightMargin: 48; bottom: parent.bottom; bottomMargin: 60 } nivel: c.nivel; mudo: c.mudo; onPoner: (n) => c.nuevoNivel(n); onCallar: c.callar() }
        Letra { anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 18 } font.pixelSize: 14; color: "#A4AAB4"; text: c.fila === "barra" ? "← → para moverte 10 segundos · déjalo apretado para ir más rápido" : (c.botones[c.boton] || { texto: "" }).texto }
    }
    Boton {
        visible: c.ofrece && !c.avisa
        anchors { right: parent.right; rightMargin: 48 }
        y: c.visibles ? parent.height - 370 : parent.height - 120
        icono: "next"; texto: c.queSalta; marcado: true
        onTocado: c.saltarParte()
    }
    Rectangle {
        visible: c.avisa
        anchors { right: parent.right; rightMargin: 48 }
        y: c.visibles ? parent.height - 420 : parent.height - 140
        width: 400; height: 92; radius: 20; color: "#E6121418"
        Letra { x: 22; y: 18; font.pixelSize: 14; color: tema.acento; font.weight: Font.DemiBold; text: "Siguiente episodio en " + Math.max(0, Math.ceil(c.dur - c.pos)) + " s" }
        Letra { x: 22; y: 40; width: parent.width - 44; font.weight: Font.DemiBold; text: c.siguiente ? c.siguiente.sub : "" }
        Letra { x: 22; y: 64; font.pixelSize: 12; color: "#A4AAB4"; text: control.conMouse ? "Clic: verlo ya" : "OK: verlo ya · Atrás: no" }
        MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: c.alSiguiente() }
        Boton { visible: control.conMouse; chico: true; icono: "close"; ayuda: "No pasar al siguiente"; x: parent.width - 54; y: 25; onTocado: c.sinSiguiente = true }
    }
    Boton { visible: control.conMouse && c.visibles && c.peli !== null; x: 24; y: 24; icono: "back"; onTocado: c.salir() }
}
