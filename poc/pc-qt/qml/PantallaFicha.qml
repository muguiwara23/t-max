import QtQuick
import "../gen/vod.js" as V
// La ficha de una película o serie.
Rectangle {
    id: p
    property string tipo: "m"
    property var t: ({})        // lo que venía en la lista: id, título, cartel
    property var f: ({})        // lo que contesta el servidor
    property bool cargando: false
    property string zona: "botones" // botones · temporadas · episodios
    property int boton: 0
    property int temporada: 0
    property int episodio: 0
    readonly property string clave: t.id || ""
    signal cambio() // avance o Mi lista
    readonly property var episodios: f.episodios ? V.Vod.orderEpisodes(f.episodios.map((e) => Object.assign({ season: e.temporada, episode: e.episodio, sourceItemId: e.key }, e))) : []
    readonly property var temporadas: { const r = []; for (const e of episodios) if (r.indexOf(e.season) < 0) r.push(e.season); return r; }
    readonly property var deTemporada: episodios.filter((e) => e.season === temporadas[temporada])
    readonly property var visto: f
    /** Qué toca ver: la regla es la misma de iPad y TV. Un episodio que apenas se abrió no cuenta: si no, se saltaría al que sigue. */
    readonly property var toca: tipo === "s" && episodios.length ? V.Vod.continueEpisode(episodios, (a) => a.fecha && (a.visto || V.Vod.resumeFrom(a.pos, a.dur) !== null) ? { position: a.pos || 0, duration: a.dur || 0, completed: !!a.visto, updated: a.fecha } : undefined) : null
    readonly property var desde: V.Vod.resumeFrom(visto.pos, visto.dur)
    readonly property int versionPuesta: Math.max(0, (f.versiones || []).findIndex((v) => v.id === f.version))
    readonly property bool enLista: !!f.favorita
    readonly property var botones: {
        const r = [];
        if (tipo === "m") {
            r.push({ icono: "play", texto: desde ? "Continuar en " + V.Vod.clock(desde) : "Ver", hace: "ver" });
            if (desde) r.push({ icono: "restart", texto: "Desde el inicio", hace: "inicio" });
            const v = f.versiones || [];
            if (v.length > 1) r.push({ icono: "settings", texto: "Versión: " + v[versionPuesta].label, hace: "version" });
            r.push({ icono: "check", texto: visto.visto ? "Ya la vi" : "Marcar como vista", hace: "visto", puesto: !!visto.visto });
        } else if (toca) r.push({ icono: "play", texto: (toca.resume ? "Continuar " : "Ver ") + V.Vod.episodeLabel(toca.episode), hace: "ver" });
        if (!f.plugin) r.push({ icono: "star", texto: enLista ? "En mi lista" : "Mi lista", hace: "lista", puesto: enLista });
        return r;
    }
    signal salir()
    /** pelicula: {clave, tipo, id, direccion, titulo, sub, desde, …}; lista: los episodios que siguen. */
    signal reproducir(var pelicula, var lista, int cual)
    color: "#0A0B0D"

    function abrir(tipo_, titulo) {
        tipo = tipo_; t = titulo; f = {}; cargando = true; zona = "botones"; boton = 0; temporada = 0; episodio = 0;
        leer(true);
    }
    /** `parar`: ponerse en el episodio que toca. Al regresar de ver algo se vuelve a leer, sin moverse. */
    function leer(parar) {
        const k = t.id;
        cerebro.pedir("ficha", [k], (r) => { if (k !== p.t.id) return; p.cargando = false; p.f = r; if (parar && p.toca) p.irAEpisodio(p.toca.episode.key); }, (e) => { if (k === p.t.id) { p.cargando = false; p.f = { error: e }; } });
    }
    function irAEpisodio(id) {
        const e = episodios.find((x) => x.key === id);
        if (!e) return;
        temporada = Math.max(0, temporadas.indexOf(e.season));
        episodio = Math.max(0, deTemporada.findIndex((x) => x.key === id));
    }
    function dato(e) {
        return { clave: e.key, tipo: "e", serie: t.id, titulo: t.titulo, sub: V.Vod.episodeLabel(e) + (e.titulo && e.titulo !== t.titulo ? " · " + e.titulo : ""), poster: f.poster || t.poster || "", direccion: e.direccion, dur: e.duracion || e.dur || 0, desde: V.Vod.resumeFrom(e.pos, e.dur) || 0 };
    }
    function verEpisodio(e) { reproducir(dato(e), episodios.map(dato), episodios.findIndex((x) => x.key === e.key)); }
    function marcar(e) { cerebro.pedir("marcarVisto", [e.key, "episode", !e.visto, { title: t.titulo, parentKey: t.id, subtitle: dato(e).sub, poster: dato(e).poster, temporada: e.season, episodio: e.episode }], () => { p.leer(false); p.cambio(); }); }
    function tocar(h) {
        if (h === "lista") return cerebro.pedir("miLista", [clave, !enLista], () => { p.leer(false); p.cambio(); });
        if (h === "version") return cerebro.pedir("elegirVersion", [clave, f.versiones[(versionPuesta + 1) % f.versiones.length].id], () => p.leer(false));
        if (h === "visto") return cerebro.pedir("marcarVisto", [clave, "movie", !visto.visto, { title: t.titulo, poster: f.poster || "" }], () => { p.leer(false); p.cambio(); });
        if (tipo === "s") return verEpisodio(toca.episode);
        if (f.direccion) reproducir({ clave: clave, tipo: "m", titulo: t.titulo, sub: "", poster: f.poster || t.poster || "", direccion: f.direccion, dur: f.duracion || f.dur || 0, desde: h === "inicio" ? 0 : desde || 0 }, [], 0);
    }
    function accion(a) {
        if (a === "atras") return salir();
        if (zona === "botones") {
            if (a === "izquierda") boton = Math.max(0, boton - 1); else if (a === "derecha") boton = Math.min(botones.length - 1, boton + 1);
            else if (a === "ok") { if (botones[boton]) tocar(botones[boton].hace); }
            else if (a === "abajo" && episodios.length) zona = temporadas.length > 1 ? "temporadas" : "episodios";
        } else if (zona === "temporadas") {
            if (a === "izquierda" || a === "derecha") { temporada = Math.max(0, Math.min(temporadas.length - 1, temporada + (a === "derecha" ? 1 : -1))); episodio = 0; }
            else if (a === "arriba") zona = "botones"; else if (a === "abajo" || a === "ok") zona = "episodios";
        } else {
            if (a === "arriba") { if (episodio > 0) episodio--; else zona = temporadas.length > 1 ? "temporadas" : "botones"; }
            else if (a === "abajo") episodio = Math.min(deTemporada.length - 1, episodio + 1);
            else if (a === "canalmas") episodio = Math.max(0, episodio - 5); else if (a === "canalmenos") episodio = Math.min(deTemporada.length - 1, episodio + 5);
            else if (a === "ok") verEpisodio(deTemporada[episodio]); else if (a === "opciones") marcar(deTemporada[episodio]);
        }
    }
    onBotonesChanged: if (boton >= botones.length) boton = Math.max(0, botones.length - 1)

    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} } // lo de atrás no recibe clics
    Image { id: fondo; anchors.fill: parent; source: p.f.fondo || ""; asynchronous: true; fillMode: Image.PreserveAspectCrop; opacity: status === Image.Ready ? 0.45 : 0; Behavior on opacity { NumberAnimation { duration: 250 } } }
    Rectangle { anchors.fill: parent; visible: fondo.opacity > 0; gradient: Gradient { orientation: Gradient.Horizontal; GradientStop { position: 0; color: "#F20A0B0D" } GradientStop { position: 0.6; color: "#A60A0B0D" } GradientStop { position: 1; color: "#590A0B0D" } } }
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.salir() }
    Cartel { id: cartel; x: 104; y: 64; width: p.tipo === "m" ? 270 : 170; height: width * 1.5; t: ({ titulo: p.t.titulo, poster: p.t.poster || p.f.poster || "" }); conTexto: false }
    Column {
        id: textos
        x: cartel.x + cartel.width + 40; y: 64; width: Math.min(860, parent.width - x - 48); spacing: 12
        Letra { width: parent.width; font.pixelSize: 32; font.weight: Font.Bold; wrapMode: Text.Wrap; maximumLineCount: 2; text: p.t.titulo || "" }
        Letra { width: parent.width; visible: text !== ""; color: tema.acento; font.weight: Font.DemiBold
            text: [p.f.anio || p.t.anio || "", V.Vod.humanDuration(p.f.duracion) || "", p.temporadas.length ? (p.temporadas.length === 1 ? "1 temporada" : p.temporadas.length + " temporadas") : "", (p.f.generos || []).slice(0, 3).join(", "), V.Vod.cleanRating(String(p.f.calificacion || p.t.calificacion || "")) ? "★ " + V.Vod.cleanRating(String(p.f.calificacion || p.t.calificacion)) : ""].filter((x) => x).join("   ·   ") }
        Letra { width: parent.width; visible: text !== ""; wrapMode: Text.Wrap; lineHeight: 1.2; maximumLineCount: p.tipo === "m" ? 7 : 3; color: "#D3D6DB"; text: p.f.sinopsis || "" }
        Letra { width: parent.width; visible: p.tipo === "m" && text !== ""; font.pixelSize: 14; color: "#A4AAB4"; wrapMode: Text.Wrap; maximumLineCount: 2; text: [(p.f.reparto || []).length ? "Con " + p.f.reparto.slice(0, 6).join(", ") : "", p.f.director ? "Dirige " + p.f.director : ""].filter((x) => x).join("   ·   ") }
        Letra { width: parent.width; visible: p.cargando || !!p.f.error; color: p.f.error ? "#FBBF24" : "#A4AAB4"; text: p.f.error || "Abriendo la ficha…" }
        Row {
            spacing: 12; topPadding: 4
            Repeater {
                model: p.cargando ? [] : p.botones
                Boton {
                    required property var modelData
                    required property int index
                    icono: modelData.icono; texto: modelData.texto; marcado: control.conMouse ? index === 0 : p.zona === "botones" && index === p.boton
                    puesto: !!modelData.puesto
                    onTocado: { p.zona = "botones"; p.boton = index; p.tocar(modelData.hace); }
                }
            }
        }
    }
    // ---------- Episodios ----------
    ListView {
        id: tiras
        visible: p.temporadas.length > 1
        x: textos.x; y: Math.max(textos.y + textos.height + 22, 0); width: parent.width - x - 48; height: 44
        orientation: ListView.Horizontal; spacing: 8; model: p.temporadas; currentIndex: p.temporada; highlightMoveDuration: 100; boundsBehavior: Flickable.StopAtBounds
        delegate: Rectangle {
            required property var modelData
            required property int index
            readonly property bool actual: index === p.temporada
            width: tt.implicitWidth + 32; height: 40; radius: 20
            readonly property bool foco: actual && p.zona === "temporadas" && !control.conMouse
            color: foco ? tema.acento : actual ? "#343943" : rt.containsMouse ? "#252930" : "#14161A"
            Letra { id: tt; anchors.centerIn: parent; font.pixelSize: 15; font.weight: Font.DemiBold; text: modelData === 0 ? "Especiales" : "Temporada " + modelData; color: parent.foco ? "#0A0B0D" : "#F4F5F7" }
            MouseArea { id: rt; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { p.zona = "temporadas"; p.temporada = index; p.episodio = 0; } }
        }
    }
    ListView {
        id: eps
        visible: p.episodios.length > 0
        x: textos.x; y: tiras.visible ? tiras.y + 56 : tiras.y; width: Math.min(980, parent.width - x - 48); height: parent.height - y - 20
        clip: true; spacing: 4; model: p.deTemporada; currentIndex: p.episodio; highlightMoveDuration: 100
        highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange; preferredHighlightBegin: 0; preferredHighlightEnd: height * 0.75; boundsBehavior: Flickable.StopAtBounds
        delegate: Rectangle {
            id: ep
            required property var modelData
            required property int index
            readonly property bool actual: control.conMouse ? re.containsMouse : p.zona === "episodios" && index === p.episodio
            readonly property var a: modelData
            width: eps.width; height: (actual || control.conMouse) && modelData.sinopsis ? 92 : 60; // con el mouse no crece al pasar: brincaría la lista
             radius: 14
            color: actual ? "#252930" : "#8014161A"; border { width: actual && !control.conMouse ? 2 : 0; color: tema.acento }
            Letra { x: 18; y: 19; width: 34; color: "#6C727C"; text: ep.modelData.episode }
            Letra { x: 56; y: 19; width: parent.width - 220; font.weight: Font.DemiBold; color: ep.a.visto ? "#A4AAB4" : "#F4F5F7"; text: ep.modelData.titulo || "Episodio " + ep.modelData.episode }
            Letra { visible: ep.height > 60 && !!ep.modelData.sinopsis; x: 56; y: 46; width: parent.width - 90; font.pixelSize: 13; color: "#A4AAB4"; wrapMode: Text.Wrap; maximumLineCount: 2; text: ep.modelData.sinopsis || "" }
            Letra { anchors { right: parent.right; rightMargin: 18 } y: 21; font.pixelSize: 13; color: ep.a.visto ? tema.acento : "#A4AAB4"; text: ep.a.visto ? "Visto" : V.Vod.humanDuration(ep.modelData.duracion || ep.a.dur) || "" }
            Rectangle { visible: !ep.a.visto && ep.a.dur > 0 && ep.a.pos >= 30; x: 56; y: 50; width: 180; height: 3; radius: 2; color: "#343943"; Rectangle { height: 3; radius: 2; color: tema.acento; width: parent.visible ? parent.width * ep.a.pos / ep.a.dur : 0 } }
            MouseArea { id: re; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { p.zona = "episodios"; p.episodio = ep.index; p.verEpisodio(ep.modelData); } }
            Boton { id: bv; property bool sobre: false; visible: control.conMouse && (re.containsMouse || sobre); chico: true; anchors { right: parent.right; rightMargin: 110; verticalCenter: parent.verticalCenter } icono: "check"; puesto: !!ep.a.visto; ayuda: ep.a.visto ? "Marcar como no visto" : "Marcar como visto"; HoverHandler { onHoveredChanged: bv.sobre = hovered } onTocado: p.marcar(ep.modelData) }
        }
    }
    Barra { de: eps }
}
