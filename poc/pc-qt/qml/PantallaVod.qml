import QtQuick
import TMax 1.0
// Películas o series: categorías a la izquierda y carteles a la derecha. "Inicio" son filas (continuar viendo, mi lista…).
Item {
    id: p
    property string lista    // id de la lista abierta
    property string tipo: "m" // m = películas · s = series · p = plugins (la "lista" es plugin.<id>)
    property string nombre    // en plugins: cuál se está viendo
    property bool varios: false
    signal pideCambiar(real x, real y)
    readonly property string clase: tipo === "s" ? "series" : "movie"
    property bool activa: true
    property string zona: "categorias" // categorias · texto (buscar) · contenido
    property int categoria: 0
    property int fila: 0        // en Inicio: cuál fila; en la cuadrícula no se usa
    property var columnas: ({}) // en Inicio: en qué cartel iba cada fila
    readonly property int fijas: tipo === "p" ? 2 : 3
    property int vueltaInicio: 0
    property var cats: []
    property string modo: "provider"
    property bool apagadas: false
    property bool porPaginas: false
    property bool leyendo: false
    property string error
    property var filas: []
    property int pagina: 0
    property bool hayMas: false
    property bool pidiendo: false
    property int vuelta: 0      // lo que llegue de una categoría que ya se dejó, se ignora
    readonly property int totalCategorias: fijas + cats.length
    readonly property alias titulos: ti
    Filas { id: ti }
    signal abrir(var titulo)
    signal salir()
    signal opcionesTitulo(var t, bool deContinuar, real x, real y)
    signal opcionesCategoria(var c, real x, real y)

    function nombreCategoria(i) { return i === 0 ? "Inicio" : i === 1 ? "Buscar" : i === 2 ? "Mi lista" : ""; }
    function entrar(t) { if (t !== tipo) tipo = t; reiniciar(); }
    function reiniciar() { categoria = 0; fila = 0; columnas = {}; zona = "categorias"; buscador.text = ""; soltarTexto(); filas = []; cats = []; ti.poner([]); cargar(); mostrar(); }
    function cargar() {
        if (!lista) return;
        const l = lista, t = tipo;
        leyendo = true; error = "";
        cerebro.pedir("categorias", [lista, clase, false], (r) => { if (l !== p.lista || t !== p.tipo) return; p.leyendo = false; p.cats = r.categorias; p.modo = r.modo; p.apagadas = r.apagadas; p.porPaginas = r.porPaginas; if (p.categoria >= p.totalCategorias) p.irCategoria(0); }, (e) => { p.leyendo = false; p.error = e; });
        inicioOtraVez();
    }
    /** Después de ver algo o de tocar "Mi lista": las filas del inicio. */
    function inicioOtraVez() { 
        const l = lista, t = tipo, v = ++vueltaInicio; if (!l) return;
        const sirve = () => v === p.vueltaInicio && l === p.lista && t === p.tipo, pon = (r) => { // se sigue parado en la misma fila aunque lleguen otras arriba
            const y = inicio.contentY, c = {}, era = p.filas[p.fila] ? p.filas[p.fila].titulo : "";
            r.forEach((f, i) => { const j = p.filas.findIndex((q) => q.titulo === f.titulo); if (j >= 0 && p.columnas[j]) c[i] = p.columnas[j]; });
            const i = r.findIndex((f) => f.titulo === era);
            p.filas = r; p.columnas = c; p.fila = i >= 0 ? i : Math.min(p.fila, Math.max(0, r.length - 1)); inicio.contentY = y;
        };
        cerebro.pedir("inicioVod", [lista, clase], (r) => {
            if (!sirve()) return;
            pon(deInternet.de === l + t ? juntar(r, deInternet.filas) : r);
            cerebro.pedir("filasVod", [l, p.clase], (x) => { if (!sirve() || !x.length) return; const nuevas = JSON.stringify(x) !== JSON.stringify(deInternet.filas) || deInternet.de !== l + t; deInternet = { de: l + t, filas: x }; if (nuevas) pon(juntar(r, x)); }, () => {});
        }, (e) => { if (sirve()) p.error = e; });
    }
    property var deInternet: ({ de: "", filas: [] }) // las últimas: al volver de ver algo ya están ahí
    /** El Top 10 va después de "Continuar viendo"; las demás, al final. */
    function juntar(r, x) { const i = r.length && r[0].titulo === "Continuar viendo" ? 1 : 0; return r.slice(0, i).concat(x.filter((f) => f.top), r.slice(i), x.filter((f) => !f.top)); }
    function soltarTexto() { buscador.focus = false; }
    function mostrar() {
        vuelta++; pagina = 0; hayMas = false; pidiendo = false; error = ""; ti.poner([]);
        if (categoria === 0) inicio.positionViewAtBeginning(); else { hayMas = true; mas(); }
        rejilla.currentIndex = 0; rejilla.positionViewAtBeginning();
    }
    function mas() {
        if (pidiendo || !hayMas || !lista || categoria === 0) return;
        const v = vuelta;
        const llega = (r) => { if (v !== p.vuelta) return; p.pidiendo = false; p.pagina++; p.hayMas = r.mas && r.titulos.length > 0; if (p.pagina === 1) { ti.poner(r.titulos); rejilla.currentIndex = 0; } else ti.agregar(r.titulos); Qt.callLater(rejilla.revisar); };
        const falla = (e) => { if (v !== p.vuelta) return; p.pidiendo = false; p.hayMas = false; p.error = e; };
        pidiendo = true;
        if (categoria === 1) cerebro.pedir("buscarVod", [lista, clase, buscador.text], llega, falla);
        else cerebro.pedir("titulos", [lista, clase, categoria === 2 && tipo !== "p" ? "__fav" : cats[categoria - fijas].id, pagina], llega, falla);
    }
    function irCategoria(i) { categoria = Math.max(0, Math.min(totalCategorias - 1, i)); espera.restart(); }
    // Al recorrer categorías con el botón apretado no se pide cada una: solo donde se detiene.
    Timer { id: espera; interval: p.categoria === 1 ? (p.porPaginas ? 700 : 300) : p.porPaginas ? 350 : 120; onTriggered: p.mostrar() }

    readonly property bool enFilas: categoria === 0
    readonly property int cuantosAqui: ti.cuantos
    function columna(f) { return Math.min(columnas[f] || 0, Math.max(0, (filas[f] ? filas[f].lista.length : 1) - 1)); }
    function ponerColumna(f, c) { const x = Object.assign({}, columnas); x[f] = c; columnas = x; }
    function alContenido() {
        if (espera.running) { espera.stop(); mostrar(); }
        if (categoria === 1) { zona = "texto"; buscador.forceActiveFocus(); }
        else if (enFilas ? filas.length : cuantosAqui || pidiendo) { fila = Math.min(fila, Math.max(0, filas.length - 1)); zona = "contenido"; }
    }
    function marcado() { return zona !== "contenido" ? null : enFilas ? (filas[fila] ? filas[fila].lista[columna(fila)] : null) : ti.en(rejilla.currentIndex); }
    function accion(a) {
        if (a === "opciones" || a === "favorito") {
            if (zona === "categorias") { if (categoria >= fijas) opcionesCategoria(cats[categoria - fijas], -1, -1); }
            else if (marcado() && marcado().id) opcionesTitulo(marcado(), enFilas && filas[fila].titulo === "Continuar viendo", -1, -1);
            return;
        }
        if (zona === "categorias") {
            if (a === "arriba") irCategoria(categoria - 1); else if (a === "abajo") irCategoria(categoria + 1);
            else if (a === "canalmas") irCategoria(categoria - 8); else if (a === "canalmenos") irCategoria(categoria + 8);
            else if (a === "ok" || a === "derecha") alContenido();
            else if (a === "izquierda" || a === "atras") salir();
            return;
        }
        if (zona === "texto") {
            if (a === "abajo" || a === "ok") { if (ti.cuantos) { soltarTexto(); zona = "contenido"; } }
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
    function elegir(i) { const t = ti.en(i); if (t && t.id) abrir(t); }
    function parte(t) { return t.dur > 0 && !t.visto ? t.pos / t.dur : 0; }

    // ---------- Categorías ----------
    Rectangle {
        id: izquierda
        width: 290; height: parent.height; radius: 20; color: "#14161A"
        Letra { id: cual; x: 24; y: 20; width: Math.min(implicitWidth, parent.width - 60); font.pixelSize: 22; font.weight: Font.Bold; text: p.tipo === "p" ? p.nombre : p.tipo === "m" ? "Películas" : "Series" }
        Icono { visible: p.tipo === "p" && p.varios; x: cual.x + cual.width + 6; anchors.verticalCenter: cual.verticalCenter; nombre: "abajo"; lado: 18; color: "#A4AAB4" }
        MouseArea { width: parent.width; height: 58; enabled: p.tipo === "p" && p.varios; cursorShape: Qt.PointingHandCursor; onClicked: { const q = mapToItem(null, 20, height); p.pideCambiar(q.x, q.y); } }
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
                readonly property var g: index < p.fijas ? null : p.cats[index - p.fijas] || null
                width: ListView.view.width; height: 48; radius: 13
                color: rc.containsMouse ? "#2B3038" : actual ? (p.activa && p.zona === "categorias" ? "#252930" : "#1C1F24") : "transparent"
                border { width: actual && p.activa && p.zona === "categorias" && !control.conMouse ? 2 : 0; color: tema.acento }
                Letra { x: 14; width: parent.width - 28 - n.width; anchors.verticalCenter: parent.verticalCenter; font.pixelSize: 15; font.weight: f.actual ? Font.DemiBold : Font.Normal; text: f.g ? f.g.nombre : p.nombreCategoria(f.index) }
                Letra { id: n; anchors { right: parent.right; rightMargin: 12; verticalCenter: parent.verticalCenter } font.pixelSize: 13; color: "#6C727C"; text: f.g && f.g.cuantos ? Number(f.g.cuantos).toLocaleString(Qt.locale("es_MX"), "f", 0) : "" }
                MouseArea { id: rc; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; acceptedButtons: Qt.LeftButton | Qt.RightButton; onClicked: (e) => { if (e.button === Qt.RightButton) { if (f.g) { const q = mapToItem(null, e.x, e.y); p.opcionesCategoria(f.g, q.x, q.y); } return; } p.soltarTexto(); p.categoria = f.index; p.mostrar(); p.zona = "categorias"; p.alContenido(); } }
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
                        t: modelData; avanzado: p.parte(modelData); lugar: ff.modelData.top ? index + 1 : 0
                        marcado: p.activa && p.zona === "contenido" && p.fila === ff.index && p.columna(ff.index) === index
                        onOpciones: (x, y) => p.opcionesTitulo(modelData, ff.modelData.titulo === "Continuar viendo", x, y)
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
            border { width: buscador.activeFocus ? 2 : 0; color: tema.acento }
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
            model: visible ? ti : null
            // Los portales dan el catálogo de a poquito: se pide más antes de llegar al final.
            onContentYChanged: revisar(); onContentHeightChanged: revisar(); onHeightChanged: revisar()
            function revisar() { if (visible && contentHeight - contentY + originY < height * 2.5) p.mas(); }
            highlightMoveDuration: 120; highlightRangeMode: control.conMouse ? GridView.NoHighlightRange : GridView.ApplyRange; preferredHighlightBegin: 0; preferredHighlightEnd: height
            boundsBehavior: Flickable.StopAtBounds
            delegate: Item {
                id: celda
                required property int index
                required property var dato
                width: rejilla.cellWidth; height: rejilla.cellHeight
                Cartel {
                    x: 6; y: 6; width: parent.width - 18; height: parent.height - 12
                    t: celda.dato
                    avanzado: p.parte(celda.dato); visto: !!celda.dato.visto
                    onOpciones: (x, y) => { rejilla.currentIndex = celda.index; p.opcionesTitulo(celda.dato, false, x, y); }
                    marcado: p.activa && p.zona === "contenido" && celda.index === rejilla.currentIndex
                    onTocado: { p.soltarTexto(); p.zona = "contenido"; rejilla.currentIndex = celda.index; p.elegir(celda.index); }
                }
            }
        }
        Barra { de: rejilla; paso: rejilla.cellHeight; anchors.rightMargin: 0 }
        Barra { de: inicio; paso: 334; anchors.rightMargin: 0 }
        Rectangle {
            visible: !p.enFilas && p.cuantosAqui > 0 && (p.pidiendo || p.error !== "") && rejilla.atYEnd
            anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 16 }
            width: trae.implicitWidth + 40; height: 42; radius: 21; color: "#F2252930"
            Letra { id: trae; anchors.centerIn: parent; font.pixelSize: 14; text: p.error !== "" ? p.error + " Clic para intentar otra vez." : "Trayendo más…" }
            MouseArea { anchors.fill: parent; enabled: p.error !== ""; cursorShape: Qt.PointingHandCursor; onClicked: { p.error = ""; p.hayMas = true; p.mas(); } }
        }
        Letra {
            anchors.centerIn: parent; width: Math.min(implicitWidth, parent.width - 40); wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"
            visible: p.enFilas ? !p.filas.length : !p.cuantosAqui
            text: !p.lista ? "Primero agrega tu lista." : p.tipo === "p" && p.enFilas ? (p.error !== "" ? p.error : p.leyendo ? "Preguntando al plugin…" : "Este plugin no tiene inicio: usa Buscar.") : p.apagadas ? (p.tipo === "m" ? "Las películas" : "Las series") + " de esta lista están apagadas. Se encienden en Mis listas → Opciones."
                : p.leyendo || (!p.enFilas && p.pidiendo) ? (p.porPaginas ? "Preguntando al portal…" : "Un momento…") : p.error !== "" ? p.error
                : !p.cats.length && p.tipo !== "p" ? "Esta lista no trae " + (p.tipo === "m" ? "películas" : "series") + ", o todavía se está actualizando."
                : p.categoria === 1 ? (buscador.text.length > 1 ? "No encontré nada con ese nombre." : "Escribe parte del nombre.") : p.categoria === 2 && p.tipo !== "p" ? "Aquí sale lo que agregues con «Mi lista»." : p.enFilas ? "Elige una categoría a la izquierda." : "Esta categoría está vacía."
        }
    }
}
