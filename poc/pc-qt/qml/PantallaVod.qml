import QtQuick
import "../gen/vod.js" as V
// Películas o series: categorías a la izquierda y carteles a la derecha. "Inicio" son filas (continuar viendo, mi lista…).
Item {
    id: p
    property string tipo: "m" // m = películas · s = series
    property bool activa: true
    readonly property var cat: tipo === "m" ? cerebro.peliculas : cerebro.series
    readonly property string fuente: cerebro.claveFuente
    property string zona: "categorias" // categorias · texto (buscar) · contenido
    property int categoria: 0
    property int fila: 0        // en Inicio: cuál fila; en la cuadrícula no se usa
    property var columnas: ({}) // en Inicio: en qué cartel iba cada fila
    readonly property int fijas: 3
    readonly property int totalCategorias: fijas + cat.categorias.cuantos
    readonly property var filas: {
        avance.version; cat.version; cat.versionInicio;
        if (!visible) return [];
        return [
            { titulo: "Continuar viendo", lista: avance.continuar(fuente, tipo, 20).map((x) => tipo === "m" ? x : Object.assign({}, x, { id: x.serie, ext: x.extSerie || "", titulo: x.tituloSerie || x.titulo })) },
            { titulo: "Mi lista", lista: avance.laLista(fuente, tipo) },
            { titulo: "Agregadas recientemente", lista: cat.mejores("agregado", 30) },
            { titulo: "Mejor calificadas", lista: cat.mejores("calificacion", 30) }
        ].filter((f) => f.lista.length);
    }
    property var miLista: []
    signal abrir(var titulo)
    signal salir()

    function nombreCategoria(i) { return i === 0 ? "Inicio" : i === 1 ? "Buscar" : i === 2 ? "Mi lista" : ""; }
    function entrar(t) { if (t !== tipo) { tipo = t; reiniciar(); } if (!cat.total) cerebro.cargarVod(); else cerebro.cargarVod(false); }
    function reiniciar() { categoria = 0; fila = 0; columnas = {}; zona = "categorias"; buscador.text = ""; soltarTexto(); mostrar(); }
    function soltarTexto() { buscador.focus = false; }
    function mostrar() {
        if (categoria === 1) cat.buscar(buscador.text);
        else if (categoria >= fijas) cat.abrirCategoria(categoria - fijas);
        rejilla.currentIndex = 0; rejilla.positionViewAtBeginning();
        inicio.positionViewAtBeginning();
    }
    function irCategoria(i) { categoria = Math.max(0, Math.min(totalCategorias - 1, i)); espera.restart(); }
    // Al recorrer categorías con el botón apretado no se arma cada cuadrícula: solo donde se detiene.
    Timer { id: espera; interval: p.cat.porPaginas ? (p.categoria === 1 ? 600 : 300) : 120; onTriggered: p.mostrar() }
    Connections { target: p.cat; function onLlego() { if (p.visible) p.mostrar(); } }

    readonly property bool enFilas: categoria === 0
    readonly property int cuantosAqui: categoria === 2 ? (avance.version, avance.laLista(fuente, tipo).length) : cat.cuantos
    function columna(f) { return Math.min(columnas[f] || 0, Math.max(0, (filas[f] ? filas[f].lista.length : 1) - 1)); }
    function ponerColumna(f, c) { const x = Object.assign({}, columnas); x[f] = c; columnas = x; }
    function alContenido() {
        if (espera.running) { espera.stop(); mostrar(); }
        if (categoria === 1) { zona = "texto"; buscador.forceActiveFocus(); }
        else if (enFilas ? filas.length : cuantosAqui) { fila = Math.min(fila, Math.max(0, filas.length - 1)); zona = "contenido"; }
    }
    function accion(a) {
        if (zona === "categorias") {
            if (a === "arriba") irCategoria(categoria - 1); else if (a === "abajo") irCategoria(categoria + 1);
            else if (a === "canalmas") irCategoria(categoria - 8); else if (a === "canalmenos") irCategoria(categoria + 8);
            else if (a === "ok" || a === "derecha") alContenido();
            else if (a === "izquierda" || a === "atras") salir();
            return;
        }
        if (zona === "texto") {
            if (a === "abajo" || a === "ok") { if (cat.cuantos) { soltarTexto(); zona = "contenido"; } }
            else if (a === "atras" || a === "arriba") { soltarTexto(); zona = "categorias"; }
            return;
        }
        if (a === "atras") { zona = "categorias"; return; }
        if (enFilas) {
            const c = columna(fila), n = filas[fila] ? filas[fila].lista.length : 0;
            if (a === "arriba") fila = Math.max(0, fila - 1); else if (a === "abajo") fila = Math.min(filas.length - 1, fila + 1);
            else if (a === "derecha") ponerColumna(fila, Math.min(n - 1, c + 1));
            else if (a === "izquierda") { if (c > 0) ponerColumna(fila, c - 1); else zona = "categorias"; }
            else if (a === "ok" && n) abrir(filas[fila].lista[c]);
            return;
        }
        const i = rejilla.currentIndex, k = rejilla.porFila, n = rejilla.count;
        if (a === "arriba") { if (i >= k) rejilla.currentIndex = i - k; else if (categoria === 1) { zona = "texto"; buscador.forceActiveFocus(); } }
        else if (a === "abajo") { if (Math.floor(i / k) < Math.floor((n - 1) / k)) rejilla.currentIndex = Math.min(n - 1, i + k); }
        else if (a === "canalmas") rejilla.currentIndex = Math.max(i % k, i - 2 * k); else if (a === "canalmenos") rejilla.currentIndex = Math.min(n - 1, i + 2 * k);
        else if (a === "derecha") rejilla.currentIndex = Math.min(n - 1, i + 1);
        else if (a === "izquierda") { if (i % k) rejilla.currentIndex = i - 1; else zona = "categorias"; }
        else if (a === "ok") elegir(i);
    }
    function elegir(i) { const t = categoria === 2 ? avance.laLista(fuente, tipo)[i] : cat.en(i); if (t && t.id) abrir(t); }
    function clave(t) { return fuente + ":" + tipo + ":" + t.id; }
    /** Cuánto lleva visto: en series, el del último episodio (viene en la propia fila de "Continuar viendo"). */
    function parte(t) { if (t.dur > 0) return t.visto ? 0 : t.pos / t.dur; if (tipo !== "m") return 0; const a = avance.de(clave(t)); return a.dur > 0 && !a.visto ? a.pos / a.dur : 0; }

    // ---------- Categorías ----------
    Rectangle {
        id: izquierda
        width: 290; height: parent.height; radius: 20; color: "#14161A"
        Letra { x: 24; y: 20; font.pixelSize: 22; font.weight: Font.Bold; text: p.tipo === "m" ? "Películas" : "Series" }
        Barra { de: listaCategorias }
        ListView {
            id: listaCategorias
            anchors { fill: parent; topMargin: 62; margins: 12 }
            clip: true; reuseItems: true; spacing: 2
            model: p.totalCategorias
            currentIndex: p.categoria; highlightMoveDuration: 90; highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange
            preferredHighlightBegin: height * 0.25; preferredHighlightEnd: height * 0.75; boundsBehavior: Flickable.StopAtBounds
            delegate: Rectangle {
                id: f
                required property int index
                readonly property bool actual: index === p.categoria
                readonly property var g: { p.cat.version; return index < p.fijas ? null : p.cat.categorias.en(index - p.fijas); }
                width: ListView.view.width; height: 48; radius: 13
                color: rc.containsMouse ? "#2B3038" : actual ? (p.activa && p.zona === "categorias" ? "#252930" : "#1C1F24") : "transparent"
                border { width: actual && p.activa && p.zona === "categorias" && !control.conMouse ? 2 : 0; color: "#D7F36A" }
                Letra { x: 14; width: parent.width - 28 - n.width; anchors.verticalCenter: parent.verticalCenter; font.pixelSize: 15; font.weight: f.actual ? Font.DemiBold : Font.Normal; text: f.g ? f.g.nombre : p.nombreCategoria(f.index) }
                Letra { id: n; anchors { right: parent.right; rightMargin: 12; verticalCenter: parent.verticalCenter } font.pixelSize: 13; color: "#6C727C"; text: f.g && f.g.canales ? Number(f.g.canales).toLocaleString(Qt.locale("es_MX"), "f", 0) : "" }
                MouseArea { id: rc; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { p.soltarTexto(); p.categoria = f.index; p.mostrar(); p.zona = "categorias"; p.alContenido(); } }
            }
        }
    }

    // ---------- Carteles ----------
    Item {
        id: derecha
        anchors { left: izquierda.right; leftMargin: 24; right: parent.right; top: parent.top; bottom: parent.bottom }
        clip: true
        ListView { // Inicio
            id: inicio
            anchors { fill: parent; leftMargin: 4 }
            visible: p.enFilas
            model: p.filas
            currentIndex: p.fila; highlightMoveDuration: 160; highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange; preferredHighlightBegin: 0; preferredHighlightEnd: 340
            boundsBehavior: Flickable.StopAtBounds
            delegate: Item {
                id: ff
                required property var modelData
                required property int index
                width: inicio.width; height: 334
                Letra { y: 10; font.pixelSize: 20; font.weight: Font.Bold; text: ff.modelData.titulo }
                HoverHandler { id: enFila }
                ListView {
                    id: tira
                    y: 50; width: parent.width; height: 284
                    orientation: ListView.Horizontal; spacing: 16; leftMargin: 4; rightMargin: 4
                    model: ff.modelData.lista
                    currentIndex: p.columna(ff.index); highlightMoveDuration: 120; highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange; preferredHighlightBegin: 4; preferredHighlightEnd: width - 160
                    boundsBehavior: Flickable.StopAtBounds
                    delegate: Cartel {
                        required property var modelData
                        required property int index
                        y: 4; width: 150; height: 275
                        t: modelData; avanzado: p.parte(modelData)
                        marcado: p.activa && p.zona === "contenido" && p.fila === ff.index && p.columna(ff.index) === index
                        onTocado: { p.zona = "contenido"; p.fila = ff.index; p.ponerColumna(ff.index, index); p.abrir(modelData); }
                    }
                }
                // Con el mouse: flechas para recorrer la fila.
                NumberAnimation { id: corre; target: tira; property: "contentX"; duration: 260; easing.type: Easing.OutCubic }
                function correr(d) { const tope = tira.originX + tira.contentWidth - tira.width + 4; corre.to = Math.max(tira.originX - 4, Math.min(tope, tira.contentX + d * tira.width * 0.8)); corre.restart(); }
                Boton { visible: control.conMouse && enFila.hovered && !tira.atXBeginning; x: 8; y: 140; icono: "back"; onTocado: ff.correr(-1) }
                Boton { visible: control.conMouse && enFila.hovered && !tira.atXEnd; x: parent.width - 62; y: 140; icono: "chevron"; onTocado: ff.correr(1) }
            }
        }
        Rectangle {
            visible: p.categoria === 1
            x: 4; y: 6; width: Math.min(620, parent.width - 8); height: 54; radius: 27; color: "#14161A"
            border { width: buscador.activeFocus ? 2 : 0; color: "#D7F36A" }
            Icono { x: 20; anchors.verticalCenter: parent.verticalCenter; nombre: "search"; lado: 20; color: "#A4AAB4" }
            Letra { x: 54; anchors.verticalCenter: parent.verticalCenter; visible: !buscador.text; color: "#6C727C"; text: p.tipo === "m" ? "Buscar una película" : "Buscar una serie" }
            TextInput {
                id: buscador
                x: 54; width: parent.width - 74; anchors.verticalCenter: parent.verticalCenter
                color: "#F4F5F7"; font.family: "Manrope"; font.pixelSize: 18; clip: true; selectByMouse: true
                onTextChanged: if (p.categoria === 1) espera.restart()
            }
            MouseArea { anchors.fill: parent; enabled: !buscador.activeFocus; cursorShape: Qt.IBeamCursor; onClicked: { p.zona = "texto"; buscador.forceActiveFocus(); } }
        }
        GridView {
            id: rejilla
            readonly property int porFila: Math.max(1, Math.floor(width / 170))
            anchors { fill: parent; topMargin: p.categoria === 1 ? 76 : 0 }
            visible: !p.enFilas
            clip: true; reuseItems: true
            cellWidth: width / porFila; cellHeight: (cellWidth - 18) * 1.5 + 68
            model: !visible || !p.visible ? null : p.categoria === 2 ? (avance.version, avance.laLista(p.fuente, p.tipo)) : p.cat
            // Los portales dan el catálogo de a poquito: se pide más antes de llegar al final.
            onContentYChanged: revisar(); onContentHeightChanged: revisar(); onHeightChanged: revisar()
            function revisar() { if (visible && p.cat.porPaginas && p.categoria !== 2 && contentHeight - contentY + originY < height * 2) p.cat.mas(); }
            Connections { target: p.cat; function onCambio() { Qt.callLater(rejilla.revisar); } }
            highlightMoveDuration: 120; highlightRangeMode: control.conMouse ? GridView.NoHighlightRange : GridView.ApplyRange; preferredHighlightBegin: 0; preferredHighlightEnd: height
            boundsBehavior: Flickable.StopAtBounds
            delegate: Item {
                id: celda
                required property int index
                required property var model
                readonly property var dato: (p.categoria === 2 ? model.modelData : model.titulo) || ({})
                width: rejilla.cellWidth; height: rejilla.cellHeight
                Cartel {
                    x: 6; y: 6; width: parent.width - 18; height: parent.height - 12
                    t: celda.dato
                    avanzado: { avance.version; return p.parte(celda.dato); }
                    visto: { avance.version; return p.tipo === "m" && !!avance.de(p.clave(celda.dato)).visto; }
                    marcado: p.activa && p.zona === "contenido" && celda.index === rejilla.currentIndex
                    onTocado: { p.soltarTexto(); p.zona = "contenido"; rejilla.currentIndex = celda.index; p.elegir(celda.index); }
                }
            }
        }
        Barra { de: rejilla; paso: rejilla.cellHeight; anchors.rightMargin: 0 }
        Barra { de: inicio; paso: 334; anchors.rightMargin: 0 }
        Rectangle {
            visible: !p.enFilas && p.categoria !== 2 && p.cuantosAqui > 0 && (p.cat.pidiendo || p.cat.error !== "") && rejilla.atYEnd
            anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 16 }
            width: trae.implicitWidth + 40; height: 42; radius: 21; color: "#F2252930"
            Letra { id: trae; anchors.centerIn: parent; font.pixelSize: 14; text: p.cat.error !== "" ? p.cat.error + " Clic para intentar otra vez." : "Trayendo más…" }
            MouseArea { anchors.fill: parent; enabled: p.cat.error !== ""; cursorShape: Qt.PointingHandCursor; onClicked: p.cat.mas(true) }
        }
        Letra {
            anchors.centerIn: parent; width: Math.min(implicitWidth, parent.width - 40); wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"
            visible: p.enFilas ? !p.filas.length : !p.cuantosAqui
            text: !p.cat.total ? (cerebro.mensajeVod || (cerebro.grupos.cuantos ? "Tu lista no trae " + (p.tipo === "m" ? "películas." : "series.") : "Primero agrega tu lista."))
                : !p.enFilas && p.categoria !== 2 && p.cat.pidiendo ? "Preguntando al portal…" : !p.enFilas && p.categoria !== 2 && p.cat.error !== "" ? p.cat.error
                : p.categoria === 1 ? (buscador.text.length > (p.cat.porPaginas ? 1 : 0) ? "No encontré nada con ese nombre." : "Escribe parte del nombre.") : p.categoria === 2 ? "Aquí sale lo que agregues con «Mi lista»." : p.enFilas ? "Elige una categoría a la izquierda." : "Esta categoría está vacía."
        }
    }
}
