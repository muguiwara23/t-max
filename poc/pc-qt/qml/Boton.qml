import QtQuick
Rectangle {
    id: b
    property string icono
    property string texto
    property bool marcado: false
    property bool grande: false
    signal tocado()
    implicitWidth: texto ? fila.implicitWidth + 36 : (grande ? 68 : 54)
    implicitHeight: grande ? 68 : texto ? 46 : 54
    radius: height / 2
    color: marcado ? "#D7F36A" : raton.containsMouse ? "#343943" : "#1C1F24"
    scale: marcado && !texto ? 1.08 : 1
    Behavior on scale { NumberAnimation { duration: 90 } }
    Row {
        id: fila
        anchors.centerIn: parent
        spacing: 8
        Icono { visible: b.icono; nombre: b.icono; lado: b.grande ? 28 : 22; color: b.marcado ? "#0A0B0D" : "#F4F5F7"; anchors.verticalCenter: parent.verticalCenter }
        Letra { visible: b.texto; text: b.texto; font.weight: Font.DemiBold; color: b.marcado ? "#0A0B0D" : "#F4F5F7"; anchors.verticalCenter: parent.verticalCenter }
    }
    MouseArea { id: raton; anchors.fill: parent; hoverEnabled: true; onClicked: b.tocado() }
}
