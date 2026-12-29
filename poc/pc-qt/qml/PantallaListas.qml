import QtQuick
// Todas las listas: agregar, abrir, actualizar, editar, sus opciones, el orden y borrar.
Rectangle {
    id: p
    property var listas: []
    property string abierta
    property var progreso: ({}) // id → mensaje de la que se está actualizando
    property int fila: 0
    property int columna: 0
    property var enOpciones: null // la lista cuyas opciones se están viendo
    signal salir()
    signal agregar()
    signal editar(string id)
    signal abrir(string id)
    signal cambio(var listas) // el cerebro contestó cómo quedaron
    signal borrar(var lista)
    signal importar()
    signal exportar(string para)
    color: "#0A0B0D"
    readonly property var tipos: ({ xtream: "Xtream", m3u: "Lista M3U", stalker: "Portal Stalker", jellyfin: "Jellyfin" })
    readonly property var arriba: [{ texto: "Agregar lista", icono: "plus", hace: () => p.agregar() }, { texto: "Importar respaldo", icono: "descarga", hace: () => p.importar() }, { texto: "Exportar", icono: "expand", hace: () => p.exportar("") }, { texto: "Exportar para la TV", icono: "expand", hace: () => p.exportar("tv") }]
    function botonesDe(l) {
        return [
            { texto: l.id === abierta ? "Abierta" : "Abrir", icono: l.id === abierta ? "check" : "play", hace: () => { if (l.activa) p.abrir(l.id); } },
            { icono: "restart", ayuda: "Actualizar", hace: () => cerebro.pedir("actualizar", [l.id]) }, { icono: "editar", ayuda: "Editar", hace: () => p.editar(l.id) }, { icono: "settings", ayuda: "Opciones", hace: () => { p.enOpciones = l; op.alInicio(); } },
            { icono: "arriba", ayuda: "Subir", hace: () => p.correr(l, -1) }, { icono: "abajo", ayuda: "Bajar", hace: () => p.correr(l, 1) }, { icono: "basura", ayuda: "Eliminar", peligro: true, hace: () => p.borrar(l) }];
    }
    function correr(l, d) { const ids = listas.map((x) => x.id), i = ids.indexOf(l.id), a = i + d; if (a < 0 || a >= ids.length) return; ids.splice(a, 0, ids.splice(i, 1)[0]); fila = a + 1; cerebro.pedir("ordenarListas", [ids], (r) => p.cambio(r)); }
    function hace(ms) { if (!ms) return "nunca"; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "hace un momento" : m < 60 ? "hace " + m + " min" : m < 1440 ? "hace " + Math.round(m / 60) + " h" : "hace " + Math.round(m / 1440) + (m < 2160 ? " día" : " días"); }
    function num(n) { return Number(n).toLocaleString(Qt.locale("es_MX"), "f", 0); }
    function cuantas(n, una, varias) { return num(n) + " " + (n === 1 ? una : varias); }
    function resumen(l) {
        const c = l.cuentas; if (!c) return l.error || "Todavía no se ha descargado.";
        if (l.tipo === "jellyfin") return [cuantas(c.movies || 0, "película", "películas"), cuantas(c.series || 0, "serie", "series"), l.comparte ? "comparte lo visto" : "", "actualizada " + hace(l.cuando)].filter((x) => x).join("  ·  ");
        return [num(c.channels) + " canales en " + num(c.groups) + " grupos", c.epgChannels ? "guía en " + num(c.epgChannels) : "", c.movies ? cuantas(c.movies, "película", "películas") : "", c.series ? cuantas(c.series, "serie", "series") : "", "actualizada " + hace(l.cuando)].filter((x) => x).join("  ·  ");
    }
    function alCambiar(a, o) { cerebro.pedir("ajustarLista", [enOpciones.id, a, o], (r) => { p.cambio(r); p.enOpciones = r.listas.find((x) => x.id === p.enOpciones.id) || null; }); }
    onVisibleChanged: if (!visible) enOpciones = null; else { fila = listas.length ? 1 + Math.max(0, listas.findIndex((l) => l.id === abierta)) : 0; columna = 0; }
    function accion(a) {
        if (enOpciones) return op.accion(a);
        const n = fila === 0 ? arriba.length : 7;
        if (a === "atras") salir(); else if (a === "arriba") { fila = Math.max(0, fila - 1); columna = Math.min(columna, fila === 0 ? arriba.length - 1 : 6); } else if (a === "abajo") { fila = Math.min(listas.length, fila + 1); }
        else if (a === "izquierda") { if (columna > 0) columna--; else salir(); } else if (a === "derecha") columna = Math.min(n - 1, columna + 1);
        else if (a === "ok") (fila === 0 ? arriba : botonesDe(listas[fila - 1]))[columna].hace();
    }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} }
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.enOpciones ? p.enOpciones = null : p.salir() }
    Letra { x: 96; y: 30; font.pixelSize: 30; font.weight: Font.Bold; text: p.enOpciones ? "Opciones de " + p.enOpciones.nombre : "Mis listas" }
    Flow {
        visible: !p.enOpciones
        x: 96; y: 88; width: parent.width - 144; spacing: 10
        Repeater { model: p.arriba; Boton { required property var modelData; required property int index; icono: modelData.icono; texto: modelData.texto; marcado: control.conMouse ? index === 0 : p.fila === 0 && p.columna === index; onTocado: modelData.hace() } }
    }
    Letra { visible: !p.enOpciones && p.listas.length === 0; anchors.centerIn: parent; width: 520; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"; text: "Agrega tu lista, o importa el respaldo de tu T-Max de iPad, Android, TV o PC: trae tus listas, favoritos, grupos y canales ya acomodados." }
    ListView {
        id: v
        visible: !p.enOpciones
        x: 96; y: 152; width: parent.width - 144; height: parent.height - y - 24
        clip: true; spacing: 10; model: p.listas; currentIndex: Math.max(0, p.fila - 1); boundsBehavior: Flickable.StopAtBounds
        delegate: Rectangle {
            id: f
            required property var modelData
            required property int index
            readonly property string va: p.progreso[modelData.id] || ""
            width: v.width; height: 118; radius: 18; color: "#14161A"; border { width: modelData.id === p.abierta ? 2 : 0; color: "#5B6B1E" }
            Letra { id: nm; x: 22; y: 16; width: parent.width - 220; font.pixelSize: 19; font.weight: Font.Bold; opacity: f.modelData.activa ? 1 : 0.5; text: f.modelData.nombre }
            Letra { x: 22; y: 44; width: parent.width - 44; font.pixelSize: 13; color: "#A4AAB4"; text: p.tipos[f.modelData.tipo] + "  ·  " + (f.modelData.activa ? p.resumen(f.modelData) : "apagada") }
            Letra { visible: text !== ""; x: 22; y: 62; width: parent.width - 44; font.pixelSize: 13; color: f.va ? tema.acento : "#FBBF24"; text: f.va || (f.modelData.actualizando ? "Esperando su turno…" : f.modelData.resultado === "ok" ? "" : f.modelData.error || "") }
            Row {
                x: 18; y: 82; spacing: 6; height: 30
                Repeater {
                    model: p.botonesDe(f.modelData)
                    Rectangle {
                        id: bt
                        required property var modelData
                        required property int index
                        readonly property bool foco: !control.conMouse && p.fila === f.index + 1 && p.columna === index
                        width: modelData.texto ? tx.implicitWidth + 46 : 40; height: 28; radius: 14; color: foco ? tema.acento : rb.containsMouse ? "#454B57" : "#252930"
                        Icono { x: modelData.texto ? 12 : 12; anchors.verticalCenter: parent.verticalCenter; nombre: modelData.icono; lado: 16; color: bt.foco ? "#0A0B0D" : modelData.peligro ? "#FF8A8A" : "#F4F5F7" }
                        Letra { id: tx; visible: !!modelData.texto; x: 34; anchors.verticalCenter: parent.verticalCenter; font.pixelSize: 13; font.weight: Font.DemiBold; text: modelData.texto || ""; color: bt.foco ? "#0A0B0D" : "#F4F5F7" }
                        MouseArea { id: rb; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: modelData.hace() }
                    }
                }
            }
            // Con el control no hay dónde dejar el mouse: aquí se dice qué hace el botón marcado.
            Letra { visible: !control.conMouse && p.fila === f.index + 1 && p.columna > 0; anchors { right: parent.right; rightMargin: 22 } y: 87; font.pixelSize: 13; color: tema.acento; text: (p.botonesDe(f.modelData)[p.columna] || { ayuda: "" }).ayuda || "" }
        }
    }
    Barra { de: v }
    Opciones {
        id: op
        visible: !!p.enOpciones
        x: 96; y: 96; width: Math.min(980, parent.width - 144); height: parent.height - y - 24
        onSalir: p.enOpciones = null
        readonly property var si: [{ v: true, t: "Sí" }, { v: false, t: "No" }]
        filas: {
            const l = p.enOpciones; if (!l) return [];
            const a = l.ajustes, x = l.opciones, jf = l.tipo === "jellyfin";
            return [
                { texto: "Lista encendida", sub: "Apagada no se ve, pero no se borra nada.", opciones: si, valor: l.activa, al: (v) => cerebro.pedir("activarLista", [l.id, v], (r) => { p.cambio(r); p.enOpciones = r.listas.find((y) => y.id === l.id); }) },
                { texto: "Actualizar sola", sub: "Al abrir T-Max, si ya pasó ese tiempo.", opciones: [{ v: 0, t: "Nunca" }, { v: 6, t: "6 h" }, { v: 12, t: "12 h" }, { v: 24, t: "Cada día" }, { v: 72, t: "3 días" }], valor: a.autoRefreshHours, al: (v) => p.alCambiar({ autoRefreshHours: v }, null) },
                { texto: "Actualizar siempre al abrir", opciones: si, valor: x.onStart, al: (v) => p.alCambiar(null, { onStart: v }) },
                jf && { texto: "Compartir lo visto con Jellyfin", sub: "Lo que veas, dónde te quedaste y tus favoritos se mandan a tu servidor, y se traen los de tus otros aparatos. Solo con el perfil que usas ahora.", opciones: si, valor: !!l.comparte, al: (v) => cerebro.pedir("compartirLista", [l.id, v], (r) => { p.cambio(r); p.enOpciones = r.listas.find((y) => y.id === l.id); }) },
                jf && { texto: "Calidad máxima (Mbps)", sub: "Fuera de casa puedes ponerle un tope. Lo que lo pase lo convierte tu servidor; lo demás se manda tal como está.", opciones: [0, 40, 20, 10, 6, 3].map((n) => ({ v: n, t: n ? String(n) : "Original" })), valor: a.maxMbps || 0, al: (v) => p.alCambiar({ maxMbps: v }, null) },
                !jf && { texto: "Formato del canal", sub: "Prueba el otro si los canales no abren o se cortan.", opciones: [{ v: "global", t: "General" }, { v: "auto", t: "Auto" }, { v: "ts", t: "TS" }, { v: "m3u8", t: "HLS" }], valor: a.format, al: (v) => p.alCambiar({ format: v }, null) },
                !jf && { texto: "Corregir la hora de la guía", sub: "Si los programas salen antes o después de lo que son. Se aplica al actualizar la lista.", opciones: [-3, -2, -1, 0, 1, 2, 3].map((n) => ({ v: n, t: n > 0 ? "+" + n + " h" : n + " h" })), valor: a.epgOffsetHours, al: (v) => p.alCambiar({ epgOffsetHours: v }, null) },
                { texto: "Películas", opciones: si, valor: x.movies, al: (v) => p.alCambiar(null, { movies: v }) }, { texto: "Series", opciones: si, valor: x.series, al: (v) => p.alCambiar(null, { series: v }) },
                { texto: jf ? "Mostrar las bibliotecas nuevas" : "Mostrar los grupos nuevos", sub: "Si no, los que aparezcan al actualizar llegan ocultos.", opciones: si, valor: x.showNew, al: (v) => p.alCambiar(null, { showNew: v }) },
                !jf && { texto: "Programas pasados", sub: "Si el servidor los guarda.", opciones: si, valor: x.catchup, al: (v) => p.alCambiar(null, { catchup: v }) },
                { texto: "User-Agent", sub: a.userAgent || "El de siempre. Cámbialo solo si tu proveedor te pide uno.", boton: "Cambiar", al: () => p.pideAgente(a.userAgent) }
            ].filter((f) => f);
        }
    }
    signal pideAgente(string actual)
}
