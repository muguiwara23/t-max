import QtQuick
Rectangle {
    id: p
    signal salir()
    property string tipo: "xtream"
    property int fila: 1
    readonly property var campos: tipo === "xtream" ? [url, usuario, clave] : [url]
    readonly property int total: campos.length + 3 // tipo, campos, conectar, olvidar
    color: "#0A0B0D"
    onVisibleChanged: if (visible) {
        const f = cerebro.fuente;
        if (f.tipo) { tipo = f.tipo; url.texto = f.url || ""; usuario.texto = f.usuario || ""; clave.texto = f.clave || ""; }
        ir(1);
    } else quitar()
    function quitar() { url.soltar(); usuario.soltar(); clave.soltar(); }
    function ir(i) { quitar(); fila = Math.max(0, Math.min(total - 1, i)); if (fila >= 1 && fila <= campos.length) campos[fila - 1].tomar(); }
    function conectar() {
        if (!url.texto.trim()) return ir(1);
        cerebro.cargar(tipo === "xtream" ? { tipo: tipo, url: url.texto.trim(), usuario: usuario.texto.trim(), clave: clave.texto.trim() } : { tipo: tipo, url: url.texto.trim() });
        salir();
    }
    function accion(a) {
        if (a === "arriba") ir(fila - 1);
        else if (a === "abajo") ir(fila + 1);
        else if (a === "atras") salir();
        else if (fila === 0 && (a === "izquierda" || a === "derecha" || a === "ok")) tipo = tipo === "xtream" ? "m3u" : "xtream";
        else if (a === "ok") { if (fila === total - 1) { cerebro.olvidar(); salir(); } else if (fila === total - 2) conectar(); else ir(fila + 1); }
    }
    component Campo: Rectangle {
        property alias texto: e.text
        property string titulo
        property bool oculto: false
        signal tocado()
        function tomar() { e.forceActiveFocus(); }
        function soltar() { e.focus = false; }
        width: 640; height: 74; radius: 14; color: "#14161A"
        border.width: e.activeFocus ? 2 : 0; border.color: "#D7F36A"
        Letra { x: 18; y: 10; text: parent.titulo; font.pixelSize: 13; color: "#A4AAB4" }
        TextInput { id: e; x: 18; y: 32; width: parent.width - 36; color: "#F4F5F7"; font.family: "Manrope"; font.pixelSize: 18; clip: true; selectByMouse: true; selectionColor: "#5B6B1E"
            echoMode: parent.oculto ? TextInput.Password : TextInput.Normal; inputMethodHints: Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText }
        MouseArea { anchors.fill: parent; enabled: !e.activeFocus; onClicked: parent.tocado() }
    }
    Column {
        anchors.horizontalCenter: parent.horizontalCenter
        y: Math.max(24, (parent.height - height) / 2)
        spacing: 14
        Letra { text: "Tu lista"; font.pixelSize: 30; font.weight: Font.Bold }
        Letra { width: 640; wrapMode: Text.Wrap; color: "#A4AAB4"; text: "Se guarda solo en esta computadora. No toca las listas de tu T-Max normal." }
        Row {
            spacing: 10
            Boton { texto: "Xtream"; marcado: p.tipo === "xtream"; opacity: p.fila === 0 || marcado ? 1 : 0.7; onTocado: { p.tipo = "xtream"; p.ir(1); } }
            Boton { texto: "Lista M3U"; marcado: p.tipo === "m3u"; opacity: p.fila === 0 || marcado ? 1 : 0.7; onTocado: { p.tipo = "m3u"; p.ir(1); } }
        }
        Campo { id: url; titulo: p.tipo === "xtream" ? "Servidor (http://…)" : "Dirección de la lista"; onTocado: p.ir(1) }
        Campo { id: usuario; visible: p.tipo === "xtream"; titulo: "Usuario"; onTocado: p.ir(2) }
        Campo { id: clave; visible: p.tipo === "xtream"; titulo: "Contraseña"; oculto: true; onTocado: p.ir(3) }
        Row {
            spacing: 10
            Boton { texto: "Conectar"; marcado: p.fila === p.total - 2; onTocado: p.conectar() }
            Boton { texto: "Olvidar esta lista"; marcado: p.fila === p.total - 1; onTocado: { cerebro.olvidar(); p.salir(); } }
        }
    }
}
