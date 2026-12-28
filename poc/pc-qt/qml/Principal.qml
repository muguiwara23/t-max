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
    property string capa: ""         // lista · controles · guia · control · fuente · cierre
    property string seccion: "vivo"  // vivo · peliculas · series
    property bool enFicha: false     // la ficha de una película o serie está abierta
    readonly property var peli: controlesVod.peli
    readonly property bool enVivo: enCasa && seccion === "vivo"
    /** Hay algo sonando: un canal, una película o un episodio. */
    readonly property bool suena: !!video && video.direccion !== ""
    property int ventanaDeCasa: Window.Windowed // para regresar a maximizada si así estaba
    property bool verInfo: false
    property string zona: "lista"    // en casa: riel · lista
    property int riel: 0
    property int boton: 0
    readonly property int botonPausa: botones.findIndex((b) => b.hace === "pausa")
    property double ahora: Date.now()
    readonly property bool enCasa: modo === "casa" && capa !== "guia"
    readonly property var programa: { cerebro.versionGuia; return canal ? cerebro.programaEn(canal.canalId, ahora) : ({}); }
    Timer { interval: 20000; repeat: true; running: true; onTriggered: r.ahora = Date.now() }
    property int actual: 0           // cuál de los 4 videos es el principal (o el elegido en "4 canales")
    property var canalDe: [null, null, null, null]
    readonly property var video: videos.count === 4 ? videos.itemAt(actual) : null
    readonly property var canal: canalDe[actual]
    property var antes: null         // posición de la ventana antes de hacerla flotante
    property string venia: "casa"
    property int nivel: control.leerAjuste("volumen", 100)
    property bool mudo: false
    onNivelChanged: guardarNivel.restart()
    Timer { id: guardarNivel; interval: 800; onTriggered: control.guardarAjuste("volumen", r.nivel) }
    /** El mouse se movió hace poco: se ven los botones que son para él. */
    property bool ratonVivo: false
    property double cambioModo: 0
    readonly property bool favorito: { avance.versionCanales; return !!canal && avance.esFavorito(cerebro.claveFuente, canal.clave); }
    /** Algún video viene de un portal Stalker: hay que mandarle la señal de vida. */
    readonly property bool usaPortal: { for (let i = 0; i < videos.count; i++) { const v = videos.itemAt(i); if (v && v.direccion.startsWith("tmax:")) return true; } return false; }
    onUsaPortalChanged: cerebro.viendoPortal(usaPortal)
    // Un canal cuenta como visto a los 5 segundos: pasar de largo no llena "Recientes".
    Timer { interval: 5000; running: !!r.canal && !r.peli && !!r.video && r.video.estado === "viendo"; onTriggered: avance.reciente(cerebro.claveFuente, r.canal.clave) }

    readonly property var opcionesRiel: [
        { icono: "live", texto: "En vivo", hace: "vivo" }, { icono: "movies", texto: "Películas", hace: "peliculas" }, { icono: "series", texto: "Series", hace: "series" }, { icono: "guia", texto: "Guía", hace: "guia" }, { icono: "multi", texto: "4 canales", hace: "cuatro" }, { icono: "control", texto: "Control", hace: "control" }, { icono: "plus", texto: "Tu lista", hace: "fuente" }, { icono: "close", texto: "Salir", hace: "salir" }]
    readonly property var botones: [
        { icono: "list", texto: "Canales", hace: "lista" }, { icono: "guia", texto: "Guía", hace: "guia" }, { icono: "star", texto: favorito ? "Quitar de Favoritos" : "Agregar a Favoritos", hace: "favorito", puesto: favorito }, { icono: "pistas", texto: "Audio", hace: "audio" }, { icono: "prev", texto: "Canal anterior", hace: "canalmenos" },
        { icono: video && video.estado === "pausa" ? "play" : "pause", texto: "Pausa", hace: "pausa", grande: true },
        { icono: "next", texto: "Canal siguiente", hace: "canalmas" }, { icono: "subtitles", texto: "Subtítulos", hace: "subtitulos" }, { icono: "multi", texto: "4 canales a la vez", hace: "cuatro" },
        { icono: "flotante", texto: "Ventana flotante", hace: "flotante" }, { icono: "info", texto: "Información", hace: "info" }, { icono: "collapse", texto: "Salir de pantalla completa", hace: "completa" }]

    // ---------- Secciones y películas ----------
    function cambiarSeccion(s) {
        if (s === seccion) return;
        registro.paso("sección " + s);
        const era = seccion;
        enFicha = false; pantallaVod.soltarTexto();
        seccion = s;
        // El canal se detiene al salir de En vivo y vuelve solo al regresar.
        if (era === "vivo") { if (canal) video.parar(); } else if (s === "vivo" && canal) video.ver(canal.direccion);
        if (s !== "vivo") pantallaVod.entrar(s === "peliculas" ? "m" : "s");
    }
    function verPelicula(p, l, i) {
        registro.paso("reproducir " + (p.tipo === "e" ? "episodio" : "película"));
        controlesVod.empezar(p, l, i);
        if (modo !== "completa") ponerModo("completa");
    }
    function cerrarPelicula() {
        const serie = peli && peli.tipo === "e" ? peli.id : "";
        controlesVod.terminar();
        ponerModo("casa");
        if (serie) ficha.irAEpisodio(ficha.toca ? ficha.toca.episode.id : serie);
    }
    onClosing: { controlesVod.guardar(false); registro.paso("cerrar"); }

    // ---------- Qué hace cada acción ----------
    Connections { target: control; function onAccion(nombre, repetida) { r.accion(nombre, repetida); } }

    function ver(fila) {
        const c = cerebro.canales.canal(fila);
        if (!c.direccion) return;
        const l = canalDe.slice(); l[actual] = Object.assign({ fila: fila, grupo: cerebro.canales.grupo }, c); canalDe = l;
        video.ver(c.direccion);
    }
    /** Abre el grupo del canal que se ve y dice en qué fila está (Favoritos y Recientes pudieron cambiar). */
    function filaDeCanal() {
        if (cerebro.canales.grupo !== canal.grupo) cerebro.canales.abrirGrupo(canal.grupo);
        const f = cerebro.canales.filaDe(canal.clave);
        return f >= 0 ? f : Math.min(canal.fila, Math.max(0, cerebro.canales.cuantos - 1));
    }
    function alCanal() { if (canal) lista.irA(canal.grupo, filaDeCanal()); }
    function marcarFavorito(c) {
        if (!c || !c.clave) return;
        const si = !avance.esFavorito(cerebro.claveFuente, c.clave);
        avance.favorito(cerebro.claveFuente, c.clave, si);
        avisar(c.nombre + (si ? " está en Favoritos" : " ya no está en Favoritos"));
    }
    function subir(d) { mudo = false; nivel = Math.max(0, Math.min(100, nivel + d)); avisar("Volumen " + nivel); }
    function abrirPistas(tipo) {
        const l = video ? video.pistas(tipo) : [];
        if (l.length < 2) avisar(tipo === "sub" ? "No trae subtítulos" : "Solo trae un audio"); else menuPistas.abrir(tipo, l);
    }
    Connections {
        target: control
        function onMouse() {
            r.ratonVivo = true; ratonQuieto.restart();
            if (r.modo !== "completa") return;
            if (r.peli) controlesVod.mostrar(); else if (r.capa === "") r.capa = "controles";
            if (r.capa === "controles") ocultar.restart();
        }
    }
    Timer { id: ratonQuieto; interval: 3000; onTriggered: { r.ratonVivo = false; if ((r.modo === "completa" || r.modo === "cuatro") && (r.capa === "" || r.capa === "controles") && !menuPistas.abierto && !(r.peli && r.video.estado === "pausa")) control.esconderFlecha(true); } }
    function zapear(d) {
        if (!canal) return;
        const f = filaDeCanal(), n = cerebro.canales.cuantos;
        if (n) { ver((f + d + n) % n); lista.irA(canal.grupo, canal.fila); avisar(canal.numero + " · " + canal.nombre + (programa.titulo ? "  —  " + programa.titulo : "")); }
    }
    function elegir(fila) {
        const c = cerebro.canales.canal(fila), mismo = canal && canal.direccion === c.direccion && video.estado !== "error";
        if (modo === "casa") { if (mismo) ponerModo("completa"); else ver(fila); }
        else { if (!mismo) ver(fila); capa = ""; }
    }
    function avisar(t) { aviso.text = t; aviso.visible = true; quitarAviso.interval = 2500; quitarAviso.restart(); }

    function ponerModo(m) {
        if (m === modo) return;
        const era = modo;
        registro.paso("pantalla " + m);
        if (era === "casa") ventanaDeCasa = visibility === Window.Maximized ? Window.Maximized : Window.Windowed;
        if (m === "flotante") {
            venia = era === "cuatro" ? "completa" : era;
            if (visibility !== Window.Windowed) visibility = Window.Windowed;
            antes = { x: x, y: y, w: width, h: height };
        }
        if (era === "cuatro") for (let i = 0; i < 4; i++) if (i !== actual) { videos.itemAt(i).parar(); const l = canalDe.slice(); l[i] = null; canalDe = l; }
        cambioModo = Date.now(); menuPistas.abierto = false; control.esconderFlecha(false);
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
        else if (m === "casa") { visibility = ventanaDeCasa; zona = "lista"; alCanal(); }
    }
    function entrarRiel(i) {
        riel = i;
        const h = opcionesRiel[i].hace;
        if (h === "vivo" && seccion === "vivo") lista.zona = "grupos";
        if (h === "vivo" || h === "peliculas" || h === "series") { cambiarSeccion(h); zona = "lista"; } else if (h === "guia") abrirGuia(); else if (h === "cuatro") { cambiarSeccion("vivo"); ponerModo("cuatro"); } else if (h === "salir") Qt.quit(); else capa = h;
    }

    // ---------- Guía ----------
    function abrirGuia() {
        if (!cerebro.grupos.cuantos) return avisar("Primero agrega tu lista.");
        if (modo === "flotante" || modo === "cuatro") return;
        cambiarSeccion("vivo");
        ahora = Date.now();
        // La del grupo que se está mirando; si no hay ninguno abierto, la del canal que se ve o la del grupo marcado.
        if (modo === "casa" && lista.zona === "grupos") lista.entrar();
        else if (modo !== "casa") alCanal();
        capa = "guia";
        pantallaGuia.abrir(lista.canalActual);
    }
    function deLaGuia(fila, enVivo, p) {
        const c = cerebro.canales.canal(fila), mismo = canal && canal.direccion === c.direccion && video.estado !== "error";
        if (p.titulo && !enVivo) return avisar(p.inicio > ahora ? "Empieza a las " + pantallaGuia.hora(p.inicio) : "Ese programa ya pasó");
        if (!mismo) return ver(fila);
        capa = "";
        ponerModo("completa");
    }
    Connections {
        target: cerebro
        function onFallo(mensaje) { r.avisar(mensaje); quitarAviso.interval = 8000; quitarAviso.restart(); }
        function onEnlaceListo(clave, url, cabeceras, error) { for (let i = 0; i < 4; i++) videos.itemAt(i).enlace(clave, url, cabeceras, error); }
        function onListaNueva() { if (r.peli) controlesVod.terminar(); r.seccion = "vivo"; r.enFicha = false; pantallaVod.reiniciar(); for (let i = 0; i < 4; i++) videos.itemAt(i).parar(); r.canalDe = [null, null, null, null]; menuPistas.abierto = false; lista.zona = "grupos"; if (r.modo !== "casa") r.ponerModo("casa"); }
    }

    function accion(a, repetida) {
        if (capa === "cierre") { if (a === "ok" || a === "atras") capa = ""; return; }
        if (menuPistas.abierto) return menuPistas.accion(a);
        if (capa === "control") return pantallaControl.accion(a);
        if (capa === "fuente") return pantallaFuente.accion(a);
        if (repetida && a !== "arriba" && a !== "abajo" && a !== "izquierda" && a !== "derecha" && !a.startsWith("vol") && !a.startsWith("canal")) return;
        if (enCasa && seccion !== "vivo" && pantallaVod.zona === "texto" && !enFicha && zona !== "riel") return pantallaVod.accion(a);
        if (peli && modo === "completa") {
            if (a === "completa") { visibility = visibility === Window.FullScreen ? Window.Windowed : Window.FullScreen; return; }
            if (a !== "info" && a !== "audio" && a !== "subtitulos" && a !== "flotante" && !a.startsWith("vol")) return a === "guia" || a === "cuatro" || a === "menu" ? undefined : controlesVod.accion(a);
        }
        switch (a) { // valen en cualquier parte
        case "pausa": if (suena) { video.pausar(); if (modo === "completa" && capa === "") { boton = botonPausa; capa = "controles"; } } return;
        case "guia": if (capa === "guia") capa = ""; else abrirGuia(); return;
        case "info": verInfo = !verInfo; return;
        case "audio": case "subtitulos": if (suena) avisar(video.siguientePista(a === "audio" ? "audio" : "sub")); return;
        case "volmas": case "volmenos": if (suena) subir(a === "volmas" ? 5 : -5); return;
        case "favorito": if (peli || seccion !== "vivo") return; marcarFavorito(modo === "casa" && lista.zona === "canales" && lista.activa ? cerebro.canales.canal(lista.canalActual) : canal); return;
        case "cuatro": if (peli) return; cambiarSeccion("vivo"); ponerModo(modo === "cuatro" ? "completa" : "cuatro"); return;
        case "flotante": if (suena) ponerModo(modo === "flotante" ? venia : "flotante"); return;
        case "completa": if (modo === "casa") { if (canal && seccion === "vivo") ponerModo("completa"); } else ponerModo("casa"); return;
        case "menu": if (modo === "casa") zona = zona === "riel" ? "lista" : "riel"; else capa = "control"; return;
        }
        if (capa === "guia") return pantallaGuia.accion(a);
        if (modo === "casa" && zona === "riel") {
            if (a === "arriba") riel = Math.max(0, riel - 1);
            else if (a === "abajo") riel = Math.min(opcionesRiel.length - 1, riel + 1);
            else if (a === "derecha") zona = "lista";
            else if (a === "ok") entrarRiel(riel);
            return;
        }
        if (modo === "casa" && seccion !== "vivo") return enFicha ? ficha.accion(a) : pantallaVod.accion(a);
        if (modo === "casa" || capa === "lista") return accionLista(a);
        if (modo === "flotante") { if (a === "ok" || a === "atras") ponerModo(venia); else if (peli) { if (a === "izquierda") controlesVod.saltar(-10); else if (a === "derecha") controlesVod.saltar(10); } else if (a === "canalmas" || a === "arriba") zapear(1); else if (a === "canalmenos" || a === "abajo") zapear(-1); return; }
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
        if (a === "ok") { boton = botonPausa; capa = "controles"; } else if (a === "arriba" || a === "canalmas") zapear(1); else if (a === "abajo" || a === "canalmenos") zapear(-1);
        else if (a === "izquierda") abrirLista(); else if (a === "atras") ponerModo("casa");
    }
    function abrirLista() { alCanal(); capa = "lista"; }
    function tocar(que) {
        ocultar.restart();
        if (que === "lista") abrirLista(); else if (que === "canalmas") zapear(1); else if (que === "canalmenos") zapear(-1); else if (que === "audio" || que === "subtitulos") abrirPistas(que === "audio" ? "audio" : "sub"); else accion(que, false);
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
    Rectangle { id: marco; visible: r.enVivo; x: 554; y: 84; width: parent.width - x - 24; height: Math.min(width * 9 / 16, parent.height - 230); radius: 6; color: "#000" }
    PantallaGuia {
        id: pantallaGuia
        anchors.fill: parent; visible: r.capa === "guia"
        ahora: r.ahora; viendo: r.canal ? r.canal.direccion : ""; anchoVideo: 400
        onSalir: r.capa = ""
        onElegir: (fila, enVivo, p) => r.deLaGuia(fila, enVivo, p)
    }
    Repeater {
        id: videos
        model: 4
        Video {
            id: v
            required property int index
            readonly property bool principal: index === r.actual
            readonly property bool enCuatro: r.modo === "cuatro"
            visible: enCuatro || (principal && (r.modo !== "casa" || r.seccion === "vivo"))
            silencio: !principal || r.mudo
            nivel: r.nivel
            onPideEnlace: (clave, intento) => cerebro.pedirEnlace(clave, intento)
            readonly property bool enGuia: r.capa === "guia"
            x: enCuatro ? (index % 2) * r.width / 2 : enGuia ? r.width - 424 : r.enCasa ? marco.x : 0
            y: enCuatro ? Math.floor(index / 2) * r.height / 2 : enGuia ? 24 : r.enCasa ? marco.y : 0
            width: enCuatro ? r.width / 2 : enGuia ? 400 : r.enCasa ? marco.width : r.width
            height: enCuatro ? r.height / 2 : enGuia ? 225 : r.enCasa ? marco.height : r.height
            Letra { anchors.centerIn: parent; width: Math.min(implicitWidth, parent.width - 40); text: v.estado === "quieto" ? (r.peli ? "" : v.enCuatro ? (control.conMouse ? "Clic para elegir canal" : "OK para elegir canal") : "Elige un canal") : v.mensaje; visible: text !== "" && v.estado !== "viendo"; color: "#A4AAB4" }
            Rectangle { anchors.fill: parent; color: "transparent"; border { width: 4; color: "#D7F36A" } visible: v.enCuatro && v.principal && r.capa === "" }
            Rectangle {
                visible: v.enCuatro && r.canalDe[v.index] !== null
                x: 14; y: 14; height: 32; width: n.implicitWidth + 24; radius: 16; color: "#E6121418"
                Letra { id: n; anchors.centerIn: parent; font.pixelSize: 14; text: r.canalDe[v.index] ? r.canalDe[v.index].nombre : "" }
            }
            MouseArea {
                id: rv
                anchors.fill: parent; hoverEnabled: true
                property point desde
                property int giro: 0
                onPressed: (e) => desde = Qt.point(e.x, e.y)
                onPositionChanged: (e) => { if (r.modo === "flotante" && pressed && Math.abs(e.x - desde.x) + Math.abs(e.y - desde.y) > 8) r.startSystemMove(); }
                onWheel: (e) => { if (!r.suena || r.capa === "lista") return; giro += e.angleDelta.y; if (Math.abs(giro) >= 60) { r.subir(giro > 0 ? 5 : -5); giro = 0; } }
                onClicked: {
                    if (r.peli && r.modo === "completa") unClic.restart(); // pausa, si no era un doble clic
                    else if (r.capa === "guia") { r.capa = ""; if (r.canal) r.ponerModo("completa"); }
                    else if (r.modo === "casa") { if (r.canal) r.ponerModo("completa"); }
                    else if (r.modo === "cuatro") { if (r.capa === "lista") r.capa = ""; else { const otro = !v.principal; r.actual = v.index; if (!r.canal || !otro) r.abrirLista(); } }
                    else if (r.modo === "completa") { if (r.capa === "" || control.conMouse && r.capa === "controles" && !r.ratonVivo) { r.boton = r.botonPausa; r.capa = "controles"; } else if (r.capa === "lista") r.capa = ""; }
                }
                onDoubleClicked: {
                    unClic.stop();
                    if (Date.now() - r.cambioModo < 600) return; // el primer clic ya la hizo grande
                    if (r.modo === "flotante") r.ponerModo(r.venia); else if (r.peli) r.accion("completa", false); else if (r.modo === "completa" && r.canal) r.ponerModo("casa");
                }
                Timer { id: unClic; interval: 260; onTriggered: if (r.peli) controlesVod.tocar("pausa") }
            }
            // 4 canales, con el mouse: qué hacer con cada cuadro.
            Row {
                visible: v.enCuatro && r.ratonVivo && control.conMouse && r.capa === "" && r.canalDe[v.index] !== null && celda.hovered
                anchors { right: parent.right; top: parent.top; margins: 14 }
                spacing: 8
                Boton { chico: true; icono: "list"; onTocado: { r.actual = v.index; r.abrirLista(); } }
                Boton { chico: true; icono: "expand"; onTocado: { r.actual = v.index; r.ponerModo("completa"); } }
                Boton { chico: true; icono: "close"; onTocado: { v.parar(); const l = r.canalDe.slice(); l[v.index] = null; r.canalDe = l; } }
            }
            HoverHandler { id: celda }
        }
    }
    Boton { visible: r.modo === "cuatro" && r.ratonVivo && control.conMouse && r.capa === ""; anchors.centerIn: parent; icono: "back"; texto: "Salir de 4 canales"; onTocado: r.accion("atras", false) }
    // Vista previa, con el mouse: los botones que en pantalla completa salen abajo.
    Rectangle {
        visible: r.enVivo && r.suena && control.conMouse
        x: marco.x; y: marco.y + marco.height - height; width: marco.width; height: 96
        gradient: Gradient { GradientStop { position: 0; color: "#00000000" } GradientStop { position: 1; color: "#D9000000" } }
        Row {
            anchors { left: parent.left; leftMargin: 14; bottom: parent.bottom; bottomMargin: 12 }
            spacing: 8
            Boton { chico: true; icono: r.video && r.video.estado === "pausa" ? "play" : "pause"; ayuda: "Pausa"; onTocado: r.video.pausar() }
            Volumen { chico: true; nivel: r.nivel; mudo: r.mudo; onPoner: (n) => { r.mudo = false; r.nivel = n; } onCallar: r.mudo = !r.mudo }
        }
        Row {
            anchors { right: parent.right; rightMargin: 14; bottom: parent.bottom; bottomMargin: 12 }
            spacing: 8
            Boton { chico: true; icono: r.favorito ? "estrella" : "star"; puesto: r.favorito; ayuda: r.favorito ? "Quitar de Favoritos" : "Agregar a Favoritos"; onTocado: r.marcarFavorito(r.canal) }
            Boton { chico: true; visible: marco.width > 560; icono: "pistas"; ayuda: "Audio"; onTocado: r.abrirPistas("audio") }
            Boton { chico: true; visible: marco.width > 560; icono: "subtitles"; ayuda: "Subtítulos"; onTocado: r.abrirPistas("sub") }
            Boton { chico: true; icono: "flotante"; ayuda: "Ventana flotante"; onTocado: r.ponerModo("flotante") }
            Boton { chico: true; icono: "expand"; ayuda: "Completa"; onTocado: r.ponerModo("completa") }
        }
    }
    // Ventana flotante, con el mouse.
    Item {
        anchors.fill: parent; visible: r.modo === "flotante" && r.ratonVivo
        Row {
            anchors { right: parent.right; top: parent.top; margins: 10 }
            spacing: 8
            Boton { chico: true; icono: r.video && r.video.estado === "pausa" ? "play" : "pause"; onTocado: r.accion("pausa", false) }
            Boton { chico: true; icono: r.mudo ? "mudo" : "audio"; onTocado: r.mudo = !r.mudo }
            Boton { chico: true; icono: "expand"; onTocado: r.ponerModo(r.venia) }
            Boton { chico: true; icono: "close"; onTocado: { if (r.peli) r.cerrarPelicula(); else { r.video.parar(); const l = r.canalDe.slice(); l[r.actual] = null; r.canalDe = l; r.ponerModo("casa"); } } }
        }
        MouseArea { width: 26; height: 26; anchors { right: parent.right; bottom: parent.bottom } cursorShape: Qt.SizeFDiagCursor; onPressed: r.startSystemResize(Qt.RightEdge | Qt.BottomEdge)
            Icono { anchors.centerIn: parent; nombre: "flotante"; lado: 14; color: "#A4AAB4" } }
    }

    // ---------- Pantalla principal ----------
    Rectangle {
        visible: r.enCasa
        x: 16; y: 16; width: 92; height: parent.height - 32; radius: 20; color: "#14161A"
        Column {
            anchors { top: parent.top; topMargin: 14; horizontalCenter: parent.horizontalCenter }
            spacing: 6
            Repeater {
                model: r.opcionesRiel
                Rectangle {
                    required property var modelData
                    required property int index
                    readonly property bool marcado: r.zona === "riel" && r.riel === index && !control.conMouse
                    width: 80; height: 66; radius: 14; color: marcado ? "#D7F36A" : rr.containsMouse ? "#2B3038" : "transparent"
                    Column {
                        anchors.centerIn: parent; spacing: 4
                        Icono { nombre: modelData.icono; color: marcado ? "#0A0B0D" : modelData.hace === r.seccion ? "#D7F36A" : "#F4F5F7"; anchors.horizontalCenter: parent.horizontalCenter }
                        Letra { text: modelData.texto; font.pixelSize: 12; color: marcado ? "#0A0B0D" : "#A4AAB4"; anchors.horizontalCenter: parent.horizontalCenter }
                    }
                    MouseArea { id: rr; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: r.entrarRiel(index) }
                }
            }
        }
    }
    Lista {
        id: lista
        visible: r.enVivo || r.capa === "lista"
        x: r.modo === "casa" ? 120 : 24; y: r.modo === "casa" ? 16 : 24
        width: 414; height: parent.height - 2 * y
        color: r.modo === "casa" ? "#14161A" : "#E6121418"
        activa: r.capa === "lista" || (r.zona === "lista" && r.capa === "")
        ahora: r.ahora
        viendo: r.canal ? r.canal.direccion : ""
        onElegir: (fila) => r.elegir(fila)
        onFavorito: (fila) => r.marcarFavorito(cerebro.canales.canal(fila))
        Column {
            visible: cerebro.grupos.cuantos === 0
            anchors.centerIn: parent; spacing: 16
            Letra { width: 340; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"; text: cerebro.mensaje || "Agrega tu lista para empezar." }
            Boton { anchors.horizontalCenter: parent.horizontalCenter; visible: !cerebro.cargando; texto: "Agregar tu lista"; icono: "plus"; marcado: true; onTocado: r.capa = "fuente" }
        }
    }
    Letra { visible: r.enVivo; x: marco.x; y: 30; width: marco.width; font.pixelSize: 26; font.weight: Font.Bold; text: r.canal ? r.canal.numero + " · " + r.canal.nombre : "TV en vivo" }
    Column {
        id: debajo
        // Lo del canal marcado en la lista; si se está en los grupos, lo del que se ve.
        readonly property int canalId: { cerebro.canales.grupo; if (lista.zona === "canales") { const c = cerebro.canales.canal(lista.canalActual); if (c.canalId !== undefined) return c.canalId; } return r.canal ? r.canal.canalId : -1; }
        readonly property var p: { cerebro.versionGuia; return cerebro.programaEn(canalId, r.ahora); }
        readonly property var s: { cerebro.versionGuia; return cerebro.siguiente(canalId, r.ahora); }
        visible: r.enVivo
        x: marco.x; y: marco.y + marco.height + 16; width: marco.width; spacing: 6
        Letra { visible: !!debajo.p.titulo; width: parent.width; font.pixelSize: 20; font.weight: Font.DemiBold; text: debajo.p.titulo || "" }
        Letra { visible: !!debajo.p.titulo; width: parent.width; font.pixelSize: 14; color: "#D7F36A"; text: debajo.p.titulo ? pantallaGuia.hora(debajo.p.inicio) + " – " + pantallaGuia.hora(debajo.p.fin) + (debajo.s.titulo ? "   ·   Después: " + debajo.s.titulo : "") : "" }
        Letra { visible: text !== ""; width: parent.width; font.pixelSize: 14; color: "#A4AAB4"; wrapMode: Text.Wrap; maximumLineCount: 2; text: debajo.p.descripcion || "" }
        Letra { visible: !debajo.p.titulo; width: parent.width; color: "#A4AAB4"; text: [cerebro.mensaje, cerebro.mensajeGuia].filter((x) => x).join("  ·  ") }
    }
    Letra { visible: r.enVivo; x: marco.x; y: parent.height - 38; width: marco.width; color: "#6C727C"; font.pixelSize: 13; text: control.conMouse ? "Clic en un canal para verlo · clic en el video: pantalla completa · la rueda sobre el video cambia el volumen" : "OK: ver · OK otra vez: pantalla completa · E: guía · D: favorito · G: 4 canales · P: flotante · I: datos · M: menú" }

    PantallaVod {
        id: pantallaVod
        visible: r.enCasa && r.seccion !== "vivo"
        x: 120; y: 16; width: parent.width - 136; height: parent.height - 32
        activa: r.zona !== "riel" && !r.enFicha
        onSalir: r.zona = "riel"
        onAbrir: (t) => { registro.paso("ficha"); r.enFicha = true; ficha.abrir(tipo, t); }
    }
    PantallaFicha {
        id: ficha
        anchors.fill: parent; visible: r.enFicha && r.enCasa && r.seccion !== "vivo"
        onSalir: r.enFicha = false
        onReproducir: (p, l, i) => r.verPelicula(p, l, i)
    }

    // ---------- Encima del video ----------
    ControlesVod {
        id: controlesVod
        anchors.fill: parent; visible: r.modo === "completa"
        video: r.video; nivel: r.nivel; mudo: r.mudo
        onNuevoNivel: (n) => { r.mudo = false; r.nivel = n; }
        onCallar: r.mudo = !r.mudo
        onSalir: r.cerrarPelicula()
        onPide: (a) => { if (a === "audio" || a === "subtitulos") r.abrirPistas(a === "audio" ? "audio" : "sub"); else r.accion(a, false); }
        onAviso: (t) => r.avisar(t)
    }
    Rectangle {
        visible: r.capa === "controles" && r.modo === "completa"
        anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
        height: 300
        gradient: Gradient { GradientStop { position: 0; color: "#00000000" } GradientStop { position: 1; color: "#E6000000" } }
        Letra { x: 48; y: 72; width: parent.width - 96; font.pixelSize: 26; font.weight: Font.Bold; text: r.canal ? r.canal.numero + " · " + r.canal.nombre : "" }
        Letra { visible: !!r.programa.titulo; x: 48; y: 108; width: parent.width - 96; text: r.programa.titulo ? r.programa.titulo + "   ·   " + pantallaGuia.hora(r.programa.inicio) + " – " + pantallaGuia.hora(r.programa.fin) : "" }
        Rectangle {
            visible: !!r.programa.titulo; x: 48; y: 138; width: parent.width - 96; height: 4; radius: 2; color: "#59FFFFFF"
            Rectangle { height: 4; radius: 2; color: "#D7F36A"; width: r.programa.titulo ? parent.width * Math.max(0, Math.min(1, (r.ahora - r.programa.inicio) / (r.programa.fin - r.programa.inicio))) : 0 }
        }
        Row {
            anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 56 }
            spacing: 16
            Repeater {
                model: r.botones
                Boton {
                    required property var modelData
                    required property int index
                    icono: modelData.puesto ? "estrella" : modelData.icono; puesto: !!modelData.puesto; grande: !!modelData.grande; marcado: index === r.boton && !control.conMouse
                    onEncima: r.boton = index
                    anchors.verticalCenter: parent.verticalCenter
                    onTocado: { r.boton = index; r.tocar(modelData.hace); }
                }
            }
        }
        Volumen { visible: control.conMouse && parent.width > 1350; anchors { right: parent.right; rightMargin: 48; bottom: parent.bottom; bottomMargin: 66 } nivel: r.nivel; mudo: r.mudo; onPoner: (n) => { r.mudo = false; r.nivel = n; } onCallar: r.mudo = !r.mudo }
        Letra { anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 22 } font.pixelSize: 14; color: "#A4AAB4"; text: r.botones[r.boton].texto }
    }
    Boton { visible: control.conMouse && r.capa === "controles" && r.modo === "completa"; x: 24; y: 24; icono: "back"; onTocado: r.ponerModo("casa") }
    MenuPistas { id: menuPistas; anchors.fill: parent; z: 20; onElegida: (tipo, id, texto) => { r.video.ponerPista(tipo, id); r.avisar(texto); } }
    Rectangle {
        visible: r.verInfo && r.suena && r.modo !== "flotante" && r.capa !== "control" && r.capa !== "fuente"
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
    Timer { id: ocultar; interval: control.conMouse ? 3000 : 6000; running: r.capa === "controles"; onTriggered: if (menuPistas.abierto) restart(); else if (r.capa === "controles" && r.video && r.video.estado !== "pausa") r.capa = "" }

    PantallaControl { id: pantallaControl; anchors.fill: parent; visible: r.capa === "control"; onSalir: { r.capa = ""; r.zona = "lista"; } }
    PantallaFuente { id: pantallaFuente; anchors.fill: parent; visible: r.capa === "fuente"; onSalir: { r.capa = ""; r.zona = "lista"; } }
    Rectangle {
        anchors.fill: parent; visible: r.capa === "cierre"; color: "#CC0A0B0D"
        MouseArea { anchors.fill: parent }
        Rectangle {
            anchors.centerIn: parent; width: 620; height: 250; radius: 24; color: "#14161A"
            Letra { x: 32; y: 30; font.pixelSize: 24; font.weight: Font.Bold; text: "La vez pasada T-Max se cerró sola" }
            Letra { x: 32; y: 74; width: parent.width - 64; wrapMode: Text.Wrap; lineHeight: 1.2; color: "#A4AAB4"; text: "Guardé los últimos pasos en el archivo «cierre-anterior.txt» de esta computadora. No lleva direcciones ni contraseñas: mándalo para revisar qué pasó." }
            Row { x: 32; y: 178; spacing: 12
                Boton { texto: "Continuar"; marcado: true; onTocado: r.capa = "" }
                Boton { texto: "Abrir la carpeta"; onTocado: registro.abrirCarpeta() } }
        }
    }
    Component.onCompleted: if (registro.cierre && prueba.lista === "") capa = "cierre"
    Loader { active: prueba.lista !== ""; source: active ? "PruebaAuto.qml" : ""; onLoaded: item.r = r }
}
