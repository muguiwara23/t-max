import QtQuick
// Una lista de ajustes. Cada fila: {titulo} · {texto, sub, opciones: [{v, t}], valor, al(v)} · {texto, sub, boton, icono, peligro, al()}
Item {
    id: o
    property var filas: []
    property int fila: 0
    property int columna: 0
    property bool activa: true
    signal salir()
    onFilasChanged: { fila = Math.min(fila, Math.max(0, filas.length - 1)); if (filas[fila] && filas[fila].titulo) mover(1); }
    function sirve(i) { const f = filas[i]; return f && (f.opciones || f.boton); }
    function mover(d) { let i = fila + d; while (i >= 0 && i < filas.length && !sirve(i)) i += d; if (i >= 0 && i < filas.length) { fila = i; columna = Math.max(0, filas[i].opciones ? filas[i].opciones.findIndex((x) => x.v === filas[i].valor) : 0); } else if (d < 0) v.positionViewAtBeginning(); }
    function alInicio() { fila = 0; columna = 0; if (!sirve(0)) mover(1); v.positionViewAtBeginning(); }
    function accion(a) {
        const f = filas[fila];
        if (a === "arriba") mover(-1); else if (a === "abajo") mover(1); else if (a === "atras") salir();
        else if (a === "izquierda") { if (f && f.opciones && columna > 0) columna--; else salir(); }
        else if (a === "derecha") { if (f && f.opciones) columna = Math.min(f.opciones.length - 1, columna + 1); }
        else if (a === "ok" && f) { if (f.opciones) f.al(f.opciones[columna].v); else if (f.boton) f.al(); }
    }
    ListView {
        id: v
        anchors { fill: parent; rightMargin: 14 }
        clip: true; spacing: 4; model: o.filas; currentIndex: o.fila; boundsBehavior: Flickable.StopAtBounds; highlightMoveDuration: 90; cacheBuffer: 2000
        highlightRangeMode: control.conMouse ? ListView.NoHighlightRange : ListView.ApplyRange; preferredHighlightBegin: height * 0.2; preferredHighlightEnd: height * 0.8
        delegate: Item {
            id: f
            required property var modelData
            required property int index
            readonly property bool actual: o.activa && index === o.fila && !control.conMouse
            width: v.width; height: modelData.titulo ? 52 : cuerpo.height + 28
            Letra { visible: !!f.modelData.titulo; x: 4; y: 18; font.pixelSize: 19; font.weight: Font.Bold; text: f.modelData.titulo || "" }
            Rectangle { visible: !f.modelData.titulo; anchors.fill: parent; radius: 14; color: f.actual ? "#1C1F24" : "#14161A" }
            Item {
                id: cuerpo
                visible: !f.modelData.titulo
                x: 18; y: 14; width: parent.width - 36
                readonly property bool alLado: chips.implicitWidth + 300 < width
                height: alLado ? Math.max(textos.height, 40) : textos.height + 10 + chips.height
                Column {
                    id: textos
                    width: cuerpo.alLado ? cuerpo.width - chips.implicitWidth - 24 : cuerpo.width; spacing: 3
                    anchors.verticalCenter: cuerpo.alLado ? parent.verticalCenter : undefined
                    Letra { width: parent.width; wrapMode: Text.Wrap; font.weight: Font.DemiBold; text: f.modelData.texto || "" }
                    Letra { visible: text !== ""; width: parent.width; wrapMode: Text.Wrap; font.pixelSize: 13; lineHeight: 1.15; color: "#A4AAB4"; text: f.modelData.sub || "" }
                }
                Row {
                    id: chips
                    x: cuerpo.alLado ? cuerpo.width - implicitWidth : 0; y: cuerpo.alLado ? (cuerpo.height - 40) / 2 : textos.height + 10
                    spacing: 6
                    Repeater {
                        model: f.modelData.opciones || (f.modelData.boton ? [{ t: f.modelData.boton }] : [])
                        Rectangle {
                            required property var modelData
                            required property int index
                            readonly property bool puesta: !!f.modelData.opciones && modelData.v === f.modelData.valor
                            width: tx.implicitWidth + 28; height: 40; radius: 20
                            color: puesta ? tema.acento : rc.containsMouse ? "#454B57" : f.modelData.peligro ? "#3A1D20" : "#252930"
                            border { width: f.actual && (index === o.columna || !f.modelData.opciones) ? 3 : 0; color: puesta ? "#F4F5F7" : tema.acento }
                            Letra { id: tx; anchors.centerIn: parent; font.pixelSize: 14; font.weight: Font.DemiBold; text: modelData.t; color: parent.puesta ? "#0A0B0D" : f.modelData.peligro ? "#FF8A8A" : "#F4F5F7" }
                            MouseArea { id: rc; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: { o.fila = f.index; o.columna = index; if (f.modelData.opciones) f.modelData.al(modelData.v); else f.modelData.al(); } }
                        }
                    }
                }
            }
        }
    }
    Barra { de: v; anchors.rightMargin: -14 }
}
