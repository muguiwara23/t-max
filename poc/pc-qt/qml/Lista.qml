import QtQuick
// Una columna a la vez: grupos y, al entrar, sus canales. Sirve en la pantalla principal y encima del video.
Rectangle {
    id: l
    property string zona: "grupos"
    property bool activa: true
    property double ahora: 0
    property string viendo // dirección del canal que se está viendo
    signal elegir(int fila)
    readonly property alias grupoActual: grupos.currentIndex
    readonly property alias canalActual: canales.currentIndex
    radius: 20
    color: "#14161A"

    function entrar() {
        if (cerebro.canales.grupo !== grupos.currentIndex) { cerebro.canales.abrirGrupo(grupos.currentIndex); canales.currentIndex = 0; canales.positionViewAtBeginning(); }
        zona = "canales";
    }
    function mover(d) {
        const v = zona === "grupos" ? grupos : canales;
        if (v.count) v.currentIndex = Math.max(0, Math.min(v.count - 1, v.currentIndex + d));
    }
    function pagina(d) { mover(d * Math.max(1, Math.floor((zona === "grupos" ? grupos : canales).height / 60) - 1)); }
    /** Se para en el canal que se está viendo. */
    function irA(grupo, fila) {
        if (cerebro.canales.grupo !== grupo) cerebro.canales.abrirGrupo(grupo);
        grupos.currentIndex = grupo; canales.currentIndex = fila; zona = "canales";
        canales.positionViewAtIndex(fila, ListView.Center);
    }

    Letra {
        id: titulo
        x: 24; y: 20; width: parent.width - 48
        text: l.zona === "grupos" ? "Grupos" : grupos.currentItem ? grupos.currentItem.titulo : ""
        font.pixelSize: 22; font.weight: Font.Bold
    }
    component Fila: Rectangle {
        property bool actual: false
        property alias titulo: t.text
        property string derecha
        property string izquierda
        property string foto
        property bool sonando: false
        property var programa: null // lo que está dando ahora
        readonly property bool conPrograma: !!(programa && programa.titulo)
        signal tocada()
        signal entrada()
        width: ListView.view ? ListView.view.width : 0
        height: l.zona === "canales" && cerebro.hayGuia ? 68 : 60; radius: 14
        color: actual ? (l.activa ? "#252930" : "#1C1F24") : "transparent"
        border.width: actual && l.activa ? 2 : 0
        border.color: "#D7F36A"
        Letra { id: iz; x: 10; width: izquierda ? 46 : 0; text: izquierda; color: "#6C727C"; font.pixelSize: 14; horizontalAlignment: Text.AlignRight; anchors.verticalCenter: parent.verticalCenter }
        Image { id: im; x: iz.x + iz.width + 10; width: foto ? 40 : 0; height: 34; source: foto; asynchronous: true; fillMode: Image.PreserveAspectFit; sourceSize: Qt.size(80, 68); anchors.verticalCenter: parent.verticalCenter }
        Letra { id: t; x: im.x + im.width + (foto ? 12 : 4); width: parent.width - x - de.width - 26; font.weight: actual ? Font.DemiBold : Font.Normal; color: sonando ? "#D7F36A" : "#F4F5F7"; anchors { verticalCenter: parent.verticalCenter; verticalCenterOffset: conPrograma ? -12 : 0 } }
        Letra { visible: conPrograma; x: t.x; width: parent.width - x - 16; y: 36; font.pixelSize: 13; color: "#A4AAB4"; text: conPrograma ? programa.titulo : "" }
        Rectangle { visible: conPrograma; x: t.x; y: 57; width: parent.width - x - 16; height: 3; radius: 2; color: "#343943"
            Rectangle { height: 3; radius: 2; color: "#D7F36A"; width: conPrograma ? parent.width * Math.max(0, Math.min(1, (l.ahora - programa.inicio) / (programa.fin - programa.inicio))) : 0 } }
        Letra { id: de; text: derecha; color: "#A4AAB4"; font.pixelSize: 14; anchors { right: parent.right; rightMargin: 16; verticalCenter: parent.verticalCenter } }
        MouseArea { anchors.fill: parent; onClicked: parent.tocada(); onDoubleClicked: parent.entrada() }
    }
    component Columna: ListView {
        anchors { fill: parent; topMargin: 62; leftMargin: 12; rightMargin: 12; bottomMargin: 12 }
        clip: true; reuseItems: true; spacing: 2
        highlightMoveDuration: 90; highlightRangeMode: ListView.ApplyRange
        preferredHighlightBegin: height * 0.25; preferredHighlightEnd: height * 0.75
        boundsBehavior: Flickable.StopAtBounds
        onCountChanged: if (count > 0 && currentIndex < 0) currentIndex = 0 // lista recién cargada
    }
    Columna {
        id: grupos
        visible: l.zona === "grupos"
        model: cerebro.grupos
        delegate: Fila {
            required property int index
            required property string nombre
            required property int canales
            titulo: nombre; derecha: Number(canales).toLocaleString(Qt.locale("es_MX"), "f", 0); actual: ListView.isCurrentItem
            onTocada: { grupos.currentIndex = index; l.entrar(); }
        }
    }
    Columna {
        id: canales
        visible: l.zona === "canales"
        model: cerebro.canales
        delegate: Fila {
            required property int index
            required property string nombre
            required property int numero
            required property string logo
            required property int canalId
            programa: { cerebro.versionGuia; return cerebro.programaEn(canalId, l.ahora); }
            titulo: nombre; izquierda: numero; foto: logo; actual: ListView.isCurrentItem
            sonando: l.viendo !== "" && ListView.isCurrentItem && cerebro.canales.canal(index).direccion === l.viendo
            onTocada: { canales.currentIndex = index; l.elegir(index); }
        }
    }
}
