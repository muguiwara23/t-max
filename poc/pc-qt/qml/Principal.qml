import QtQuick
import QtQuick.Window
import TMax 1.0

Window {
    id: r
    width: 1366; height: 768; minimumWidth: 320; minimumHeight: 180
    visible: true
    title: "T-Max Qt (prueba)"
    color: "#0A0B0D"

    property string modo: "casa"     // casa · completa · cuatro · flotante
    property string capa: ""         // lista · controles · control · fuente
    property bool verInfo: false
    property string zona: "lista"    // en casa: riel · lista
    property int riel: 0
    property int boton: 3
    property int actual: 0           // cuál de los 4 videos es el principal (o el elegido en "4 canales")
    property var canalDe: [null, null, null, null]
    readonly property var video: videos.count === 4 ? videos.itemAt(actual) : null
    readonly property var canal: canalDe[actual]
    property var antes: null         // posición de la ventana antes de hacerla flotante
    property string venia: "casa"

    readonly property var opcionesRiel: [
        { icono: "live", texto: "En vivo" }, { icono: "multi", texto: "4 canales" }, { icono: "control", texto: "Control" }, { icono: "plus", texto: "Tu lista" }, { icono: "close", texto: "Salir" }]
    readonly property var botones: [
        { icono: "list", texto: "Canales", hace: "lista" }, { icono: "audio", texto: "Audio", hace: "audio" }, { icono: "prev", texto: "Canal anterior", hace: "canalmenos" },
        { icono: video && video.estado === "pausa" ? "play" : "pause", texto: "Pausa", hace: "pausa", grande: true },
        { icono: "next", texto: "Canal siguiente", hace: "canalmas" }, { icono: "subtitles", texto: "Subtítulos", hace: "subtitulos" }, { icono: "multi", texto: "4 canales a la vez", hace: "cuatro" },
        { icono: "flotante", texto: "Ventana flotante", hace: "flotante" }, { icono: "info", texto: "Información", hace: "info" }, { icono: "collapse", texto: "Salir de pantalla completa", hace: "completa" }]

    // ---------- Qué hace cada acción ----------
    Connections { target: control; function onAccion(nombre, repetida) { r.accion(nombre, repetida); } }

    function ver(fila) {
        const c = cerebro.canales.canal(fila);
        if (!c.direccion) return;
        const l = canalDe.slice(); l[actual] = Object.assign({ fila: fila, grupo: cerebro.canales.grupo }, c); canalDe = l;
        video.ver(c.direccion);
    }
    function zapear(d) {
        if (!canal) return;
        if (cerebro.canales.grupo !== canal.grupo) cerebro.canales.abrirGrupo(canal.grupo);
        const n = cerebro.canales.cuantos;
        if (n) { ver((canal.fila + d + n) % n); lista.irA(canal.grupo, canal.fila); avisar(canal.numero + " · " + canal.nombre); }
    }
    function elegir(fila) {
        const c = cerebro.canales.canal(fila), mismo = canal && canal.direccion === c.direccion && video.estado !== "error";
        if (modo === "casa") { if (mismo) ponerModo("completa"); else ver(fila); }
        else { if (!mismo) ver(fila); capa = ""; }
    }
    function avisar(t) { aviso.text = t; aviso.visible = true; quitarAviso.restart(); }

    function ponerModo(m) {
        if (m === modo) return;
        const era = modo;
        if (m === "flotante") {
            venia = era === "cuatro" ? "completa" : era;
            if (era === "completa" || era === "cuatro") visibility = Window.Windowed;
            antes = { x: x, y: y, w: width, h: height };
        }
        if (era === "cuatro") for (let i = 0; i < 4; i++) if (i !== actual) { videos.itemAt(i).parar(); const l = canalDe.slice(); l[i] = null; canalDe = l; }
        modo = m; capa = ""; verInfo = m === "flotante" ? false : verInfo;
        if (m === "flotante") {
            flags = Qt.Window | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint;
            width = 480; height = 270;
            x = Screen.virtualX + Screen.width - 504; y = Screen.virtualY + Screen.height - 334;
            visibility = Window.Windowed;
        } else if (era === "flotante") {
            flags = Qt.Window;
            width = antes.w; height = antes.h; x = antes.x; y = antes.y;
        }
        if (m === "completa" || m === "cuatro") visibility = Window.FullScreen;
        else if (m === "casa") { visibility = Window.Windowed; zona = "lista"; if (canal) lista.irA(canal.grupo, canal.fila); }
    }
    function entrarRiel(i) {
        riel = i;
        if (i === 0) zona = "lista"; else if (i === 1) ponerModo("cuatro"); else if (i === 2) capa = "control"; else if (i === 3) capa = "fuente"; else Qt.quit();
    }

    function accion(a, repetida) {
        if (capa === "control") return pantallaControl.accion(a);
        if (capa === "fuente") return pantallaFuente.accion(a);
        if (repetida && a !== "arriba" && a !== "abajo" && a !== "izquierda" && a !== "derecha" && !a.startsWith("vol") && !a.startsWith("canal")) return;
        switch (a) { // valen en cualquier parte
        case "pausa": if (canal) { video.pausar(); if (modo === "completa") capa = "controles"; } return;
        case "info": verInfo = !verInfo; return;
        case "audio": case "subtitulos": if (canal) avisar(video.siguientePista(a === "audio" ? "audio" : "sub")); return;
        case "volmas": case "volmenos": if (canal) { video.volumen(a === "volmas" ? 5 : -5); avisar(a === "volmas" ? "Volumen +" : "Volumen −"); } return;
        case "cuatro": ponerModo(modo === "cuatro" ? "completa" : "cuatro"); return;
        case "flotante": if (canal) ponerModo(modo === "flotante" ? venia : "flotante"); return;
        case "completa": if (modo === "casa") { if (canal) ponerModo("completa"); } else ponerModo("casa"); return;
        case "menu": if (modo === "casa") zona = zona === "riel" ? "lista" : "riel"; else capa = "control"; return;
        }
        if (modo === "casa" && zona === "riel") {
            if (a === "arriba") riel = Math.max(0, riel - 1);
            else if (a === "abajo") riel = Math.min(opcionesRiel.length - 1, riel + 1);
            else if (a === "derecha") zona = "lista";
            else if (a === "ok") entrarRiel(riel);
            return;
        }
        if (modo === "casa" || capa === "lista") return accionLista(a);
        if (modo === "flotante") { if (a === "ok" || a === "atras") ponerModo(venia); else if (a === "canalmas" || a === "arriba") zapear(1); else if (a === "canalmenos" || a === "abajo") zapear(-1); return; }
        if (modo === "cuatro") {
            if (a === "izquierda" && actual % 2) actual--; else if (a === "derecha" && !(actual % 2)) actual++;
            else if (a === "arriba" && actual > 1) actual -= 2; else if (a === "abajo" && actual < 2) actual += 2;
            else if (a === "ok") abrirLista();
            else if (a === "canalmas") zapear(1); else if (a === "canalmenos") zapear(-1);
            else if (a === "atras") ponerModo(canal ? "completa" : "casa");
            return;
        }
        if (capa === "controles") {
            ocultar.restart();
            if (a === "izquierda") boton = Math.max(0, boton - 1); else if (a === "derecha") boton = Math.min(botones.length - 1, boton + 1);
            else if (a === "ok") tocar(botones[boton].hace); else if (a === "atras" || a === "arriba" || a === "abajo") capa = "";
            else if (a === "canalmas") zapear(1); else if (a === "canalmenos") zapear(-1);
            return;
        }
        if (a === "ok") { boton = 3; capa = "controles"; } else if (a === "arriba" || a === "canalmas") zapear(1); else if (a === "abajo" || a === "canalmenos") zapear(-1);
        else if (a === "izquierda") abrirLista(); else if (a === "atras") ponerModo("casa");
    }
    function abrirLista() { if (canal) lista.irA(canal.grupo, canal.fila); capa = "lista"; }
    function tocar(que) {
        ocultar.restart();
        if (que === "lista") abrirLista(); else if (que === "canalmas") zapear(1); else if (que === "canalmenos") zapear(-1); else accion(que, false);
    }
    function accionLista(a) {
        if (a === "arriba") lista.mover(-1); else if (a === "abajo") lista.mover(1);
        else if (a === "canalmas") lista.pagina(-1); else if (a === "canalmenos") lista.pagina(1);
        else if (a === "ok") { if (lista.zona === "grupos") { if (cerebro.grupos.cuantos) lista.entrar(); else if (modo === "casa") capa = "fuente"; } else elegir(lista.canalActual); }
        else if (a === "derecha") { if (lista.zona === "grupos") { if (cerebro.grupos.cuantos) lista.entrar(); } else if (modo !== "casa") capa = ""; }
        else if (a === "izquierda" || a === "atras") { if (lista.zona === "canales") lista.zona = "grupos"; else if (modo !== "casa") capa = ""; else zona = "riel"; }
    }

    // ---------- Los videos: siempre los mismos, solo cambian de lugar ----------
    Rectangle { anchors.fill: parent; color: "#000"; visible: r.modo !== "casa" }
    Rectangle { id: marco; visible: r.modo === "casa"; x: 554; y: 84; width: parent.width - x - 24; height: Math.min(width * 9 / 16, parent.height - 230); radius: 6; color: "#000" }
    Repeater {
        id: videos
        model: 4
        Video {
            id: v
            required property int index
            readonly property bool principal: index === r.actual
            readonly property bool enCuatro: r.modo === "cuatro"
            visible: enCuatro || principal
            silencio: !principal
            x: enCuatro ? (index % 2) * r.width / 2 : r.modo === "casa" ? marco.x : 0
            y: enCuatro ? Math.floor(index / 2) * r.height / 2 : r.modo === "casa" ? marco.y : 0
            width: enCuatro ? r.width / 2 : r.modo === "casa" ? marco.width : r.width
            height: enCuatro ? r.height / 2 : r.modo === "casa" ? marco.height : r.height
            Letra { anchors.centerIn: parent; width: Math.min(implicitWidth, parent.width - 40); text: v.estado === "quieto" ? (v.enCuatro ? "OK para elegir canal" : "Elige un canal") : v.mensaje; visible: text !== "" && v.estado !== "viendo"; color: "#A4AAB4" }
            Rectangle { anchors.fill: parent; color: "transparent"; border { width: 4; color: "#D7F36A" } visible: v.enCuatro && v.principal && r.capa === "" }
            Rectangle {
                visible: v.enCuatro && r.canalDe[v.index] !== null
                x: 14; y: 14; height: 32; width: n.implicitWidth + 24; radius: 16; color: "#121418E6"
                Letra { id: n; anchors.centerIn: parent; font.pixelSize: 14; text: r.canalDe[v.index] ? r.canalDe[v.index].nombre : "" }
            }
            MouseArea {
                anchors.fill: parent
                property point desde
                onPressed: (e) => desde = Qt.point(e.x, e.y)
                onPositionChanged: (e) => { if (r.modo === "flotante" && pressed && Math.abs(e.x - desde.x) + Math.abs(e.y - desde.y) > 8) r.startSystemMove(); }
                onClicked: {
                    if (r.modo === "cuatro") { if (r.capa === "lista") r.capa = ""; else if (v.principal) r.abrirLista(); else r.actual = v.index; }
                    else if (r.modo === "completa") { if (r.capa === "") { r.capa = "controles"; } else r.capa = ""; }
                }
                onDoubleClicked: { if (r.modo === "flotante") r.ponerModo(r.venia); else if (r.modo !== "cuatro" && r.canal) r.ponerModo(r.modo === "casa" ? "completa" : "casa"); }
            }
        }
    }

    // ---------- Pantalla principal ----------
    Rectangle {
        visible: r.modo === "casa"
        x: 16; y: 16; width: 92; height: parent.height - 32; radius: 20; color: "#14161A"
        Column {
            anchors { top: parent.top; topMargin: 14; horizontalCenter: parent.horizontalCenter }
            spacing: 6
            Repeater {
                model: r.opcionesRiel
                Rectangle {
                    required property var modelData
                    required property int index
                    readonly property bool marcado: r.zona === "riel" && r.riel === index
                    width: 80; height: 66; radius: 14; color: marcado ? "#D7F36A" : "transparent"
                    Column {
                        anchors.centerIn: parent; spacing: 4
                        Icono { nombre: modelData.icono; color: marcado ? "#0A0B0D" : "#F4F5F7"; anchors.horizontalCenter: parent.horizontalCenter }
                        Letra { text: modelData.texto; font.pixelSize: 12; color: marcado ? "#0A0B0D" : "#A4AAB4"; anchors.horizontalCenter: parent.horizontalCenter }
                    }
                    MouseArea { anchors.fill: parent; onClicked: r.entrarRiel(index) }
                }
            }
        }
    }
    Lista {
        id: lista
        visible: r.modo === "casa" || r.capa === "lista"
        x: r.modo === "casa" ? 120 : 24; y: r.modo === "casa" ? 16 : 24
        width: 414; height: parent.height - 2 * y
        color: r.modo === "casa" ? "#14161A" : "#E6121418"
        activa: r.capa === "lista" || (r.zona === "lista" && r.capa === "")
        viendo: r.canal ? r.canal.direccion : ""
        onElegir: (fila) => r.elegir(fila)
        Column {
            visible: cerebro.grupos.cuantos === 0
            anchors.centerIn: parent; spacing: 16
            Letra { width: 340; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"; text: cerebro.mensaje || "Agrega tu lista para empezar." }
            Boton { anchors.horizontalCenter: parent.horizontalCenter; visible: !cerebro.cargando; texto: "Agregar tu lista"; icono: "plus"; marcado: true; onTocado: r.capa = "fuente" }
        }
    }
    Letra { visible: r.modo === "casa"; x: marco.x; y: 30; width: marco.width; font.pixelSize: 26; font.weight: Font.Bold; text: r.canal ? r.canal.numero + " · " + r.canal.nombre : "TV en vivo" }
    Column {
        visible: r.modo === "casa"
        x: marco.x; y: marco.y + marco.height + 18; width: marco.width; spacing: 10
        Letra { width: parent.width; color: "#A4AAB4"; text: cerebro.mensaje }
        Letra { width: parent.width; color: "#6C727C"; font.pixelSize: 14; wrapMode: Text.Wrap; text: "OK: ver · OK otra vez: pantalla completa · G: 4 canales · P: ventana flotante · I: información · M: menú" }
    }

    // ---------- Encima del video ----------
    Rectangle {
        visible: r.capa === "controles" && r.modo === "completa"
        anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
        height: 260
        gradient: Gradient { GradientStop { position: 0; color: "#00000000" } GradientStop { position: 1; color: "#E6000000" } }
        Letra { x: 48; y: 84; width: parent.width - 96; font.pixelSize: 26; font.weight: Font.Bold; text: r.canal ? r.canal.numero + " · " + r.canal.nombre : "" }
        Row {
            anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 56 }
            spacing: 16
            Repeater {
                model: r.botones
                Boton {
                    required property var modelData
                    required property int index
                    icono: modelData.icono; grande: !!modelData.grande; marcado: index === r.boton
                    anchors.verticalCenter: parent.verticalCenter
                    onTocado: { r.boton = index; r.tocar(modelData.hace); }
                }
            }
        }
        Letra { anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 22 } font.pixelSize: 14; color: "#A4AAB4"; text: r.botones[r.boton].texto }
    }
    Rectangle {
        visible: r.verInfo && r.canal !== null && r.capa !== "control" && r.capa !== "fuente"
        anchors { right: parent.right; top: parent.top; margins: 24 }
        width: 430; height: datos.implicitHeight + 36; radius: 20; color: "#E6121418"
        Column {
            id: datos
            x: 20; y: 18; width: parent.width - 40; spacing: 6
            property var d: ({})
            Timer { interval: 1000; repeat: true; running: r.verInfo; triggeredOnStart: true; onTriggered: datos.d = r.video ? r.video.datos() : {} }
            Repeater {
                model: [["Imagen", "imagen"], ["Cuadros", "cuadros"], ["Video", "video"], ["Audio", "audio"], ["Decodifica", "decodifica"], ["Perdidos", "perdidos"], ["Color", "color"], ["Reserva", "reserva"]]
                Row {
                    required property var modelData
                    Letra { width: 96; text: modelData[0]; color: "#A4AAB4"; font.pixelSize: 14 }
                    Letra { width: 290; text: datos.d[modelData[1]] || "—"; font.pixelSize: 14; wrapMode: Text.Wrap }
                }
            }
        }
    }
    Rectangle {
        visible: aviso.visible && r.modo !== "flotante"
        anchors { horizontalCenter: parent.horizontalCenter; top: parent.top; topMargin: 32 }
        width: aviso.implicitWidth + 48; height: 48; radius: 24; color: "#E6121418"
        Letra { id: aviso; visible: false; anchors.centerIn: parent; font.weight: Font.DemiBold }
    }
    Timer { id: quitarAviso; interval: 2500; onTriggered: aviso.visible = false }
    Timer { id: ocultar; interval: 6000; running: r.capa === "controles"; onTriggered: if (r.capa === "controles" && r.video && r.video.estado !== "pausa") r.capa = "" }

    PantallaControl { id: pantallaControl; anchors.fill: parent; visible: r.capa === "control"; onSalir: { r.capa = ""; r.zona = "lista"; } }
    PantallaFuente { id: pantallaFuente; anchors.fill: parent; visible: r.capa === "fuente"; onSalir: { r.capa = ""; r.zona = "lista"; } }
    Loader { active: prueba.lista !== ""; source: active ? "PruebaAuto.qml" : ""; onLoaded: item.r = r }
}
