import QtQuick
Rectangle {
    id: b
    property string icono
    property string texto
    property string ayuda // lo que dice al dejar el mouse encima
    property bool marcado: false
    property bool grande: false
    property bool chico: false
    property bool peligro: false
    property bool rojo: false // grabando
    property bool puesto: false // encendido (p. ej. ya es favorito)
    signal tocado()
    signal encima()
    implicitWidth: texto ? fila.implicitWidth + 36 : (grande ? 68 : chico ? 42 : 54)
    implicitHeight: grande ? 68 : chico ? 42 : texto ? 46 : 54
    radius: height / 2
    color: marcado ? (raton.containsMouse ? tema.acentoClaro : tema.acento) : raton.containsMouse ? "#454B57" : peligro ? "#3A1D20" : "#1C1F24"
    scale: marcado && !texto ? 1.08 : 1
    Behavior on scale { NumberAnimation { duration: 90 } }
    Row {
        id: fila
        anchors.centerIn: parent
        spacing: 8
        Icono { visible: b.icono; nombre: b.icono; lado: b.grande ? 28 : b.chico ? 18 : 22; color: b.rojo ? "#FF4D4D" : b.marcado ? "#0A0B0D" : b.puesto ? tema.acento : "#F4F5F7"; anchors.verticalCenter: parent.verticalCenter }
        Letra { visible: b.texto; text: b.texto; font.weight: Font.DemiBold; color: b.marcado ? "#0A0B0D" : b.peligro ? "#FF8A8A" : "#F4F5F7"; anchors.verticalCenter: parent.verticalCenter }
    }
    Rectangle {
        visible: b.ayuda !== "" && raton.containsMouse && control.conMouse
        anchors { bottom: parent.top; bottomMargin: 8; horizontalCenter: parent.horizontalCenter }
        width: ay.implicitWidth + 20; height: 28; radius: 9; color: "#F2252930"; z: 9
        Letra { id: ay; anchors.centerIn: parent; font.pixelSize: 13; text: b.ayuda }
    }
    MouseArea { id: raton; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onEntered: b.encima(); onClicked: b.tocado() }
}
