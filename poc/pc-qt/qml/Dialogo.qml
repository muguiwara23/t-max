import QtQuick
// Preguntar algo antes de hacerlo, o pedir un texto o un PIN.
Item {
    id: d
    property bool abierto: false
    property var p: ({}) // {titulo, texto, si, no, peligro, campo, valor, oculto, numeros, ejemplo}
    property var alSi: null
    property string error
    property int boton: 0 // 0 = sí · 1 = no
    visible: abierto
    function preguntar(que, si) { p = que; alSi = si; error = ""; boton = que.peligro ? 1 : 0; abierto = true; campo.texto = que.valor || ""; if (que.campo) { campo.tomar(); campo.campo.selectAll(); } }
    /** Si `alSi` devuelve un texto, es que algo está mal: se muestra y no se cierra. */
    function aceptar() { const v = campo.texto.trim(); cerrar(); if (alSi) alSi(v); }
    function cerrar() { campo.soltar(); abierto = false; }
    function accion(a) {
        if (a === "atras") cerrar(); else if (a === "izquierda" || a === "derecha" || a === "arriba" || a === "abajo") boton = 1 - boton;
        else if (a === "ok") { if (boton === 0) aceptar(); else cerrar(); }
    }
    Rectangle { anchors.fill: parent; color: "#CC0A0B0D" }
    MouseArea { anchors.fill: parent; hoverEnabled: true; acceptedButtons: Qt.AllButtons; onWheel: {} }
    Rectangle {
        anchors.centerIn: parent; width: Math.min(600, d.width - 40); height: col.implicitHeight + 60; radius: 24; color: "#14161A"; border { width: 1; color: "#252930" }
        Column {
            id: col
            x: 32; y: 30; width: parent.width - 64; spacing: 16
            Letra { width: parent.width; wrapMode: Text.Wrap; font.pixelSize: 23; font.weight: Font.Bold; text: d.p.titulo || "" }
            Letra { visible: text !== ""; width: parent.width; wrapMode: Text.Wrap; lineHeight: 1.2; color: "#A4AAB4"; text: d.p.texto || "" }
            Texto { id: campo; visible: !!d.p.campo; width: parent.width; titulo: ""; ejemplo: d.p.ejemplo || ""; oculto: !!d.p.oculto; numeros: !!d.p.numeros }
            Row {
                spacing: 12
                Boton { texto: d.p.si || "Aceptar"; marcado: control.conMouse ? !d.p.peligro : d.boton === 0; peligro: !!d.p.peligro; onTocado: d.aceptar() }
                Boton { visible: d.p.no !== ""; texto: d.p.no || "Cancelar"; marcado: !control.conMouse && d.boton === 1; onTocado: d.cerrar() }
            }
        }
    }
}
