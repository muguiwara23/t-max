import QtQuick
// Barra (y rueda) para recorrer una lista con el mouse. Solo sale si hay más de lo que cabe.
Item {
    id: b
    property Flickable de
    property real paso: 186 // cuánto avanza cada diente de la rueda
    readonly property real alto: Math.max(40, height * de.visibleArea.heightRatio)
    visible: control.conMouse && de.visible && de.visibleArea.heightRatio < 0.999
    anchors { right: de.right; top: de.top; bottom: de.bottom; rightMargin: -9 }
    width: 12; z: 5
    function rodar(dientes) {
        const tope = de.originY + Math.max(0, de.contentHeight - de.height), desde = corre.running ? corre.to : de.contentY;
        corre.to = Math.max(de.originY, Math.min(tope, desde - dientes * paso)); corre.restart();
    }
    NumberAnimation { id: corre; target: b.de; property: "contentY"; duration: 170; easing.type: Easing.OutCubic }
    // La rueda de Qt avanza muy poquito para filas tan altas. (Un panel táctil sigue con lo suyo.)
    Item { parent: b.de; anchors.fill: parent; z: 10; WheelHandler { target: null; onWheel: (e) => b.rodar(e.angleDelta.y / 120) } }
    function ir(y) { const f = Math.max(0, Math.min(1, y / Math.max(1, height - alto))); de.contentY = de.originY + f * Math.max(0, de.contentHeight - de.height); }
    Rectangle {
        id: pulgar
        x: 3; width: 6; radius: 3; height: b.alto
        y: Math.max(0, Math.min(1, b.de.visibleArea.yPosition / Math.max(0.0001, 1 - b.de.visibleArea.heightRatio))) * (b.height - b.alto)
        color: m.pressed ? tema.acento : m.containsMouse ? "#6C727C" : "#343943"
    }
    MouseArea {
        id: m
        property real agarre: 0
        anchors.fill: parent; hoverEnabled: true; preventStealing: true
        onPressed: (e) => { agarre = e.y >= pulgar.y && e.y <= pulgar.y + pulgar.height ? e.y - pulgar.y : pulgar.height / 2; b.ir(e.y - agarre); }
        onPositionChanged: (e) => { if (pressed) b.ir(e.y - agarre); }
    }
}
