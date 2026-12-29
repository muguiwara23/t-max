import QtQuick
// El menú de opciones de cualquier cosa (canal, grupo, lista, audio…), con mouse o con el control.
Item {
    id: m
    property string titulo
    property var opciones: [] // [{texto, icono, puesta, peligro, hace()}]
    property int cual: 0
    property bool abierto: false
    property point lugar: Qt.point(-1, -1)
    visible: abierto
    function abrir(titulo_, lista, x, y) {
        titulo = titulo_; opciones = lista.filter((o) => o); lugar = x === undefined ? Qt.point(-1, -1) : Qt.point(x, y);
        cual = Math.max(0, opciones.findIndex((o) => o.puesta)); abierto = true;
    }
    function elegir(i) { const o = opciones[i]; abierto = false; if (o && o.hace) o.hace(); }
    function accion(a) {
        if (a === "arriba") cual = Math.max(0, cual - 1); else if (a === "abajo") cual = Math.min(opciones.length - 1, cual + 1);
        else if (a === "ok") elegir(cual); else if (a === "atras" || a === "izquierda" || a === "derecha" || a === "menu" || a === "opciones") abierto = false;
    }
    MouseArea { anchors.fill: parent; hoverEnabled: true; acceptedButtons: Qt.AllButtons; onClicked: m.abierto = false; onWheel: {} }
    Rectangle { anchors.fill: parent; color: "#660A0B0D"; visible: m.lugar.x < 0 && !control.conMouse }
    Rectangle {
        id: caja
        width: Math.min(400, m.width - 32); height: Math.min(m.height - 48, l.contentHeight + (m.titulo ? 62 : 24))
        x: m.lugar.x < 0 ? m.width - width - 48 : Math.max(16, Math.min(m.width - width - 16, m.lugar.x))
        y: m.lugar.x < 0 ? Math.max(24, m.height - height - Math.min(150, m.height * 0.18)) : Math.max(16, Math.min(m.height - height - 16, m.lugar.y))
        radius: 18; color: "#1C1F24"; border { width: 1; color: "#343943" }
        MouseArea { anchors.fill: parent; acceptedButtons: Qt.AllButtons }
        Letra { visible: m.titulo !== ""; x: 22; y: 17; width: parent.width - 44; font.pixelSize: 16; font.weight: Font.Bold; text: m.titulo }
        ListView {
            id: l
            anchors { fill: parent; topMargin: m.titulo ? 50 : 12; margins: 12 }
            clip: true; model: m.opciones; currentIndex: m.cual; boundsBehavior: Flickable.StopAtBounds; highlightMoveDuration: 60
            delegate: Rectangle {
                id: op
                required property var modelData
                required property int index
                width: l.width; height: modelData.sub ? 58 : 44; radius: 11
                color: rr.containsMouse || (index === m.cual && !control.conMouse) ? "#343943" : "transparent"
                Icono { x: 12; anchors.verticalCenter: parent.verticalCenter; visible: nombre !== ""; nombre: op.modelData.puesta ? "check" : op.modelData.icono || ""; lado: 18; color: op.modelData.peligro ? "#FF8A8A" : op.modelData.puesta ? tema.acento : "#A4AAB4" }
                Letra { x: 42; y: op.modelData.sub ? 9 : 12; width: parent.width - 54; font.pixelSize: 15; text: op.modelData.texto; color: op.modelData.peligro ? "#FF8A8A" : op.modelData.puesta ? tema.acento : "#F4F5F7" }
                Letra { visible: !!op.modelData.sub; x: 42; y: 31; width: parent.width - 54; font.pixelSize: 12; color: "#A4AAB4"; text: op.modelData.sub || "" }
                MouseArea { id: rr; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: m.elegir(op.index) }
            }
        }
        Barra { de: l }
    }
}
