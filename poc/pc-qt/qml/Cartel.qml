import QtQuick
// El cartel de una película o serie. Si no tiene imagen (o no abre), muestra el título sobre un fondo.
Item {
    id: c
    property var t: ({})
    property bool marcado: false
    property real avanzado: 0 // 0 a 1; 0 = no se muestra
    property bool visto: false
    property int lugar: 0 // en el Top 10
    property string abajo: t.sub || [t.anio || "", t.calificacion ? "★ " + t.calificacion : ""].filter((x) => x).join("  ·  ")
    property bool conTexto: true
    signal tocado()
    signal opciones(real x, real y)
    Rectangle {
        id: caja
        width: parent.width; height: width * 1.5; radius: 12; color: "#1C1F24"; clip: true
        Letra { anchors.centerIn: parent; width: parent.width - 20; visible: im.status !== Image.Ready; text: c.t.titulo || ""; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; maximumLineCount: 5; color: "#A4AAB4"; font.pixelSize: 15 }
        Image { id: im; anchors.fill: parent; source: c.t.poster || ""; asynchronous: true; fillMode: Image.PreserveAspectCrop; sourceSize: Qt.size(Math.ceil(caja.width / 40) * 60, 0); opacity: status === Image.Ready ? 1 : 0; Behavior on opacity { NumberAnimation { duration: 150 } } }
        Rectangle { visible: c.avanzado > 0; x: 8; y: parent.height - 12; width: parent.width - 16; height: 4; radius: 2; color: "#80000000"
            Rectangle { height: 4; radius: 2; color: tema.acento; width: parent.width * Math.min(1, c.avanzado) } }
        Rectangle { visible: c.lugar > 0; x: 0; y: 0; width: 44; height: 38; radius: 12; color: tema.acento; Rectangle { width: 14; height: 14; color: parent.color } Rectangle { x: 0; y: 24; width: 14; height: 14; color: parent.color } Rectangle { x: 30; width: 14; height: 14; color: parent.color }
            Letra { anchors.centerIn: parent; font.pixelSize: 20; font.weight: Font.Bold; color: "#0A0B0D"; text: c.lugar } }
        Rectangle { visible: c.visto; x: parent.width - 32; y: 8; width: 24; height: 24; radius: 12; color: "#E6121418"; Icono { anchors.centerIn: parent; nombre: "check"; lado: 14; color: tema.acento } }
    }
    // Tapa las esquinas de la imagen con el color del fondo: se ve redondeada sin gastar en recortarla.
    Rectangle { anchors.fill: caja; anchors.margins: -5; radius: 17; color: "transparent"; border { width: 5; color: "#0A0B0D" } }
    Rectangle { anchors.fill: caja; anchors.margins: -4; radius: 15; color: "transparent"; border { width: 3; color: tema.acento } visible: c.marcado && !control.conMouse || rr.containsMouse }
    Letra { visible: c.conTexto; y: caja.height + 9; width: parent.width; font.pixelSize: 14; font.weight: Font.DemiBold; text: c.t.titulo || "" }
    Letra { visible: c.conTexto; y: caja.height + 29; width: parent.width; font.pixelSize: 12; color: "#A4AAB4"; text: c.abajo }
    MouseArea { id: rr; anchors.fill: parent; enabled: c.conTexto; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; acceptedButtons: Qt.LeftButton | Qt.RightButton; onClicked: (e) => { if (e.button === Qt.RightButton) { const q = mapToItem(null, e.x, e.y); c.opciones(q.x, q.y); } else c.tocado(); } }
}
