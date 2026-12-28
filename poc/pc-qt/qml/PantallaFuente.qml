import QtQuick
Rectangle {
    id: p
    signal salir()
    property string tipo: "xtream"
    property bool mas: false // opciones de Stalker que casi nadie necesita
    property int fila: 1
    property string error
    readonly property var campos: tipo === "xtream" ? [url, usuario, clave] : tipo === "m3u" ? [url] : mas ? [url, mac, serie, guia, aparato1, aparato2, usuario, clave] : [url, mac]
    readonly property var extras: tipo === "stalker" ? ["mas", "conectar", "olvidar"] : ["conectar", "olvidar"]
    readonly property int total: 1 + campos.length + extras.length // tipo, campos, botones
    readonly property string boton: fila > campos.length ? extras[fila - campos.length - 1] : ""
    readonly property var tipos: ["xtream", "m3u", "stalker"]
    color: "#0A0B0D"
    onVisibleChanged: if (visible) { poner(cerebro.fuente.tipo || "xtream"); ir(1); } else quitar()
    /** Cambia de tipo y trae lo último que se escribió de ese tipo. */
    function poner(t) {
        const f = cerebro.guardada(t);
        tipo = t; error = "";
        url.texto = f.url || ""; usuario.texto = f.usuario || ""; clave.texto = f.clave || ""; mac.texto = f.mac || "";
        serie.texto = f.serie || ""; aparato1.texto = f.aparato1 || ""; aparato2.texto = f.aparato2 || ""; guia.texto = f.guia || "";
        mas = t === "stalker" && !!(f.serie || f.aparato1 || f.aparato2 || f.guia || f.usuario || f.clave);
    }
    function quitar() { for (const c of [url, usuario, clave, mac, serie, aparato1, aparato2, guia]) c.soltar(); }
    function ir(i) { quitar(); fila = Math.max(0, Math.min(total - 1, i)); if (fila >= 1 && fila <= campos.length) campos[fila - 1].tomar(); }
    function aCampo(c) { ir(campos.indexOf(c) + 1); }
    function conectar() {
        const f = { tipo: tipo, url: url.texto.trim() };
        if (!f.url) { error = tipo === "stalker" ? "Falta la dirección del portal." : "Falta la dirección."; return ir(1); }
        if (tipo === "stalker") {
            const h = mac.texto.toUpperCase().replace(/[^0-9A-F]/g, "");
            if (h.length !== 12) { error = "La MAC son 12 letras y números, por ejemplo 00:1A:79:00:00:00."; return ir(2); }
            f.mac = h.match(/../g).join(":");
            for (const [k, c] of [["serie", serie], ["aparato1", aparato1], ["aparato2", aparato2], ["guia", guia]]) if (c.texto.trim()) f[k] = c.texto.trim();
        }
        if (tipo !== "m3u") { if (usuario.texto.trim()) f.usuario = usuario.texto.trim(); if (clave.texto.trim()) f.clave = clave.texto.trim(); }
        cerebro.cargar(f);
        salir();
    }
    function tocar(b) {
        if (b === "conectar") conectar(); else if (b === "mas") { mas = !mas; if (!mas) ir(3); else ir(3); }
        else { cerebro.olvidar(); salir(); }
    }
    function accion(a) {
        if (a === "arriba") ir(fila - 1);
        else if (a === "abajo") ir(fila + 1);
        else if (a === "atras") salir();
        else if (fila === 0 && (a === "izquierda" || a === "derecha" || a === "ok")) poner(tipos[(tipos.indexOf(tipo) + (a === "izquierda" ? 2 : 1)) % 3]);
        else if (a === "ok") { if (boton) tocar(boton); else if (fila === campos.length) conectar(); else ir(fila + 1); }
    }
    component Campo: Rectangle {
        id: campo
        property alias texto: e.text
        property string titulo
        property bool oculto: false
        property bool medio: false
        function tomar() { e.forceActiveFocus(); }
        function soltar() { e.focus = false; }
        visible: p.campos.indexOf(this) >= 0
        width: medio ? 314 : 640; height: 70; radius: 14; color: "#14161A"
        border.width: e.activeFocus ? 2 : 0; border.color: "#D7F36A"
        Letra { x: 18; y: 9; text: parent.titulo; font.pixelSize: 13; color: "#A4AAB4" }
        TextInput { id: e; x: 18; y: 31; width: parent.width - 36; color: "#F4F5F7"; font.family: "Manrope"; font.pixelSize: 18; clip: true; selectByMouse: true; selectionColor: "#5B6B1E"
            echoMode: parent.oculto ? TextInput.Password : TextInput.Normal; inputMethodHints: Qt.ImhNoAutoUppercase | Qt.ImhNoPredictiveText
            Keys.onTabPressed: p.ir(p.fila + 1); Keys.onBacktabPressed: p.ir(p.fila - 1) }
        MouseArea { anchors.fill: parent; enabled: !e.activeFocus; cursorShape: Qt.IBeamCursor; onClicked: p.aCampo(campo) }
        MouseArea { anchors.fill: parent; acceptedButtons: Qt.RightButton; onClicked: { p.aCampo(campo); e.paste(); } } // clic derecho pega
    }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} } // lo de atrás no recibe clics
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.salir() }
    Column {
        anchors.horizontalCenter: parent.horizontalCenter
        y: Math.max(20, (parent.height - height) / 2)
        spacing: 12
        Letra { text: "Tu lista"; font.pixelSize: 30; font.weight: Font.Bold }
        Letra { width: 640; wrapMode: Text.Wrap; color: "#A4AAB4"; text: "Se guarda solo en esta computadora. No toca las listas de tu T-Max normal. Clic derecho en un cuadro para pegar." }
        Row {
            spacing: 10
            Repeater {
                model: ["Xtream", "Lista M3U", "Portal Stalker"]
                Boton { required property string modelData; required property int index; texto: modelData; marcado: p.tipo === p.tipos[index]; border { width: p.fila === 0 && marcado && !control.conMouse ? 3 : 0; color: "#F4F5F7" } onTocado: { p.poner(p.tipos[index]); p.ir(1); } }
            }
        }
        Flow {
            width: 640; spacing: 12
            Campo { id: url; titulo: p.tipo === "xtream" ? "Servidor (http://…)" : p.tipo === "m3u" ? "Dirección de la lista" : "Dirección del portal (http://…/c/)" }
            Campo { id: mac; titulo: "MAC (00:1A:79:…)" }
            Campo { id: serie; medio: true; titulo: "Número de serie" }
            Campo { id: guia; medio: true; titulo: "Guía XMLTV aparte (dirección)" }
            Campo { id: aparato1; medio: true; titulo: "Device ID 1" }
            Campo { id: aparato2; medio: true; titulo: "Device ID 2" }
            Campo { id: usuario; medio: p.tipo === "stalker"; titulo: p.tipo === "stalker" ? "Usuario (si el portal lo pide)" : "Usuario" }
            Campo { id: clave; medio: p.tipo === "stalker"; titulo: "Contraseña"; oculto: true }
        }
        Letra { visible: p.error !== ""; width: 640; wrapMode: Text.Wrap; color: "#FBBF24"; text: p.error }
        Row {
            spacing: 10
            Boton { visible: p.tipo === "stalker"; texto: p.mas ? "Menos opciones" : "Más opciones"; marcado: p.boton === "mas" && !control.conMouse; onTocado: p.tocar("mas") }
            Boton { texto: "Conectar"; marcado: control.conMouse || p.boton === "conectar"; onTocado: p.conectar() }
            Boton { texto: "Olvidar esta lista"; marcado: p.boton === "olvidar" && !control.conMouse; onTocado: p.tocar("olvidar") }
        }
    }
}
