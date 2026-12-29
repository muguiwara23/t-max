import QtQuick
// Un cuadro para escribir. Clic derecho pega.
Rectangle {
    id: c
    property alias texto: e.text
    property alias campo: e
    property string titulo
    property string ejemplo
    property bool oculto: false
    property bool numeros: false
    signal tocado()
    signal siguiente()
    signal anterior()
    function tomar() { e.forceActiveFocus(); }
    function soltar() { e.focus = false; }
    height: titulo ? 70 : 52; radius: 14; color: "#14161A"
    border { width: e.activeFocus ? 2 : 1; color: e.activeFocus ? tema.acento : "#252930" }
    Letra { visible: c.titulo !== ""; x: 18; y: 9; text: c.titulo; font.pixelSize: 13; color: "#A4AAB4" }
    Letra { visible: e.text === "" && c.ejemplo !== ""; anchors.fill: e; text: c.ejemplo; font.pixelSize: 18; color: "#4A505A" }
    TextInput {
        id: e
        x: 18; y: c.titulo ? 31 : 13; width: parent.width - 36; color: "#F4F5F7"; font.family: "Manrope"; font.pixelSize: 18; clip: true; selectByMouse: true; selectionColor: "#5B6B1E"
        echoMode: c.oculto ? TextInput.Password : TextInput.Normal
        inputMethodHints: (c.numeros ? Qt.ImhDigitsOnly : Qt.ImhNone) | Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText
        Keys.onTabPressed: c.siguiente(); Keys.onBacktabPressed: c.anterior()
    }
    MouseArea { anchors.fill: parent; enabled: !e.activeFocus; cursorShape: Qt.IBeamCursor; onClicked: { c.tocado(); e.forceActiveFocus(); } }
    MouseArea { anchors.fill: parent; acceptedButtons: Qt.RightButton; onClicked: { c.tocado(); e.forceActiveFocus(); e.paste(); } }
}
