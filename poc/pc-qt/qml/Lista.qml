import QtQuick
// Una columna a la vez: grupos y, al entrar, sus canales. Sirve en la pantalla principal y encima del video.
Rectangle {
    id: l
    property string zona: "grupos"
    property bool activa: true
    property double ahora: 0
    property string viendo   // clave del canal que se está viendo
    property var grupos      // Filas
    property var canales     // Filas
    property var grupo: null // el que está abierto
    property bool cargando: false
    property bool moviendo: false // acomodando a mano: la fila marcada se mueve con las flechas o arrastrando
    property string nombreLista
    property var grabando: [] // claves de los canales que se están grabando
    signal elegir(int fila)
    signal entrarA(int fila)
    signal opcionesDe(string que, int fila, real x, real y)
    signal favorito(int fila)
    signal movido()
    signal pideListas(real x, real y)
    signal pideOrden(real x, real y)
    readonly property alias grupoActual: vg.currentIndex
    readonly property alias canalActual: vc.currentIndex
    readonly property var marcado: { canales.cuantos; return zona === "canales" ? canales.en(vc.currentIndex) : ({}); }
    radius: 20
    color: "#14161A"

    function mover(d) {
        const v = zona === "grupos" ? vg : vc;
        if (!v.count) return;
        const a = Math.max(0, Math.min(v.count - 1, v.currentIndex + d));
        if (moviendo) { if (zona === "grupos" && a < 2) return; const de = v.currentIndex; (zona === "grupos" ? grupos : canales).mover(de, a); v.currentIndex = a; }
        else v.currentIndex = a;
    }
    function pagina(d) { mover(d * Math.max(1, Math.floor((zona === "grupos" ? vg : vc).height / 60) - 1)); }
    function ponerGrupo(i) { vg.currentIndex = i; }
    /** Se para en esa fila de los canales. */
    function ponerCanal(i) { zona = "canales"; vc.currentIndex = i; vc.positionViewAtIndex(i, ListView.Center); }
    function alInicio() { vc.currentIndex = 0; vc.positionViewAtBeginning(); }
    function terminarMover() { moviendo = false; movido(); }

    // Encabezado: en los grupos, qué lista está abierta; en los canales, cómo regresar.
    Rectangle {
        id: cabeza
        x: 12; y: 10; width: parent.width - 24 - 50; height: 46; radius: 14; color: rc.containsMouse ? "#252930" : "transparent"
        Icono { id: ic; visible: l.zona === "canales"; x: 6; anchors.verticalCenter: parent.verticalCenter; nombre: "back"; lado: 20; color: "#A4AAB4" }
        Letra { id: tt; x: l.zona === "canales" ? 34 : 12; width: Math.min(implicitWidth, parent.width - x - 34); anchors.verticalCenter: parent.verticalCenter; font.pixelSize: 21; font.weight: Font.Bold
            text: l.moviendo ? "Acomodando…" : l.zona === "canales" ? (l.grupo ? l.grupo.nombre : "") : l.nombreLista || "Grupos" }
        Icono { visible: l.zona === "grupos" && !l.moviendo; x: tt.x + tt.width + 8; anchors.verticalCenter: parent.verticalCenter; nombre: "abajo"; lado: 18; color: "#A4AAB4" }
        MouseArea { id: rc; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; enabled: !l.moviendo; onClicked: { if (l.zona === "canales") l.zona = "grupos"; else { const q = mapToItem(null, 0, height + 4); l.pideListas(q.x, q.y); } } }
    }
    Boton { visible: l.grupos.cuantos > 0; chico: true; x: parent.width - 56; y: 12; icono: l.moviendo ? "check" : "mas"; marcado: l.moviendo; ayuda: ""; onTocado: { if (l.moviendo) l.terminarMover(); else { const q = mapToItem(null, 0, height + 4); l.pideOrden(q.x, q.y); } } }

    component Fila: Rectangle {
        id: fila
        property bool actual: false
        property alias titulo: t.text
        property string derecha
        property string izquierda
        property string foto
        property bool sonando: false
        property bool conEstrella: false
        property bool favorito: false
        property bool apagado: false
        property bool roja: false
        property string icono
        property var programa: null // lo que está dando ahora
        property int lugar: 0
        property string que
        property bool conBarra: false // el grupo muestra el programa de cada canal
        readonly property bool conPrograma: !!(programa && programa.titulo)
        readonly property bool encima: zonaRaton.containsMouse || e2.containsMouse || e3.containsMouse
        readonly property bool conMas: control.conMouse && encima && !l.moviendo
        signal tocada()
        signal estrella()
        function opciones(x, y) { const q = mapToItem(null, x, y); l.opcionesDe(que, lugar, q.x, q.y); }
        width: ListView.view ? ListView.view.width : 0
        height: conBarra ? 68 : 58; radius: 14; opacity: apagado ? 0.45 : 1
        color: l.moviendo && actual ? tema.acentoOscuro : encima ? "#2B3038" : actual ? (l.activa ? "#252930" : "#1C1F24") : "transparent"
        border.width: actual && l.activa && (!control.conMouse || l.moviendo) ? 2 : 0
        border.color: tema.acento
        Letra { id: iz; x: 10; width: izquierda ? 46 : 0; text: izquierda; color: "#6C727C"; font.pixelSize: 14; horizontalAlignment: Text.AlignRight; anchors.verticalCenter: parent.verticalCenter }
        Rectangle { visible: fila.roja; x: 14; y: 8; width: 8; height: 8; radius: 4; color: "#FF4D4D" }
        Image { id: im; x: iz.x + iz.width + 10; width: foto ? 40 : 0; height: 34; source: foto; asynchronous: true; fillMode: Image.PreserveAspectFit; sourceSize: Qt.size(80, 68); anchors.verticalCenter: parent.verticalCenter }
        Icono { visible: fila.icono !== ""; x: 14; nombre: fila.icono; lado: 18; color: tema.acento; anchors.verticalCenter: parent.verticalCenter }
        Letra { id: t; x: fila.icono ? 42 : im.x + im.width + (foto ? 12 : 4); width: parent.width - x - 16 - (conMas ? 72 : de.implicitWidth + 10 + (conEstrella && favorito ? 26 : 0)); font.weight: actual ? Font.DemiBold : Font.Normal; color: sonando ? tema.acento : "#F4F5F7"; anchors { verticalCenter: parent.verticalCenter; verticalCenterOffset: conPrograma ? -12 : 0 } }
        Letra { visible: conPrograma; x: t.x; width: parent.width - x - 16; y: 36; font.pixelSize: 13; color: "#A4AAB4"; text: conPrograma ? programa.titulo : "" }
        Rectangle { visible: conPrograma; x: t.x; y: 57; width: parent.width - x - 16; height: 3; radius: 2; color: "#343943"
            Rectangle { height: 3; radius: 2; color: tema.acento; width: conPrograma ? parent.width * Math.max(0, Math.min(1, (l.ahora - programa.inicio) / (programa.fin - programa.inicio))) : 0 } }
        Letra { id: de; visible: !conMas; text: derecha; color: "#A4AAB4"; font.pixelSize: 14; anchors { right: parent.right; rightMargin: 16; verticalCenter: parent.verticalCenter } }
        MouseArea {
            id: zonaRaton
            anchors.fill: parent; hoverEnabled: true; acceptedButtons: Qt.LeftButton | Qt.RightButton
            cursorShape: l.moviendo ? Qt.SizeVerCursor : Qt.PointingHandCursor; preventStealing: l.moviendo
            onClicked: (e) => { if (l.moviendo) return; if (e.button === Qt.RightButton) fila.opciones(e.x, e.y); else fila.tocada(); }
            onPressed: if (l.moviendo) { const v = fila.ListView.view; v.currentIndex = fila.lugar; }
            onPositionChanged: (e) => {
                if (!l.moviendo || !pressed) return;
                const v = fila.ListView.view, q = mapToItem(v.contentItem, e.x, e.y), a = v.indexAt(20, q.y);
                if (a >= 0 && a !== v.currentIndex) l.mover(a - v.currentIndex);
            }
        }
        Icono { visible: conEstrella && (favorito || conMas); nombre: favorito ? "estrella" : "star"; lado: 18; color: favorito ? tema.acento : e2.containsMouse ? "#F4F5F7" : "#A4AAB4"; anchors { right: parent.right; rightMargin: conMas ? 50 : 14; verticalCenter: parent.verticalCenter; verticalCenterOffset: conPrograma ? -12 : 0 } }
        MouseArea { id: e2; visible: conEstrella && !l.moviendo; width: 34; height: parent.height; anchors { right: parent.right; rightMargin: 42 } hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: fila.estrella() }
        Icono { visible: conMas && fila.que !== "propio"; nombre: "mas"; lado: 20; color: e3.containsMouse ? "#F4F5F7" : "#A4AAB4"; anchors { right: parent.right; rightMargin: 14; verticalCenter: parent.verticalCenter; verticalCenterOffset: conPrograma ? -12 : 0 } }
        MouseArea { id: e3; visible: !l.moviendo && fila.que !== "propio"; width: 42; height: parent.height; anchors.right: parent.right; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: fila.opciones(0, height) }
    }
    component Columna: ListView {
        anchors { fill: parent; topMargin: 64; leftMargin: 12; rightMargin: 12; bottomMargin: 12 }
        clip: true; reuseItems: true; spacing: 2
        highlightMoveDuration: 90; highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange
        preferredHighlightBegin: height * 0.25; preferredHighlightEnd: height * 0.75
        boundsBehavior: Flickable.StopAtBounds
        interactive: !l.moviendo
        moveDisplaced: Transition { NumberAnimation { properties: "y"; duration: 90 } }
        onCountChanged: if (count > 0 && currentIndex < 0) currentIndex = 0 // lista recién cargada
    }
    Columna {
        id: vg
        visible: l.zona === "grupos"
        model: l.grupos
        delegate: Fila {
            required property int index
            required property var dato
            lugar: index; que: dato.propio ? "propio" : "grupo"; apagado: !!dato.oculto
            icono: dato.id === "__fav" ? "estrella" : dato.id === "__recent" ? "reloj" : dato.bloqueado ? "candado" : ""
            titulo: dato.nombre; derecha: Number(dato.cuantos).toLocaleString(Qt.locale("es_MX"), "f", 0); actual: ListView.isCurrentItem
            onTocada: { vg.currentIndex = index; l.entrarA(index); }
        }
    }
    Columna {
        id: vc
        visible: l.zona === "canales"
        model: l.canales
        delegate: Fila {
            required property int index
            required property var dato
            lugar: index; que: "canal"; conBarra: cerebro.versionGuia > 0
            programa: { cerebro.versionGuia; return cerebro.programaEn(dato.fuente, dato.epg, dato.key, l.ahora); }
            titulo: dato.nombre; izquierda: dato.numero; foto: dato.logo; actual: ListView.isCurrentItem; conEstrella: true; favorito: !!dato.favorito
            sonando: l.viendo !== "" && dato.key === l.viendo
            roja: l.grabando.indexOf(dato.key) >= 0
            onEstrella: l.favorito(index)
            onTocada: { vc.currentIndex = index; l.elegir(index); }
        }
    }
    Barra { de: l.zona === "grupos" ? vg : vc }
    Letra {
        visible: l.zona === "canales" && l.canales.cuantos === 0
        anchors.centerIn: parent; width: parent.width - 80; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"
        text: l.cargando ? "Abriendo…" : l.grupo && l.grupo.id === "__fav" ? "Todavía no tienes favoritos. Toca la estrella de un canal, o la tecla D." : l.grupo && l.grupo.id === "__recent" ? "Aquí salen los canales que veas." : "Este grupo está vacío."
    }
}
