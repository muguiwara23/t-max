import QtQuick
// Lista corta para elegir audio o subtítulos, con mouse o con el control.
Item {
    id: m
    property string titulo
    property string tipo // audio · sub
    property var opciones: []
    property int cual: 0
    property bool abierto: false
    signal elegida(string tipo, string id, string texto)
    visible: abierto
    function abrir(tipo_, lista) {
        tipo = tipo_; opciones = lista; titulo = tipo_ === "sub" ? "Subtítulos" : "Audio";
        cual = Math.max(0, lista.findIndex((o) => o.puesta)); abierto = true;
    }
    function elegir(i) { const o = opciones[i]; abierto = false; if (o) elegida(tipo, o.id, o.texto); }
    function accion(a) {
        if (a === "arriba") cual = Math.max(0, cual - 1); else if (a === "abajo") cual = Math.min(opciones.length - 1, cual + 1);
        else if (a === "ok") elegir(cual); else if (a === "atras" || a === "izquierda" || a === "derecha" || a === "menu") abierto = false;
    }
    MouseArea { anchors.fill: parent; onClicked: m.abierto = false; onWheel: {} }
    Rectangle {
        anchors { right: parent.right; rightMargin: 48; bottom: parent.bottom; bottomMargin: Math.min(150, parent.height * 0.18) }
        width: 380; height: Math.min(parent.height - 120, 66 + m.opciones.length * 48 + 12); radius: 20; color: "#F214161A"
        MouseArea { anchors.fill: parent }
        Letra { x: 24; y: 20; font.pixelSize: 18; font.weight: Font.Bold; text: m.titulo }
        ListView {
            id: l
            anchors { fill: parent; topMargin: 58; margins: 12 }
            clip: true; model: m.opciones; currentIndex: m.cual; boundsBehavior: Flickable.StopAtBounds
            delegate: Rectangle {
                required property var modelData
                required property int index
                width: l.width; height: 48; radius: 12
                color: r2.containsMouse || (index === m.cual && !control.conMouse) ? "#343943" : "transparent"
                Icono { x: 14; anchors.verticalCenter: parent.verticalCenter; visible: modelData.puesta; nombre: "check"; lado: 18; color: "#D7F36A" }
                Letra { x: 46; width: parent.width - 60; anchors.verticalCenter: parent.verticalCenter; text: modelData.texto; color: modelData.puesta ? "#D7F36A" : "#F4F5F7" }
                MouseArea { id: r2; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: m.elegir(index) }
            }
        }
        Barra { de: l }
    }
}
