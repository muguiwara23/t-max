import QtQuick
// Qué manda cada botón del control, y con cuál se hace cada cosa.
Rectangle {
    id: p
    signal salir()
    property var ultimos: []
    property int fila: 0
    readonly property int total: control.acciones.length + 1
    color: "#0A0B0D"
    function accion(a) {
        if (a === "arriba") fila = Math.max(0, fila - 1);
        else if (a === "abajo") fila = Math.min(total - 1, fila + 1);
        else if (a === "atras") salir();
        else if (a === "ok") elegir(fila);
    }
    function elegir(i) { fila = i; if (i < control.acciones.length) control.asignando = control.acciones[i].accion; else control.restablecer(); }
    Connections {
        target: control
        enabled: p.visible
        function onBoton(nombre, codigo, hace) { p.ultimos = [{ nombre: nombre, codigo: codigo, hace: hace }].concat(p.ultimos).slice(0, 7); }
    }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} } // lo de atrás no recibe clics
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.salir() }
    Letra { x: 96; y: 30; text: "Control remoto"; font.pixelSize: 30; font.weight: Font.Bold }
    Letra { x: 96; y: 76; text: "Aprieta cualquier botón y mira a la derecha si llega. Con OK eliges una acción y luego el botón que quieres para ella. Atrás = salir."; color: "#A4AAB4" }
    ListView {
        id: v
        x: 48; y: 124; width: parent.width * 0.52; height: parent.height - y - 24
        clip: true; spacing: 2; currentIndex: p.fila; highlightMoveDuration: 90
        highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange; preferredHighlightBegin: 60; preferredHighlightEnd: height - 60
        model: p.total
        delegate: Rectangle {
            required property int index
            readonly property var a: index < control.acciones.length ? control.acciones[index] : null
            readonly property bool espera: a !== null && control.asignando === a.accion
            width: v.width; height: 44; radius: 12
            color: rf.containsMouse ? "#2B3038" : index === p.fila ? "#252930" : "transparent"
            border.width: index === p.fila && !control.conMouse ? 2 : 0; border.color: tema.acento
            Letra { x: 16; anchors.verticalCenter: parent.verticalCenter; text: a ? a.titulo : "Volver a los botones de fábrica"; font.weight: Font.DemiBold }
            Letra { anchors { right: parent.right; rightMargin: 16; verticalCenter: parent.verticalCenter }
                text: espera ? "Aprieta el botón…" : a ? a.boton : ""; color: espera || (a && a.propia) ? tema.acento : "#A4AAB4" }
            MouseArea { id: rf; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: p.elegir(index) }
        }
    }
    Rectangle {
        anchors { left: v.right; leftMargin: 32; right: parent.right; rightMargin: 48; top: v.top }
        height: 470; radius: 20; color: "#14161A"
        Letra { x: 24; y: 20; text: "Lo que llega del control"; font.pixelSize: 20; font.weight: Font.Bold }
        Letra { x: 24; y: 60; width: parent.width - 48; visible: p.ultimos.length === 0; wrapMode: Text.Wrap; color: "#A4AAB4"
            text: "Todavía nada. Si aprietas un botón y aquí no aparece, el sistema no se lo está pasando a los programas." }
        Column {
            x: 24; y: 62; width: parent.width - 48; spacing: 10
            Repeater {
                model: p.ultimos
                Column {
                    required property var modelData
                    required property int index
                    opacity: index === 0 ? 1 : 0.55
                    Letra { text: modelData.nombre + "  →  " + (modelData.hace || "sin asignar"); font.weight: Font.DemiBold; color: modelData.hace ? "#F4F5F7" : "#FBBF24" }
                    Letra { text: modelData.codigo; font.pixelSize: 13; color: "#6C727C" }
                }
            }
        }
    }
    Barra { de: v }
}
