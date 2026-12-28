import QtQuick
// Bocina y barra de volumen para el mouse. (Con el control o el teclado se usan + y −.)
Row {
    id: v
    property int nivel: 100
    property bool mudo: false
    property bool chico: false
    signal poner(int n)
    signal callar()
    spacing: 8
    Boton { chico: v.chico; icono: v.mudo || v.nivel === 0 ? "mudo" : "audio"; ayuda: v.mudo ? "Con sonido" : "Silencio"; anchors.verticalCenter: parent.verticalCenter; onTocado: v.callar() }
    Item {
        width: 110; height: 40; anchors.verticalCenter: parent.verticalCenter
        Rectangle {
            id: carril
            anchors.verticalCenter: parent.verticalCenter; width: parent.width; height: 5; radius: 3; color: "#59FFFFFF"
            Rectangle { height: parent.height; radius: 3; width: parent.width * (v.mudo ? 0 : v.nivel / 100); color: tema.acento }
        }
        Rectangle { width: 14; height: 14; radius: 7; color: "#F4F5F7"; anchors.verticalCenter: parent.verticalCenter; x: (parent.width - 14) * (v.mudo ? 0 : v.nivel / 100) }
        MouseArea {
            anchors.fill: parent; preventStealing: true; cursorShape: Qt.PointingHandCursor
            function va(x) { v.poner(Math.round(Math.max(0, Math.min(1, (x - 7) / (width - 14))) * 100)); }
            onPressed: (e) => va(e.x); onPositionChanged: (e) => va(e.x)
        }
    }
}
