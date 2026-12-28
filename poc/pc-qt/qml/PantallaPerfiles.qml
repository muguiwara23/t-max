import QtQuick
// ¿Quién está viendo?
Rectangle {
    id: p
    property var perfiles: []
    property int cual: 0
    signal elegido(var perfil)
    signal salir()
    color: "#0A0B0D"
    function accion(a) { if (a === "izquierda") cual = Math.max(0, cual - 1); else if (a === "derecha") cual = Math.min(perfiles.length - 1, cual + 1); else if (a === "ok") elegido(perfiles[cual]); else if (a === "atras") salir(); }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} }
    Column {
        anchors.centerIn: parent; spacing: 40
        Letra { anchors.horizontalCenter: parent.horizontalCenter; font.pixelSize: 34; font.weight: Font.Bold; text: "¿Quién está viendo?" }
        Row {
            anchors.horizontalCenter: parent.horizontalCenter; spacing: 28
            Repeater {
                model: p.perfiles
                Column {
                    id: c
                    required property var modelData
                    required property int index
                    readonly property bool foco: rp.containsMouse || (!control.conMouse && index === p.cual)
                    spacing: 12
                    Rectangle {
                        width: 130; height: 130; radius: 32; color: [tema.acentoOscuro, "#233B4A", "#47293B", "#4A3A20", "#2E2A4A"][c.index % 5]; border { width: c.foco ? 4 : 0; color: tema.acento }
                        Letra { anchors.centerIn: parent; font.pixelSize: 54; font.weight: Font.Bold; text: (c.modelData.name || "?").charAt(0).toUpperCase() }
                        Icono { visible: !!c.modelData.pin; x: 98; y: 12; nombre: "candado"; lado: 18 }
                        MouseArea { id: rp; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: p.elegido(c.modelData) }
                    }
                    Letra { width: 130; horizontalAlignment: Text.AlignHCenter; font.weight: Font.DemiBold; text: c.modelData.name }
                }
            }
        }
    }
}
