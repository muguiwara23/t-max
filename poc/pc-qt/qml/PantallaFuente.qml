import QtQuick
// Agregar o editar una lista.
Rectangle {
    id: p
    signal salir()
    signal guardada(string id)
    property string editando // id, o vacío si es nueva
    property string tipo: "xtream"
    property bool mas: false // opciones de Stalker que casi nadie necesita
    property int fila: 0
    property string error
    property bool compartir: false // Jellyfin: avisarle al servidor lo que se ve
    property bool entrando: false
    readonly property var campos: tipo === "xtream" ? [nombre, servidor, usuario, clave, guia] : tipo === "jellyfin" ? [nombre, servidor, usuario, clave] : tipo === "m3u" ? [nombre, m3u, guia] : mas ? [nombre, servidor, mac, serie, zona, aparato1, aparato2, firma1, firma2, portalUsuario, portalClave, guia] : [nombre, servidor, mac]
    readonly property var extras: tipo === "stalker" ? (mas ? ["mas", "generar", "guardar"] : ["mas", "guardar"]) : tipo === "jellyfin" ? ["compartir", "guardar"] : ["guardar"]
    readonly property int total: 1 + campos.length + extras.length
    readonly property string boton: fila > campos.length ? extras[fila - campos.length - 1] : ""
    readonly property var tipos: ["xtream", "m3u", "stalker", "jellyfin"]
    readonly property var todos: ({ nombre: nombre, servidor: servidor, usuario: usuario, clave: clave, m3u: m3u, guia: guia, mac: mac, serie: serie, zona: zona, aparato1: aparato1, aparato2: aparato2, firma1: firma1, firma2: firma2, portalUsuario: portalUsuario, portalClave: portalClave })
    color: "#0A0B0D"
    onVisibleChanged: if (!visible) quitar()
    function abrir(id) {
        editando = id; error = ""; mas = false; compartir = false; entrando = false;
        for (const k in todos) todos[k].texto = "";
        if (!id) { tipo = "xtream"; return ir(1); }
        cerebro.pedir("datosLista", [id], (d) => { p.tipo = d.tipo; p.compartir = !!d.compartir; for (const k in p.todos) p.todos[k].texto = d[k] || ""; p.mas = d.tipo === "stalker" && !!(d.serie || d.aparato1 || d.aparato2 || d.firma1 || d.portalUsuario || d.guia || d.zona); p.ir(1); });
    }
    function quitar() { for (const k in todos) todos[k].soltar(); }
    function ir(i) { quitar(); fila = Math.max(0, Math.min(total - 1, i)); if (fila >= 1 && fila <= campos.length) campos[fila - 1].tomar(); }
    function falta(c, t) { error = t; ir(campos.indexOf(c) + 1); }
    function guardar() {
        if (entrando) return;
        const d = { id: editando || undefined, tipo: tipo };
        for (const k in todos) if (campos.indexOf(todos[k]) >= 0 || (editando && todos[k].texto)) d[k] = todos[k].texto.trim();
        if (tipo === "m3u" ? !d.m3u : !d.servidor) return falta(tipo === "m3u" ? m3u : servidor, tipo === "stalker" ? "Falta la dirección del portal." : "Falta la dirección.");
        if (tipo === "stalker") {
            const h = d.mac.toUpperCase().replace(/[^0-9A-F]/g, "");
            if (h.length !== 12) return falta(mac, "La MAC son 12 letras y números, por ejemplo 00:1A:79:00:00:00.");
            d.mac = h.match(/../g).join(":");
        }
        if (tipo === "jellyfin") {
            if (!d.usuario) return falta(usuario, "Falta el usuario de tu Jellyfin.");
            d.clave = clave.texto; d.compartir = compartir; error = ""; entrando = true; // la contraseña, tal como se escribió
        } else if (!d.nombre) d.nombre = tipo === "stalker" ? "Mi portal" : tipo === "m3u" ? "Mi lista M3U" : "Mi Xtream";
        cerebro.pedir("guardarLista", [d], (id) => { p.entrando = false; p.guardada(id); }, (e) => { p.entrando = false; p.error = e; });
    }
    function generar() {
        cerebro.pedir("aparatos", [mac.texto], (r) => { if (!r) return p.falta(mac, "Primero escribe la MAC completa."); aparato1.texto = r.deviceId1; aparato2.texto = r.deviceId2; });
    }
    function tocar(b) { if (b === "guardar") guardar(); else if (b === "compartir") compartir = !compartir; else if (b === "generar") generar(); else { mas = !mas; ir(4); } }
    function accion(a) {
        if (a === "arriba") ir(fila - 1); else if (a === "abajo") ir(fila + 1); else if (a === "atras") salir();
        else if (fila === 0 && !editando && (a === "izquierda" || a === "derecha" || a === "ok")) tipo = tipos[(tipos.indexOf(tipo) + (a === "izquierda" ? tipos.length - 1 : 1)) % tipos.length];
        else if (a === "ok") { if (boton) tocar(boton); else if (fila === campos.length && tipo !== "stalker") guardar(); else ir(fila + 1); }
        else if (boton && a === "izquierda") ir(Math.max(campos.length + 1, fila - 1)); else if (boton && a === "derecha") ir(fila + 1);
    }
    component Campo: Texto {
        id: cc
        property bool medio: false
        visible: p.campos.indexOf(this) >= 0
        width: medio ? 334 : 680
        onTocado: p.ir(p.campos.indexOf(cc) + 1); onSiguiente: p.ir(p.fila + 1); onAnterior: p.ir(p.fila - 1)
    }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} }
    Boton { x: 24; y: 24; icono: "back"; onTocado: p.salir() }
    Flickable {
        anchors.fill: parent; anchors.leftMargin: 90; anchors.rightMargin: 90; contentHeight: col.height + 48; clip: true; boundsBehavior: Flickable.StopAtBounds
        Column {
            id: col
            anchors.horizontalCenter: parent.horizontalCenter
            y: Math.max(20, (p.height - height) / 2); spacing: 12
            Letra { text: p.editando ? "Editar lista" : "Agregar lista"; font.pixelSize: 30; font.weight: Font.Bold }
            Letra { width: 680; wrapMode: Text.Wrap; color: "#A4AAB4"; text: "Se guarda solo en esta computadora. Clic derecho en un cuadro para pegar." }
            Row {
                visible: !p.editando; spacing: 10
                Repeater { model: ["Xtream", "Lista M3U", "Portal Stalker", "Jellyfin"]; Boton { required property string modelData; required property int index; texto: modelData; marcado: p.tipo === p.tipos[index]; border { width: p.fila === 0 && marcado && !control.conMouse ? 3 : 0; color: "#F4F5F7" } onTocado: { p.tipo = p.tipos[index]; p.ir(1); } } }
            }
            Flow {
                width: 680; spacing: 12
                Campo { id: nombre; titulo: "Nombre"; ejemplo: "Como quieras llamarla" }
                Campo { id: servidor; titulo: p.tipo === "stalker" ? "Dirección del portal" : "Servidor"; ejemplo: p.tipo === "stalker" ? "http://portal/c/" : p.tipo === "jellyfin" ? "http://tu-servidor:8096" : "http://servidor:puerto" }
                Campo { id: m3u; titulo: "Dirección de la lista"; ejemplo: "http://…/lista.m3u" }
                Campo { id: usuario; medio: true; titulo: "Usuario" }
                Campo { id: clave; medio: true; titulo: p.tipo === "jellyfin" && p.editando ? "Contraseña (vacía = la misma)" : "Contraseña"; oculto: true }
                Campo { id: mac; titulo: "MAC"; ejemplo: "00:1A:79:00:00:00" }
                Campo { id: serie; medio: true; titulo: "Número de serie (SN)" }
                Campo { id: zona; medio: true; titulo: "Zona horaria"; ejemplo: "La de esta computadora" }
                Campo { id: aparato1; medio: true; titulo: "Device ID 1" }
                Campo { id: aparato2; medio: true; titulo: "Device ID 2" }
                Campo { id: firma1; medio: true; titulo: "Firma (signature)" }
                Campo { id: firma2; medio: true; titulo: "Firma 2" }
                Campo { id: portalUsuario; medio: true; titulo: "Usuario del portal" }
                Campo { id: portalClave; medio: true; titulo: "Contraseña del portal"; oculto: true }
                Campo { id: guia; titulo: "Guía XMLTV aparte (opcional)"; ejemplo: p.tipo === "stalker" ? "Vacío = la guía del portal" : p.tipo === "m3u" ? "Vacío = la que traiga la lista" : "Vacío = la del servidor" }
            }
            Letra { visible: p.tipo === "jellyfin"; width: 680; wrapMode: Text.Wrap; font.pixelSize: 14; lineHeight: 1.15; color: "#A4AAB4"; text: "Tus películas y series aparecen en sus secciones. La contraseña se usa una vez para entrar y no se guarda; el permiso se puede quitar desde tu servidor (Panel → Dispositivos).\n\nCompartir lo visto: lo que veas, dónde te quedaste y tus favoritos se mandan a tu servidor, y se traen los de tus otros aparatos. Solo con el perfil que usas ahora." }
            Boton { visible: p.tipo === "jellyfin"; icono: "check"; texto: p.compartir ? "Compartir lo visto con Jellyfin: sí" : "Compartir lo visto con Jellyfin: no"; puesto: p.compartir; marcado: p.boton === "compartir" && !control.conMouse; onTocado: p.tocar("compartir") }
            Letra { visible: p.error !== ""; width: 680; wrapMode: Text.Wrap; color: "#FBBF24"; text: p.error }
            Row {
                spacing: 10
                Boton { visible: p.tipo === "stalker"; texto: p.mas ? "Menos opciones" : "Más opciones"; marcado: p.boton === "mas" && !control.conMouse; onTocado: p.tocar("mas") }
                Boton { visible: p.tipo === "stalker" && p.mas; texto: "Generar Device ID"; marcado: p.boton === "generar" && !control.conMouse; onTocado: p.tocar("generar") }
                Boton { texto: p.entrando ? "Entrando a Jellyfin…" : "Guardar y actualizar"; marcado: control.conMouse || p.boton === "guardar"; onTocado: p.guardar() }
            }
        }
    }
}
