import QtQuick
import QtQuick.Dialogs
import QtQuick.Window
import TMax 1.0

Window {
    id: r
    width: 1366; height: 768; minimumWidth: 320; minimumHeight: 180
    visible: true
    title: "T-Max Qt (prueba)"
    color: "#0A0B0D"

    property string modo: "casa"     // casa · completa · cuatro · flotante
    property string capa: ""         // lista · controles · guia · listas · fuente · ajustes · buscar · control · perfiles · grabaciones · dormida · cierre
    property string seccion: "vivo"  // vivo · peliculas · series · plugins
    readonly property var pantallaCine: seccion === "plugins" ? pantallaPlugins : pantallaVod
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
    readonly property var programa: { cerebro.versionGuia; return canal ? cerebro.programaEn(canal.fuente, canal.epg, canal.key, ahora) : ({}); }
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
    readonly property bool favorito: !!canal && !!canal.favorito

    // ---------- Listas, grupos y canales ----------
    property bool listo: false
    property var listas: []
    property string abierta          // id de la lista abierta
    readonly property var laLista: listas.find((l) => l.id === abierta) || null
    property var progreso: ({})      // id → qué está haciendo la que se actualiza
    property var ajustes: ({})
    property var perfiles: []
    property var grupo: null         // el que está abierto
    property string modoGrupos: "provider"
    property bool cargandoCanales: false
    property var grabando: ({ cuantas: 0, canales: [] })
    readonly property bool grabaEste: !!canal && !peli && grabando.canales.indexOf(canal.key) >= 0
    readonly property var plugins: ajustes.plugins || []
    readonly property string cualesPlugins: plugins.map((p) => p.id).join(" ")
    property double dormirA: 0 // temporizador: a qué hora se detiene
    // Viendo algo, la pantalla no se apaga; grabando, la computadora no se duerme.
    readonly property int despierta: modo === "cuatro" || (suena && video.estado !== "pausa" && video.estado !== "error") ? 2 : grabando.cuantas ? 1 : 0
    onDespiertaChanged: control.despierta(despierta)
    onCualesPluginsChanged: { if (!plugins.some((p) => p.id === pantallaPlugins.lista)) pantallaPlugins.lista = plugins.length ? plugins[0].id : ""; if (seccion === "plugins") { if (plugins.length) pantallaPlugins.reiniciar(); else cambiarSeccion("vivo"); } }
    property int vueltaCanales: 0
    Filas { id: gruposM }
    Filas { id: canalesM }
    readonly property alias grupos: gruposM
    readonly property alias canales: canalesM

    function falla(e) { avisar(e); }
    function arrancar() {
        cerebro.pedir("arrancar", [cerebro.heredar()], (x) => {
            r.listo = true; r.ajustes = x.ajustes; r.perfiles = x.perfiles;
            r.ponerListas(x);
            if (prueba.lista === "") r.buscarVersion(false);
            if (x.ajustes.preguntar && x.perfiles.length > 1 && r.capa === "") r.capa = "perfiles";
        }, (e) => { r.listo = true; r.avisar(e); });
    }
    function ponerListas(x) { const otra = x.abierta !== abierta; listas = x.listas; abierta = x.abierta; if (otra) alCambiarLista(); }
    function leerListas() { cerebro.pedir("listas", [], (x) => r.ponerListas(x), falla); }
    /** Otra lista (o ninguna): se empieza de nuevo. */
    function alCambiarLista() {
        if (peli) controlesVod.terminar();
        for (let i = 0; i < 4; i++) videos.itemAt(i).parar();
        canalDe = [null, null, null, null]; menu.abierto = false;
        grupo = null; canalesM.poner([]); gruposM.poner([]); lista.zona = "grupos"; lista.moviendo = false; enFicha = false;
        if (modo !== "casa") ponerModo("casa");
        if (abierta) cerebro.abrirGuia(abierta);
        leerGrupos(true);
        pantallaVod.lista = abierta;
        if (laLista && laLista.tipo === "jellyfin" && seccion === "vivo" && enCasa) cambiarSeccion("peliculas"); // no trae canales
        else if (seccion !== "vivo") pantallaVod.reiniciar();
    }
    function abrirLista_(id) { if (id === abierta) return; cerebro.pedir("abrirLista", [id], () => r.leerListas(), falla); }
    function leerGrupos(primera) {
        if (!abierta) return gruposM.poner([]);
        const l = abierta;
        cerebro.pedir("grupos", [l, false], (x) => {
            if (l !== r.abierta) return;
            const i = lista.grupoActual, id = gruposM.en(i).id;
            r.modoGrupos = x.modo; gruposM.poner(x.grupos);
            const j = primera ? -1 : gruposM.donde("id", id || "");
            lista.ponerGrupo(j >= 0 ? j : x.grupos.length > 2 && !x.grupos[0].cuantos ? 2 : 0);
        }, falla);
    }
    /** Abre un grupo; al llegar sus canales se para en `clave` (o al principio). `despues` se llama ya con todo listo. */
    function abrirGrupo(g, clave, despues) {
        const v = ++vueltaCanales, mismo = grupo && grupo.id === g.id;
        grupo = g; cargandoCanales = true; lista.zona = "canales";
        if (!mismo) canalesM.poner([]);
        cerebro.pedir("canales", [g.id, abierta], (c) => {
            if (v !== r.vueltaCanales) return;
            r.cargandoCanales = false; canalesM.poner(c);
            const i = clave ? canalesM.donde("key", clave) : 0;
            if (i > 0) lista.ponerCanal(i); else lista.alInicio();
            if (despues) despues();
        }, (e) => { r.cargandoCanales = false; r.avisar(e); });
    }
    /** Volver a leer lo que se está viendo (después de ocultar, renombrar, cambiar el orden…). */
    function releer() { leerGrupos(false); if (grupo) { const z = lista.zona, k = lista.marcado.key; abrirGrupo(grupo, k, () => { lista.zona = z; }); } leerAjustes(); }
    function leerAjustes() { cerebro.pedir("ajustes", [], (x) => r.ajustes = x); }

    readonly property var opcionesRiel: [
        { icono: "live", texto: "En vivo", hace: "vivo" }, { icono: "movies", texto: "Películas", hace: "peliculas" }, { icono: "series", texto: "Series", hace: "series" }].concat(plugins.length ? [{ icono: "plugins", texto: "Plugins", hace: "plugins" }] : [], [
        { icono: "guia", texto: "Guía", hace: "guia" }, { icono: "search", texto: "Buscar", hace: "buscar" }, { icono: "multi", texto: "4 canales", hace: "cuatro" }, { icono: "grabar", texto: "Grabaciones", hace: "grabaciones" }, { icono: "list", texto: "Mis listas", hace: "listas" }, { icono: "settings", texto: "Ajustes", hace: "ajustes" }, { icono: "close", texto: "Salir", hace: "salir" }])
    readonly property var botones: [
        { icono: "list", texto: "Canales", hace: "lista" }, { icono: "guia", texto: "Guía", hace: "guia" }, { icono: favorito ? "estrella" : "star", texto: favorito ? "Quitar de Favoritos" : "Agregar a Favoritos", hace: "favorito", puesto: favorito }, { icono: "pistas", texto: "Audio", hace: "audio" }, { icono: "prev", texto: "Canal anterior", hace: "canalmenos" },
        { icono: video && video.estado === "pausa" ? "play" : "pause", texto: "Pausa", hace: "pausa", grande: true },
        { icono: "next", texto: "Canal siguiente", hace: "canalmas" }, { icono: "subtitles", texto: "Subtítulos", hace: "subtitulos" }, { icono: "multi", texto: "4 canales a la vez", hace: "cuatro" },
        { icono: grabaEste ? "grabando" : "grabar", texto: grabaEste ? "Dejar de grabar" : "Grabar", hace: "grabar", rojo: grabaEste }, { icono: "flotante", texto: "Ventana flotante", hace: "flotante" }, { icono: "mas", texto: "Más opciones", hace: "opciones" }, { icono: "info", texto: "Información", hace: "info" }, { icono: "collapse", texto: "Salir de pantalla completa", hace: "completa" }]

    // ---------- Secciones y películas ----------
    function cambiarSeccion(s) {
        if (s === seccion) return;
        registro.paso("sección " + s);
        const era = seccion;
        enFicha = false; pantallaVod.soltarTexto(); pantallaPlugins.soltarTexto();
        seccion = s;
        // El canal se detiene al salir de En vivo y vuelve solo al regresar.
        if (era === "vivo") { if (canal) video.parar(); } else if (s === "vivo" && canal) video.ver(canal.direccion);
        if (s === "plugins") pantallaPlugins.reiniciar(); else if (s !== "vivo") pantallaVod.entrar(s === "peliculas" ? "m" : "s");
    }
    function verPelicula(p, l, i) {
        registro.paso("reproducir " + (p.tipo === "e" ? "episodio" : p.tipo === "g" ? "grabación" : p.tipo === "p" ? "programa pasado" : "película"));
        controlesVod.empezar(p, l, i);
        if (modo !== "completa") ponerModo("completa");
    }
    function cerrarPelicula() {
        const era = peli;
        controlesVod.terminar();
        ponerModo("casa");
        if (era && era.tipo === "g") capa = "grabaciones";
        if (era && (era.tipo === "p" || era.tipo === "g")) { if (canal && seccion === "vivo") video.ver(canal.direccion); }
        else if (enFicha) { ficha.leer(true); pantallaCine.inicioOtraVez(); }
    }
    function abrirFicha(t) { registro.paso("ficha"); enFicha = true; ficha.abrir(t.serie ? "s" : "m", t); }
    property bool cerrarYa: false
    onClosing: (e) => {
        if (grabando.cuantas && !cerrarYa) { e.accepted = false; return dialogo.preguntar({ titulo: grabando.cuantas === 1 ? "Hay una grabación en curso" : "Hay " + grabando.cuantas + " grabaciones en curso", texto: "Si cierras T-Max se quedan hasta aquí.", si: "Cerrar", peligro: true }, () => { r.cerrarYa = true; r.close(); }); }
        controlesVod.guardar(false); registro.paso("cerrar"); }

    // ---------- Canales ----------
    function ponerCanal(c) { const l = canalDe.slice(); l[actual] = c; canalDe = l; }
    function verCanal(c, g) {
        if (!c || !c.key) return;
        ponerCanal(Object.assign({}, c, { de: g || grupo }));
        video.ver(c.direccion);
        if (c.tipo === "stalker") cerebro.pedirCorta(c.key);
    }
    function ver(fila) { verCanal(canalesM.en(fila)); }
    /** Deja abierto el grupo del canal que se ve, parado en él. */
    function alCanal(despues) {
        if (!canal || !canal.de) return despues && despues();
        const i = grupo && grupo.id === canal.de.id ? canalesM.donde("key", canal.key) : -1;
        if (i >= 0) { lista.ponerCanal(i); if (despues) despues(); } else abrirGrupo(canal.de, canal.key, despues);
    }
    function zapear(d) {
        if (!canal || peli) return;
        alCanal(() => {
            const n = canalesM.cuantos, f = Math.max(0, canalesM.donde("key", r.canal.key));
            if (!n) return;
            const s = (f + d + n) % n;
            r.ver(s); lista.ponerCanal(s); r.avisar(r.canal.numero + " · " + r.canal.nombre + (r.programa.titulo ? "  —  " + r.programa.titulo : ""));
        });
    }
    function elegir(fila) {
        const c = canalesM.en(fila), mismo = canal && canal.key === c.key && video.estado !== "error";
        if (modo === "casa") { if (mismo) ponerModo("completa"); else ver(fila); }
        else { if (!mismo) ver(fila); capa = ""; }
    }
    function marcarFavorito(c) {
        if (!c || !c.key) return;
        const si = !c.favorito;
        cerebro.pedir("favorito", [c.key, si], () => r.leerGrupos(false), falla);
        const i = canalesM.donde("key", c.key); if (i >= 0) canalesM.cambiar(i, { favorito: si });
        canalDe = canalDe.map((x) => x && x.key === c.key ? Object.assign({}, x, { favorito: si }) : x);
        avisar(c.nombre + (si ? " está en Favoritos" : " ya no está en Favoritos"));
    }
    // Un canal cuenta como visto a los 5 segundos: pasar de largo no llena "Recientes".
    Timer { interval: 5000; running: !!r.canal && !r.peli && !!r.video && r.video.estado === "viendo"; onTriggered: { cerebro.pedir("visto", [r.canal.key], () => r.leerGrupos(false)); cerebro.pedir("anotar", ["play", r.canal.nombre, "Se ve bien"]); } }
    // En portales la guía corta se pide solo del canal marcado, no de todos.
    readonly property var marcado: lista.marcado
    onMarcadoChanged: if (marcado && marcado.tipo === "stalker") cerebro.pedirCorta(marcado.key)

    // ---------- Grabar ----------
    function grabar(c, fin) { cerebro.pedir("grabarYa", [c.key, cerebro.programaEn(c.fuente, c.epg, c.key, Date.now()).titulo || c.nombre, fin], () => r.avisar("Grabando " + c.nombre), falla); }
    function tocarGrabar(c, x, y) {
        if (!c || !c.key) return;
        if (grabando.canales.indexOf(c.key) >= 0) return cerebro.pedir("pararCanal", [c.key], () => r.avisar("Se dejó de grabar. Está en Grabaciones."), falla);
        const p = cerebro.programaEn(c.fuente, c.epg, c.key, Date.now()), por = (m) => Date.now() + m * 60000;
        menu.abrir("Grabar " + c.nombre, [p.titulo && { texto: "Hasta que termine el programa", sub: p.titulo + " · " + pantallaGuia.hora(p.fin), icono: "grabar", hace: () => r.grabar(c, p.fin + 180000) },
            { texto: "30 minutos", icono: "reloj", hace: () => r.grabar(c, por(30)) }, { texto: "1 hora", icono: "reloj", hace: () => r.grabar(c, por(60)) }, { texto: "2 horas", icono: "reloj", hace: () => r.grabar(c, por(120)) }, { texto: "Hasta que yo la pare", icono: "grabar", hace: () => r.grabar(c, 0) }], x, y);
    }
    function programar(c, p) { cerebro.pedir("programarGrabacion", [c.key, p], () => r.avisar("Se va a grabar, si T-Max está abierta a esa hora."), falla); }
    Connections {
        target: grabador
        function onAbrio(id) { cerebro.pedir("grabacionAbrio", [id]); }
        function onCerro(id, cortada, motivo) { cerebro.pedir("grabacionCerro", [id, cortada, motivo]); }
    }
    property var conVideo: ({}) // grabaciones que lleva el mismo video que se ve: id → cuál de los 4
    function empezarGrabacion(d) {
        if (d.url) return grabador.empezar(d.id, d.archivo, d.url, d.headers, d.props);
        const i = canalDe.findIndex((c, k) => c && c.key === d.canal && videos.itemAt(k).direccion === c.direccion);
        if (i < 0) return cerebro.pedir("grabacionCerro", [d.id, true, "Ya no se estaba viendo ese canal."]);
        const x = Object.assign({}, conVideo); x[d.id] = i; conVideo = x;
        videos.itemAt(i).grabar(d.archivo); cerebro.pedir("grabacionAbrio", [d.id]);
    }
    function soltarGrabacion(id, cortada) {
        const i = conVideo[id]; if (i === undefined) return grabador.parar(id);
        const x = Object.assign({}, conVideo); delete x[id]; conVideo = x;
        if (!cortada) videos.itemAt(i).grabar("");
        cerebro.pedir("grabacionCerro", [id, cortada, ""]);
    }

    // ---------- Temporizador, versión nueva ----------
    function menuDormir(x, y) {
        const pon = (m) => ({ texto: m ? m + " minutos" : "No", puesta: !m && !dormirA, icono: m ? "luna" : "close", hace: () => { r.dormirA = m ? Date.now() + m * 60000 : 0; r.avisar(m ? "T-Max se detiene en " + m + " minutos" : "Sin temporizador"); } });
        menu.abrir(dormirA ? "Se detiene en " + Math.max(1, Math.ceil((dormirA - Date.now()) / 60000)) + " min" : "Temporizador para dormir", [pon(30), pon(60), pon(90), pon(120), pon(0)], x, y);
    }
    Timer { interval: 2000; repeat: true; running: r.dormirA > 0; onTriggered: if (Date.now() >= r.dormirA) r.dormir() }
    function dormir() {
        dormirA = 0; menu.abierto = false;
        if (peli) controlesVod.terminar();
        for (let i = 0; i < 4; i++) videos.itemAt(i).parar();
        canalDe = [null, null, null, null];
        if (modo !== "casa") ponerModo("casa");
        capa = "dormida"; control.esconderFlecha(true);
    }
    function buscarVersion(aFuerza) {
        cerebro.pedir("versionNueva", [Qt.application.version, aFuerza], (v) => {
            if (!v) return aFuerza ? r.avisar("Tienes la versión más nueva.") : undefined;
            if (!aFuerza && control.leerAjuste("versionVista", "") === v.version) return;
            control.guardarAjuste("versionVista", v.version);
            dialogo.preguntar({ titulo: "Hay una versión nueva: " + v.version, texto: v.notas || "Se descarga desde la página de T-Max en GitHub.", si: "Abrir la página", no: "Después" }, () => Qt.openUrlExternally(v.pagina));
        }, (e) => { if (aFuerza) r.avisar(e); });
    }

    // ---------- Menús ----------
    function menuListas(x, y) {
        menu.abrir("Mis listas", listas.filter((l) => l.activa).map((l) => ({ texto: l.nombre, sub: l.actualizando ? "Actualizando…" : l.cuentas && l.tipo === "jellyfin" ? "Películas y series" : l.cuentas ? Number(l.cuentas.channels).toLocaleString(Qt.locale("es_MX"), "f", 0) + " canales" : "", puesta: l.id === abierta, icono: "list", hace: () => r.abrirLista_(l.id) }))
            .concat([laLista && { texto: "Actualizar esta lista", icono: "restart", hace: () => cerebro.pedir("actualizar", [abierta]) }, { texto: "Administrar listas", icono: "settings", hace: () => r.capa = "listas" }]), x, y);
    }
    function menuOrden(x, y) {
        if (lista.zona === "grupos") {
            const pon = (m, t) => ({ texto: t, puesta: modoGrupos === m, hace: () => cerebro.pedir("modoGrupos", [abierta, m], () => r.leerGrupos(false)) });
            return menu.abrir("Grupos", [pon("provider", "En el orden de la lista"), pon("name", "Por nombre"), pon("manual", "Como los acomodé"), { texto: "Acomodar a mano", icono: "mover", hace: () => r.empezarMover() }, { texto: "Ver lo oculto", icono: "ojo", hace: () => { pantallaAjustes.irA("ocultos"); r.capa = "ajustes"; } }], x, y);
        }
        if (!grupo) return;
        if (grupo.propio) return menu.abrir(grupo.nombre, [grupo.id === "__fav" && { texto: "Acomodar a mano", icono: "mover", hace: () => r.empezarMover() }, { texto: "Actualizar esta lista", icono: "restart", hace: () => cerebro.pedir("actualizar", [abierta]) }], x, y);
        cerebro.pedir("ordenDe", [grupo.id], (o) => {
            const pon = (m, t) => ({ texto: t, puesta: o === m, hace: () => cerebro.pedir("ordenarCanales", [r.grupo.id, m], () => r.releer()) });
            menu.abrir(r.grupo.nombre, [pon("list", "En el orden de la lista"), pon("number", "Por número"), pon("name", "Por nombre"), pon("manual", "Como los acomodé"), { texto: "Acomodar a mano", icono: "mover", hace: () => r.empezarMover() }, { texto: "Opciones del grupo", icono: "mas", hace: () => r.menuGrupo(r.grupo, x, y) }], x, y);
        });
    }
    function empezarMover() { lista.moviendo = true; avisar(control.conMouse ? "Arrastra las filas y toca ✓ al terminar" : "Mueve con ↑ y ↓. OK para soltar o tomar otra, Atrás para terminar"); }
    function guardarMovido() {
        if (lista.zona === "grupos") cerebro.pedir("ordenarGrupos", [abierta, gruposM.campo("sid").filter((x) => x)], () => r.leerGrupos(false), falla);
        else cerebro.pedir("acomodarCanales", [grupo.id, canalesM.campo("key")], () => r.releer(), falla);
        avisar("Orden guardado");
    }
    function bloquear(tipo, id, si, despues) {
        const hazlo = () => cerebro.pedir("bloquear", [tipo, id, si], () => { r.avisar(si ? "Bloqueado: se ve solo con el PIN" : "Desbloqueado"); despues(); }, falla);
        if (ajustes.hayPin) return hazlo();
        dialogo.preguntar({ titulo: "Primero pon un PIN", texto: "4 números. Sirve para mostrar lo bloqueado.", campo: true, oculto: true, numeros: true, si: "Guardar" }, (n) => { if (!/^\d{4}$/.test(n)) return r.avisar("El PIN son 4 números."); cerebro.pedir("ponerPin", [n, ""], () => { r.leerAjustes(); hazlo(); }, falla); });
    }
    function menuGrupo(g, x, y) {
        menu.abrir(g.nombre, [
            { texto: "Cambiar nombre", icono: "editar", hace: () => dialogo.preguntar({ titulo: "Nombre del grupo", texto: "En la lista se llama «" + g.deLista + "». Vacío = ese mismo.", campo: true, valor: g.nombre, si: "Guardar" }, (n) => cerebro.pedir("renombrarGrupo", [abierta, g.sid, n === g.deLista ? "" : n], () => r.leerGrupos(false), falla)) },
            { texto: "Ocultar", icono: "noojo", sub: "Se recupera en Ajustes → Ocultos", hace: () => cerebro.pedir("ocultarGrupo", [abierta, g.sid, true], () => { if (r.grupo && r.grupo.id === g.id) { lista.zona = "grupos"; r.grupo = null; } r.leerGrupos(false); }, falla) },
            { texto: g.bloqueado ? "Quitar el bloqueo" : "Bloquear con PIN", icono: "candado", hace: () => r.bloquear("group", g.id, !g.bloqueado, () => r.leerGrupos(false)) },
            { texto: "Acomodar los grupos a mano", icono: "mover", hace: () => { lista.zona = "grupos"; r.empezarMover(); } }], x, y);
    }
    function menuCanal(c, x, y) {
        const enFav = grupo && grupo.id === "__fav";
        menu.abrir(c.nombre, [
            { texto: c.favorito ? "Quitar de Favoritos" : "Agregar a Favoritos", icono: c.favorito ? "estrella" : "star", hace: () => r.marcarFavorito(c) },
            (c.dias > 0) && { texto: "Programas pasados", icono: "restart", hace: () => r.menuPasados(c) },
            { texto: grabando.canales.indexOf(c.key) >= 0 ? "Dejar de grabar" : "Grabar", icono: "grabar", hace: () => r.tocarGrabar(c, x, y) },
            { texto: "Formato de imagen", icono: "expand", sub: "Ajustar, llenar, estirar, 4:3 o 16:9", hace: () => r.formato(c.key) },
            modo !== "casa" && { texto: "Temporizador para dormir", icono: "luna", sub: dormirA ? "Se detiene en " + Math.ceil((dormirA - Date.now()) / 60000) + " min" : "", hace: () => r.menuDormir(x, y) },
            { texto: "Cambiar nombre", icono: "editar", hace: () => dialogo.preguntar({ titulo: "Nombre del canal", texto: "En la lista se llama «" + c.deLista + "». Vacío = ese mismo.", campo: true, valor: c.nombre, si: "Guardar" }, (n) => cerebro.pedir("renombrarCanal", [c.key, n === c.deLista ? "" : n], () => r.releer(), falla)) },
            grupo && (!grupo.propio || enFav) && { texto: "Acomodar a mano", icono: "mover", hace: () => { lista.zona = "canales"; r.empezarMover(); } },
            { texto: "Ocultar", icono: "noojo", sub: "Se recupera en Ajustes → Ocultos", hace: () => cerebro.pedir("ocultarCanal", [c.key, true], () => { const i = canalesM.donde("key", c.key); if (i >= 0) canalesM.quitar(i); }, falla) },
            { texto: c.bloqueado ? "Quitar el bloqueo" : "Bloquear con PIN", icono: "candado", hace: () => r.bloquear("channel", c.key, !c.bloqueado, () => r.releer()) }], x, y);
    }
    function formato(k) { cerebro.pedir("formato", [k], (t) => { r.avisar("Imagen: " + t); cerebro.pedir("propsFormato", [k], (p) => { if (r.video) r.video.ajustar(p); }); }); }
    function menuPasados(c) {
        const l = cerebro.programas(c.fuente, c.epg, c.key, Date.now() - Math.max(1, c.dias) * 86400000, Date.now());
        cerebro.pedir("pasados", [c.key, l], (x) => {
            if (!x.length) return r.avisar("Este canal no tiene programas pasados para ver.");
            menu.abrir("Programas pasados de " + c.nombre, x.slice(0, 80).map((p) => ({ texto: p.titulo, sub: new Date(p.inicio).toLocaleString(Qt.locale("es_MX"), "ddd d, h:mm ap"), icono: "play", hace: () => r.verPasado(c, p) })));
        }, falla);
    }
    function verPasado(c, p) { verPelicula({ clave: c.key + "@" + p.inicio, tipo: "p", titulo: p.titulo, sub: c.nombre + " · " + new Date(p.inicio).toLocaleString(Qt.locale("es_MX"), "ddd d, h:mm ap"), direccion: p.direccion, dur: (p.fin - p.inicio) / 1000, desde: 0 }, [], 0); }
    function menuTitulo(t, deContinuar, x, y) {
        const listo = () => { r.pantallaCine.inicioOtraVez(); };
        if (seccion === "plugins") return menu.abrir(t.titulo, [{ texto: "Abrir", icono: "play", hace: () => r.abrirFicha(t) }, deContinuar && { texto: "Quitar de Continuar viendo", icono: "close", hace: () => cerebro.pedir("olvidarAvance", [t.id, !!t.serie], listo, falla) }], x, y);
        menu.abrir(t.titulo, [
            { texto: "Abrir", icono: "play", hace: () => r.abrirFicha(t) },
            { texto: t.favorita ? "Quitar de Mi lista" : "Agregar a Mi lista", icono: t.favorita ? "estrella" : "star", hace: () => cerebro.pedir("miLista", [t.id, !t.favorita], () => { const i = pantallaVod.titulos.donde("id", t.id); if (i >= 0) pantallaVod.titulos.cambiar(i, { favorita: !t.favorita }); r.avisar(t.favorita ? "Ya no está en Mi lista" : "Está en Mi lista"); listo(); }, falla) },
            !t.serie && { texto: t.visto ? "Marcar como no vista" : "Marcar como vista", icono: "check", hace: () => cerebro.pedir("marcarVisto", [t.id, "movie", !t.visto, { title: t.titulo, poster: t.poster }], () => { const i = pantallaVod.titulos.donde("id", t.id); if (i >= 0) pantallaVod.titulos.cambiar(i, { visto: !t.visto, pos: 0 }); listo(); }, falla) },
            deContinuar && { texto: "Quitar de Continuar viendo", icono: "close", hace: () => cerebro.pedir("olvidarAvance", [t.id, !!t.serie], listo, falla) }], x, y);
    }
    function menuCategoria(c, x, y) {
        const v = pantallaVod, listo = () => v.cargar(), pon = (m, t) => ({ texto: t, puesta: v.modo === m, hace: () => cerebro.pedir("modoCategorias", [abierta, v.clase, m], listo) });
        const mover = (d) => { const ids = v.cats.map((k) => k.id), i = ids.indexOf(c.id), a = i + d; if (a < 0 || a >= ids.length) return; ids.splice(a, 0, ids.splice(i, 1)[0]); cerebro.pedir("ordenarCategorias", [abierta, v.clase, ids], () => { v.cargar(); v.categoria = v.fijas + a; }); };
        menu.abrir(c.nombre, [{ texto: "Subir", icono: "arriba", hace: () => mover(-1) }, { texto: "Bajar", icono: "abajo", hace: () => mover(1) }, { texto: "Ocultar", icono: "noojo", sub: "Se recupera aquí mismo, en «Mostrar todas»", hace: () => cerebro.pedir("ocultarCategoria", [abierta, v.clase, c.id, true], listo) },
            { texto: "Mostrar todas", icono: "ojo", hace: () => cerebro.pedir("categorias", [abierta, v.clase, true], (x) => { for (const k of x.categorias.filter((q) => q.oculto)) cerebro.pedir("ocultarCategoria", [abierta, v.clase, k.id, false]); listo(); }) },
            { texto: c.bloqueado ? "Quitar el bloqueo" : "Bloquear con PIN", icono: "candado", hace: () => r.bloquear("vodcat", c.id, !c.bloqueado, listo) }, pon("provider", "En el orden de la lista"), pon("name", "Por nombre"), pon("manual", "Como las acomodé")], x, y);
    }
    function opciones(x, y) { // lo que está marcado, con el control
        if (modo === "casa" && seccion !== "vivo") return enFicha ? ficha.accion("opciones") : pantallaCine.accion("opciones");
        if (peli) return menu.abrir(peli.titulo, [{ texto: "Formato de imagen", icono: "expand", sub: "Ajustar, llenar, estirar, 4:3 o 16:9", hace: () => r.formato("vod") }, { texto: "Temporizador para dormir", icono: "luna", sub: dormirA ? "Se detiene en " + Math.ceil((dormirA - Date.now()) / 60000) + " min" : "", hace: () => r.menuDormir(x, y) }], x, y);
        if (modo !== "casa" && capa !== "lista") { if (canal) menuCanal(canal, x, y); return; }
        if (lista.zona === "grupos") { const g = gruposM.en(lista.grupoActual); if (g.id && !g.propio) menuGrupo(g, x, y); else menuOrden(x, y); } else if (lista.marcado.key) menuCanal(lista.marcado, x, y);
    }

    // ---------- Respaldos y perfiles ----------
    property string queGuardar
    FileDialog {
        id: archivo
        onAccepted: {
            if (fileMode === FileDialog.OpenFile) {
                const t = cerebro.leerTexto(selectedFile);
                if (!t) return r.avisar("Ese archivo no se pudo leer.");
                return dialogo.preguntar({ titulo: "¿Importar este respaldo?", texto: r.listas.length ? "Reemplaza las listas, favoritos y ajustes que tengas aquí por los del archivo." : "Trae las listas, favoritos y ajustes del archivo.", si: "Importar" }, () => cerebro.pedir("restaurar", [t], (n) => { r.avisar(n + (n === 1 ? " lista importada. Se está actualizando…" : " listas importadas. Se están actualizando…")); r.abierta = ""; r.leerListas(); r.leerAjustes(); cerebro.pedir("perfiles", [], (x) => r.perfiles = x); r.capa = "listas"; }, r.falla));
            }
            const donde = selectedFile, listo = (t) => r.avisar(cerebro.guardarTexto(donde, t) ? "Guardado" : "No se pudo guardar ahí.");
            if (r.queGuardar === "registro") cerebro.pedir("registro", [], listo, r.falla); else cerebro.pedir("respaldo", [r.queGuardar, Qt.application.version], listo, r.falla);
        }
    }
    FolderDialog { id: carpetaNueva; onAccepted: { const d = decodeURIComponent(String(selectedFolder).replace(/^file:\/\/(\/(?=[A-Za-z]:))?/, "")); cerebro.pedir("carpetaGrabaciones", [d], () => { pantallaGrabaciones.leer(); r.avisar("Las siguientes grabaciones se guardan ahí."); }, r.falla); } }
    function pedirArchivo(que) {
        const f = new Date(), d = f.getFullYear() + "-" + String(f.getMonth() + 1).padStart(2, "0") + "-" + String(f.getDate()).padStart(2, "0");
        queGuardar = que === "importar" ? "" : que; archivo.fileMode = que === "importar" ? FileDialog.OpenFile : FileDialog.SaveFile;
        archivo.nameFilters = que === "registro" ? ["Texto (*.txt)"] : ["Respaldo de T-Max (*.json)", "Todos (*)"];
        archivo.defaultSuffix = que === "registro" ? "txt" : "json";
        if (que !== "importar") archivo.currentFile = archivo.currentFolder + "/" + (que === "registro" ? "T-Max-registro.txt" : (que === "tv" ? "T-Max-TV-respaldo-" : "T-Max-respaldo-") + d + ".json");
        archivo.open();
    }
    function usarPerfil(id) {
        const x = perfiles.find((p) => p.id === id); if (!x) return;
        const entra = (pin) => cerebro.pedir("cambiarPerfil", [id, pin], (a) => { r.ajustes = a; r.capa = ""; r.grupo = null; lista.zona = "grupos"; r.leerGrupos(true); if (r.seccion !== "vivo") pantallaVod.reiniciar(); r.avisar("Hola, " + x.name); }, r.falla);
        if (ajustes.perfil && ajustes.perfil.id === id && !x.pin) { capa = ""; return; }
        if (x.pin || (ajustes.perfil && ajustes.perfil.kid && !x.kid && ajustes.hayPin)) dialogo.preguntar({ titulo: "PIN de " + x.name, texto: x.pin ? "" : "Escribe el PIN de control parental.", campo: true, oculto: true, numeros: true, si: "Entrar" }, entra); else entra("");
    }
    function desdeAjustes(d) {
        if (d.startsWith("perfil:")) return usarPerfil(d.slice(7));
        if (d === "importar") pedirArchivo("importar"); else if (d === "exportar") pedirArchivo(""); else if (d === "exportar-tv") pedirArchivo("tv"); else if (d === "guardar-registro") pedirArchivo("registro"); else capa = d;
    }

    // ---------- Qué hace cada acción ----------
    Connections { target: control; function onAccion(nombre, repetida) { r.accion(nombre, repetida); } }
    function avisar(t, largo) { aviso.text = t; aviso.visible = true; quitarAviso.interval = t.length > 60 ? 7000 : 2600; quitarAviso.restart(); }
    function subir(d) { mudo = false; nivel = Math.max(0, Math.min(100, nivel + d)); avisar("Volumen " + nivel); }
    function abrirPistas(tipo) {
        const l = video ? video.pistas(tipo) : [];
        if (l.length < 2) return avisar(tipo === "sub" ? "No trae subtítulos" : "Solo trae un audio");
        menu.abrir(tipo === "sub" ? "Subtítulos" : "Audio", l.map((o) => ({ texto: o.texto, puesta: o.puesta, hace: () => { r.video.ponerPista(tipo, o.id); r.avisar(o.texto); } })));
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
    Timer { id: ratonQuieto; interval: 3000; onTriggered: { r.ratonVivo = false; if ((r.modo === "completa" || r.modo === "cuatro") && (r.capa === "" || r.capa === "controles") && !menu.abierto && !dialogo.abierto && !(r.peli && r.video.estado === "pausa")) control.esconderFlecha(true); } }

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
        cambioModo = Date.now(); menu.abierto = false; control.esconderFlecha(false);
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
        else if (m === "casa") { visibility = ventanaDeCasa; zona = "lista"; if (seccion === "vivo") alCanal(); }
    }
    function entrarRiel(i) {
        riel = i;
        const h = opcionesRiel[i].hace;
        if (h === "vivo" && seccion === "vivo") lista.zona = "grupos";
        if (h === "vivo" || h === "peliculas" || h === "series" || h === "plugins") { cambiarSeccion(h); zona = "lista"; } else if (h === "guia") abrirGuia(); else if (h === "cuatro") { cambiarSeccion("vivo"); ponerModo("cuatro"); } else if (h === "salir") close(); else capa = h;
    }

    // ---------- Guía ----------
    function abrirGuia() {
        if (!abierta) return avisar("Primero agrega tu lista.");
        if (modo === "flotante" || modo === "cuatro") return;
        cambiarSeccion("vivo");
        ahora = Date.now();
        const abre = () => { capa = "guia"; pantallaGuia.abrir(lista.canalActual); };
        // La del grupo que se está mirando; si no hay ninguno abierto, la del canal que se ve o la del grupo marcado.
        if (modo === "casa" && lista.zona === "grupos") { const g = gruposM.en(lista.grupoActual); if (g.id) abrirGrupo(g, "", abre); }
        else if (modo !== "casa") alCanal(abre); else abre();
    }
    function deLaGuia(fila, enVivo, p) {
        const c = canalesM.en(fila), mismo = canal && canal.key === c.key && video.estado !== "error";
        if (p.titulo && !enVivo) {
            if (p.inicio > ahora) return menu.abrir(p.titulo, [{ texto: "Grabarlo", sub: "T-Max tiene que estar abierta a esa hora", icono: "grabar", hace: () => r.programar(c, p) }, { texto: "Avisarme cuando empiece", sub: "A las " + pantallaGuia.hora(p.inicio), icono: "campana", hace: () => cerebro.pedir("recordar", [c.key, p], () => r.avisar("Te aviso un minuto antes, si T-Max está abierta."), r.falla) }, { texto: "Poner el canal", icono: "play", hace: () => r.ver(fila) }]);
            return cerebro.pedir("pasados", [c.key, [p]], (x) => { const y = x.find((q) => Math.abs(q.inicio - p.inicio) < 60000); if (y) r.verPasado(c, y); else r.avisar("Ese programa ya pasó y este canal no lo guarda."); }, r.falla);
        }
        if (!mismo) return ver(fila);
        capa = "";
        ponerModo("completa");
    }
    Connections {
        target: cerebro
        function onAviso(que, d) {
            if (que === "grabando") { r.grabando = d; return; }
            if (que === "grabar") return r.empezarGrabacion(d);
            if (que === "dejarDeGrabar") return r.soltarGrabacion(d.id, false);
            if (que === "grabaciones") { if (r.capa === "grabaciones") pantallaGrabaciones.leer(); return; }
            if (que === "noticia") return r.avisar(d.title + (d.body ? " · " + d.body : ""));
            if (que === "plugins") return r.leerAjustes();
            if (que === "trakt") { pantallaAjustes.trakt = ""; r.leerAjustes(); return r.avisar(d.ok ? "Trakt quedó conectado." : "No se pudo conectar con Trakt. Intenta otra vez."); }
            if (que === "recordatorio" && d.type === "recording") return r.avisar(d.title);
            if (que === "recordatorio") return dialogo.preguntar({ titulo: d.title, texto: d.body, si: d.channelKey ? "Verlo" : "Bien", no: d.channelKey ? "Ahora no" : "" }, () => { if (d.channelKey) cerebro.pedir("canal", [d.channelKey], (c) => { r.capa = ""; r.cambiarSeccion("vivo"); r.verCanal(c, gruposM.en(0)); }); });
            if (que !== "progreso") return;
            const x = Object.assign({}, r.progreso); if (d.fin) delete x[d.id]; else x[d.id] = d.msg; r.progreso = x;
            if (!d.fin) return;
            cerebro.pedir("anotar", [d.error ? "error" : "info", "", d.msg]);
            r.leerListas();
            if (d.id === r.abierta) { cerebro.abrirGuia(r.abierta); r.leerGrupos(gruposM.cuantos <= 2); if (r.grupo && lista.zona === "canales" && !lista.moviendo) r.abrirGrupo(r.grupo, lista.marcado.key); if (r.seccion !== "vivo" && !r.peli && !r.enFicha) pantallaVod.cargar(); }
            const l = r.listas.find((y) => y.id === d.id);
            r.avisar((l ? l.nombre + ": " : "") + d.msg);
        }
    }

    function accion(a, repetida) {
        if (dialogo.abierto) return dialogo.accion(a);
        if (menu.abierto) return menu.accion(a);
        if (capa === "dormida") { capa = ""; control.esconderFlecha(false); return; }
        if (capa === "cierre") { if (a === "ok" || a === "atras") capa = ""; return; }
        const p = { control: pantallaControl, fuente: pantallaFuente, listas: pantallaListas, ajustes: pantallaAjustes, buscar: pantallaBuscar, perfiles: pantallaPerfiles, grabaciones: pantallaGrabaciones }[capa];
        if (p) return p.accion(a);
        if (repetida && a !== "arriba" && a !== "abajo" && a !== "izquierda" && a !== "derecha" && !a.startsWith("vol") && !a.startsWith("canal")) return;
        if (enCasa && seccion !== "vivo" && pantallaCine.zona === "texto" && !enFicha && zona !== "riel") return pantallaCine.accion(a);
        if (lista.moviendo) { if (a === "arriba") lista.mover(-1); else if (a === "abajo") lista.mover(1); else if (a === "canalmas") lista.pagina(-1); else if (a === "canalmenos") lista.pagina(1); else if (a === "atras" || a === "ok") lista.terminarMover(); return; }
        if (peli && modo === "completa") {
            if (a === "completa") { visibility = visibility === Window.FullScreen ? Window.Windowed : Window.FullScreen; return; }
            if (a !== "info" && a !== "audio" && a !== "subtitulos" && a !== "flotante" && a !== "opciones" && !a.startsWith("vol")) return a === "guia" || a === "cuatro" || a === "menu" || a === "buscar" ? undefined : controlesVod.accion(a);
        }
        switch (a) { // valen en cualquier parte
        case "pausa": if (suena) { video.pausar(); if (modo === "completa" && capa === "") { boton = botonPausa; capa = "controles"; } } return;
        case "guia": if (capa === "guia") capa = ""; else abrirGuia(); return;
        case "info": verInfo = !verInfo; return;
        case "audio": case "subtitulos": if (suena) avisar(video.siguientePista(a === "audio" ? "audio" : "sub")); return;
        case "volmas": case "volmenos": if (suena) subir(a === "volmas" ? 5 : -5); return;
        case "favorito": if (!peli && seccion === "vivo") { marcarFavorito(modo === "casa" && lista.zona === "canales" && lista.activa ? lista.marcado : canal); return; } break;
        case "grabar": if (!peli && seccion === "vivo") return tocarGrabar(modo === "casa" && lista.zona === "canales" ? lista.marcado : canal); return;
        case "opciones": if (capa !== "guia" && zona !== "riel") return opciones(); break;
        case "buscar": if (modo === "casa") capa = "buscar"; return;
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
        if (modo === "casa" && seccion !== "vivo") return enFicha ? ficha.accion(a) : pantallaCine.accion(a);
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
        else if (a === "ok" || a === "derecha") {
            if (lista.zona === "grupos") { const g = gruposM.en(lista.grupoActual); if (g.id) abrirGrupo(g); else if (modo === "casa" && a === "ok") agregarLista(); }
            else if (a === "ok") elegir(lista.canalActual); else if (modo !== "casa") capa = "";
        } else if (a === "izquierda" || a === "atras") { if (lista.zona === "canales") lista.zona = "grupos"; else if (modo !== "casa") capa = ""; else zona = "riel"; }
    }
    function agregarLista() { capa = "fuente"; pantallaFuente.abrir(""); }

    // ---------- Los videos: siempre los mismos, solo cambian de lugar ----------
    Rectangle { anchors.fill: parent; color: "#000"; visible: r.modo !== "casa" }
    Rectangle { id: marco; visible: r.enVivo; x: 554; y: 84; width: parent.width - x - 24; height: Math.min(width * 9 / 16, parent.height - 230); radius: 6; color: "#000" }
    PantallaGuia {
        id: pantallaGuia
        anchors.fill: parent; visible: r.capa === "guia"
        ahora: r.ahora; viendo: r.canal ? r.canal.key : ""; anchoVideo: 400; canales: canalesM
        hay: !!r.laLista && (r.laLista.tipo === "stalker" || cerebro.hayGuia(r.abierta))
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
            onPideEnlace: (clave, intento) => {
                if (intento) cerebro.pedir("anotar", ["reconnect", r.peli ? "" : r.canalDe[index] ? r.canalDe[index].nombre : "", v.mensaje + " Reconexión " + intento]);
                cerebro.pedir("enlace", [clave, intento], (x) => { if (x.subs && x.subs.length) v.subtitulosAparte(x.subs); v.enlace(clave, x.url, x.headers, x.props, ""); }, (e) => v.enlace(clave, "", {}, [], e));
            }
            readonly property string quePone: direccion
            onQuePoneChanged: cerebro.pedir("viendo", [index, quePone], () => {}, () => {})
            onGrabacionCortada: { for (const k of Object.keys(r.conVideo)) if (r.conVideo[k] === index) r.soltarGrabacion(k, true); }
            // Los portales quieren saber que se sigue viendo algo suyo.
            readonly property string delPortal: estado === "quieto" ? "" : direccion.startsWith("tmax:v:") ? (r.laLista && r.laLista.tipo === "stalker" ? r.abierta : "") : r.canalDe[index] && r.canalDe[index].tipo === "stalker" ? r.canalDe[index].fuente : ""
            onDelPortalChanged: cerebro.pedir("mirando", ["video" + index, delPortal])
            onEstadoChanged: if (estado === "error") cerebro.pedir("anotar", ["error", r.canalDe[index] ? r.canalDe[index].nombre : "", mensaje])
            readonly property bool enGuia: r.capa === "guia"
            x: enCuatro ? (index % 2) * r.width / 2 : enGuia ? r.width - 424 : r.enCasa ? marco.x : 0
            y: enCuatro ? Math.floor(index / 2) * r.height / 2 : enGuia ? 24 : r.enCasa ? marco.y : 0
            width: enCuatro ? r.width / 2 : enGuia ? 400 : r.enCasa ? marco.width : r.width
            height: enCuatro ? r.height / 2 : enGuia ? 225 : r.enCasa ? marco.height : r.height
            Rectangle { anchors.fill: parent; color: "#000"; visible: v.estado === "quieto" } // si no, se queda la última imagen
            Letra { anchors.centerIn: parent; width: Math.min(implicitWidth, parent.width - 40); text: v.estado === "quieto" ? (r.peli ? "" : v.enCuatro ? (control.conMouse ? "Clic para elegir canal" : "OK para elegir canal") : "Elige un canal") : v.mensaje; visible: text !== "" && v.estado !== "viendo"; color: "#A4AAB4" }
            Rectangle { anchors.fill: parent; color: "transparent"; border { width: 4; color: tema.acento } visible: v.enCuatro && v.principal && r.capa === "" }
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
            anchors { top: parent.top; topMargin: 12; horizontalCenter: parent.horizontalCenter }
            spacing: 2
            readonly property int alto: Math.max(40, Math.min(62, Math.floor((parent.height - 24) / r.opcionesRiel.length) - 2))
            Repeater {
                model: r.opcionesRiel
                Rectangle {
                    required property var modelData
                    required property int index
                    readonly property bool marcado: r.zona === "riel" && r.riel === index && !control.conMouse
                    width: 80; height: parent.alto; radius: 14; color: marcado ? tema.acento : rr.containsMouse ? "#2B3038" : "transparent"
                    Rectangle { visible: modelData.hace === "grabaciones" && r.grabando.cuantas > 0; x: 52; y: 6; width: 10; height: 10; radius: 5; color: "#FF4D4D" }
                    Column {
                        anchors.centerIn: parent; spacing: parent.height < 56 ? 1 : 4
                        Icono { nombre: modelData.icono; color: marcado ? "#0A0B0D" : modelData.hace === r.seccion ? tema.acento : "#F4F5F7"; anchors.horizontalCenter: parent.horizontalCenter }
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
        ahora: r.ahora; viendo: r.canal ? r.canal.key : ""
        grupos: gruposM; canales: canalesM; grabando: r.grabando.canales; grupo: r.grupo; cargando: r.cargandoCanales; nombreLista: r.laLista ? r.laLista.nombre : ""
        onElegir: (fila) => r.elegir(fila)
        onEntrarA: (fila) => r.abrirGrupo(gruposM.en(fila))
        onFavorito: (fila) => r.marcarFavorito(canalesM.en(fila))
        onOpcionesDe: (que, fila, x, y) => { if (que === "canal") r.menuCanal(canalesM.en(fila), x, y); else if (que === "grupo") r.menuGrupo(gruposM.en(fila), x, y); }
        onPideListas: (x, y) => r.menuListas(x, y)
        onPideOrden: (x, y) => r.menuOrden(x, y)
        onMovido: r.guardarMovido()
        Column {
            visible: gruposM.cuantos <= 2 && lista.zona === "grupos" && r.listo
            anchors.centerIn: parent; spacing: 16
            Letra { width: 340; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; color: "#A4AAB4"; text: !r.laLista ? "Agrega tu lista, o importa el respaldo de tu otra T-Max." : r.laLista.tipo === "jellyfin" ? "Esta lista es de tu Jellyfin: solo trae películas y series. Para ver canales, abre otra lista." : r.progreso[r.abierta] || r.laLista.error || "Esta lista todavía no tiene canales." }
            Boton { anchors.horizontalCenter: parent.horizontalCenter; visible: !r.laLista; texto: "Agregar lista"; icono: "plus"; marcado: true; onTocado: r.agregarLista() }
            Boton { anchors.horizontalCenter: parent.horizontalCenter; visible: !r.laLista; texto: "Importar respaldo"; icono: "descarga"; onTocado: r.pedirArchivo("importar") }
            Boton { anchors.horizontalCenter: parent.horizontalCenter; visible: !!r.laLista && r.laLista.tipo !== "jellyfin" && !r.progreso[r.abierta]; texto: "Actualizar"; icono: "restart"; onTocado: cerebro.pedir("actualizar", [r.abierta]) }
        }
    }
    Letra { visible: r.enVivo; x: marco.x; y: 30; width: marco.width; font.pixelSize: 26; font.weight: Font.Bold; text: r.canal ? r.canal.numero + " · " + r.canal.nombre : "TV en vivo" }
    Column {
        id: debajo
        // Lo del canal marcado en la lista; si se está en los grupos, lo del que se ve.
        readonly property var c: lista.zona === "canales" && lista.marcado.key ? lista.marcado : r.canal || ({})
        readonly property var p: { cerebro.versionGuia; return cerebro.programaEn(c.fuente || "", c.epg || "", c.key || "", r.ahora); }
        readonly property var s: { cerebro.versionGuia; return cerebro.siguiente(c.fuente || "", c.epg || "", c.key || "", r.ahora); }
        visible: r.enVivo
        x: marco.x; y: marco.y + marco.height + 16; width: marco.width; spacing: 6
        Letra { visible: !!debajo.p.titulo; width: parent.width; font.pixelSize: 20; font.weight: Font.DemiBold; text: debajo.p.titulo || "" }
        Letra { visible: !!debajo.p.titulo; width: parent.width; font.pixelSize: 14; color: tema.acento; text: debajo.p.titulo ? pantallaGuia.hora(debajo.p.inicio) + " – " + pantallaGuia.hora(debajo.p.fin) + (debajo.s.titulo ? "   ·   Después: " + debajo.s.titulo : "") : "" }
        Letra { visible: text !== ""; width: parent.width; font.pixelSize: 14; color: "#A4AAB4"; wrapMode: Text.Wrap; maximumLineCount: 2; text: debajo.p.descripcion || "" }
        Letra { visible: !debajo.p.titulo; width: parent.width; color: "#A4AAB4"; text: r.progreso[r.abierta] || "" }
    }
    Letra { visible: r.enVivo; x: marco.x; y: parent.height - 38; width: marco.width; color: "#6C727C"; font.pixelSize: 13; text: control.conMouse ? "Clic en un canal para verlo · clic en el video: pantalla completa · la rueda sobre el video cambia el volumen" : "OK: ver · OK otra vez: pantalla completa · E: guía · D: favorito · R: grabar · G: 4 canales · P: flotante · I: datos · M: menú" }

    PantallaVod {
        id: pantallaVod
        visible: r.enCasa && (r.seccion === "peliculas" || r.seccion === "series")
        x: 120; y: 16; width: parent.width - 136; height: parent.height - 32
        activa: r.zona !== "riel" && !r.enFicha
        onSalir: r.zona = "riel"
        onAbrir: (t) => r.abrirFicha(t)
        onOpcionesTitulo: (t, c, x, y) => r.menuTitulo(t, c, x, y)
        onOpcionesCategoria: (c, x, y) => r.menuCategoria(c, x, y)
    }
    PantallaVod {
        id: pantallaPlugins
        tipo: "p"; varios: r.plugins.length > 1; nombre: { const x = r.plugins.find((p) => p.id === pantallaPlugins.lista); return x ? x.nombre : "Plugins"; }
        visible: r.enCasa && r.seccion === "plugins"
        x: 120; y: 16; width: parent.width - 136; height: parent.height - 32
        activa: r.zona !== "riel" && !r.enFicha
        onSalir: r.zona = "riel"
        onAbrir: (t) => r.abrirFicha(t)
        onOpcionesTitulo: (t, c, x, y) => r.menuTitulo(t, c, x, y)
        onPideCambiar: (x, y) => menu.abrir("Plugins", r.plugins.map((p) => ({ texto: p.nombre, puesta: p.id === pantallaPlugins.lista, icono: "plugins", hace: () => { pantallaPlugins.lista = p.id; pantallaPlugins.reiniciar(); } })).concat([{ texto: "Administrar", icono: "settings", hace: () => { pantallaAjustes.irA("plugins"); r.capa = "ajustes"; } }]), x, y)
    }
    PantallaFicha {
        id: ficha
        anchors.fill: parent; visible: r.enFicha && r.enCasa && r.seccion !== "vivo"
        onSalir: r.enFicha = false
        onReproducir: (p, l, i) => r.verPelicula(p, l, i)
        onCambio: r.pantallaCine.inicioOtraVez()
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
            Rectangle { height: 4; radius: 2; color: tema.acento; width: r.programa.titulo ? parent.width * Math.max(0, Math.min(1, (r.ahora - r.programa.inicio) / (r.programa.fin - r.programa.inicio))) : 0 }
        }
        Row {
            anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 56 }
            spacing: 16
            Repeater {
                model: r.botones
                Boton {
                    required property var modelData
                    required property int index
                    icono: modelData.icono; puesto: !!modelData.puesto; rojo: !!modelData.rojo; grande: !!modelData.grande; marcado: index === r.boton && !control.conMouse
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
    Rectangle {
        visible: r.verInfo && r.suena && r.modo !== "flotante" && (r.capa === "" || r.capa === "controles" || r.capa === "lista" || r.capa === "guia")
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
    Timer { id: quitarAviso; interval: 2500; onTriggered: aviso.visible = false }
    Timer { id: ocultar; interval: control.conMouse ? 3000 : 6000; running: r.capa === "controles"; onTriggered: if (menu.abierto) restart(); else if (r.capa === "controles" && r.video && r.video.estado !== "pausa") r.capa = "" }

    PantallaGrabaciones {
        id: pantallaGrabaciones
        anchors.fill: parent; visible: r.capa === "grabaciones"
        onSalir: { r.capa = ""; r.zona = "lista"; }
        onPregunta: (q, si) => dialogo.preguntar(q, si)
        onAviso: (t) => r.avisar(t)
        onCambiarCarpeta: carpetaNueva.open()
        onVer: (g) => cerebro.pedir("verGrabacion", [g], (d) => r.verPelicula({ clave: "rec:" + g.id, tipo: "g", titulo: g.titulo, sub: g.canal + " · " + dia(g.inicio), direccion: d, dur: g.dur || 0, desde: g.pos > 30 && g.dur - g.pos > 30 ? g.pos : 0 }, [], 0), r.falla)
    }
    PantallaControl { id: pantallaControl; anchors.fill: parent; visible: r.capa === "control"; onSalir: r.capa = "ajustes" }
    PantallaListas {
        id: pantallaListas
        anchors.fill: parent; visible: r.capa === "listas"
        listas: r.listas; abierta: r.abierta; progreso: r.progreso
        onSalir: { r.capa = ""; r.zona = "lista"; }
        onAgregar: r.agregarLista()
        onEditar: (id) => { r.capa = "fuente"; pantallaFuente.abrir(id); }
        onAbrir: (id) => { r.abrirLista_(id); r.capa = ""; r.zona = "lista"; }
        onCambio: (x) => r.ponerListas(x)
        onImportar: r.pedirArchivo("importar")
        onExportar: (para) => r.pedirArchivo(para)
        onPideAgente: (a) => dialogo.preguntar({ titulo: "User-Agent", texto: "Vacío = el de siempre.", campo: true, valor: a, si: "Guardar" }, (t) => pantallaListas.alCambiar({ userAgent: t }, null))
        onBorrar: (l) => dialogo.preguntar({ titulo: "¿Eliminar «" + l.nombre + "»?", texto: "Se borran solo esta lista, sus favoritos y su avance en esta computadora. Tus otras listas no se tocan.", si: "Eliminar", peligro: true }, () => cerebro.pedir("borrarLista", [l.id], (x) => { r.ponerListas(x); r.avisar("Se eliminó «" + l.nombre + "»"); }, r.falla))
    }
    PantallaFuente { id: pantallaFuente; anchors.fill: parent; visible: r.capa === "fuente"; onSalir: { r.capa = r.listas.length ? "listas" : ""; r.zona = "lista"; } onGuardada: { r.capa = r.listas.length ? "listas" : ""; r.leerListas(); } }
    PantallaAjustes {
        id: pantallaAjustes
        anchors.fill: parent; visible: r.capa === "ajustes"
        aj: r.ajustes; lista: r.abierta; cuantasListas: r.listas.length
        onSalir: { r.capa = ""; r.zona = "lista"; }
        onAjustes: (a) => r.ajustes = a
        onCambio: r.releer()
        onPregunta: (q, si) => dialogo.preguntar(q, si)
        onAviso: (t) => r.avisar(t)
        onIr: (d) => r.desdeAjustes(d)
        onRevisarVersion: r.buscarVersion(true)
        onPistas: (p) => { for (let i = 0; i < 4; i++) videos.itemAt(i).ajustar(p); }
        onPerfilesChanged: if (perfiles.length) r.perfiles = perfiles
    }
    PantallaBuscar {
        id: pantallaBuscar
        anchors.fill: parent; visible: r.capa === "buscar"; lista: r.abierta
        onSalir: { r.capa = ""; r.zona = "lista"; }
        onVerCanal: (c) => { r.capa = ""; r.cambiarSeccion("vivo"); const g = gruposM.donde("id", c.grupo || ""); const de = g >= 0 ? gruposM.en(g) : r.grupo; r.verCanal(c, de); if (g >= 0) { lista.ponerGrupo(g); r.abrirGrupo(de, c.key); } }
        onPrograma: (h) => { if (h.inicio <= Date.now()) return verCanal(h.canal); menu.abrir(h.titulo, [{ texto: "Avisarme cuando empiece", sub: hora(h.inicio) + " en " + h.canal.nombre, icono: "campana", hace: () => cerebro.pedir("recordar", [h.canal.key, h], () => r.avisar("Te aviso un minuto antes, si T-Max está abierta."), r.falla) }, { texto: "Poner el canal", icono: "play", hace: () => pantallaBuscar.verCanal(h.canal) }]); }
        onAbrirTitulo: (t) => { r.capa = ""; r.cambiarSeccion(t.serie ? "series" : "peliculas"); r.abrirFicha(t); }
    }
    Rectangle {
        anchors.fill: parent; visible: r.capa === "dormida"; color: "#000"; z: 40
        MouseArea { anchors.fill: parent; onClicked: { r.capa = ""; control.esconderFlecha(false); } }
    }
    PantallaPerfiles { id: pantallaPerfiles; anchors.fill: parent; visible: r.capa === "perfiles"; perfiles: r.perfiles; onElegido: (x) => r.usarPerfil(x.id); onSalir: r.capa = "" }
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
    Rectangle {
        visible: aviso.visible && r.modo !== "flotante"
        anchors { horizontalCenter: parent.horizontalCenter; top: parent.top; topMargin: 32 }
        width: Math.min(r.width - 40, aviso.implicitWidth + 48); height: 48; radius: 24; z: 30; color: "#E6121418"
        Letra { id: aviso; visible: false; anchors.centerIn: parent; width: Math.min(implicitWidth, r.width - 80); font.weight: Font.DemiBold }
    }
    MenuOpciones { id: menu; anchors.fill: parent }
    Dialogo { id: dialogo; anchors.fill: parent }
    readonly property alias elMenu: menu
    readonly property alias elDialogo: dialogo
    readonly property alias elArchivo: archivo
    Component.onCompleted: if (registro.cierre && prueba.lista === "") capa = "cierre"
    Timer { interval: 1; running: true; onTriggered: r.arrancar() }
    Loader { active: prueba.lista !== ""; source: active ? "PruebaAuto.qml" : ""; onLoaded: item.r = r }
}
