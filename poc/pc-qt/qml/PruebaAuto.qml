import QtQuick
import QtQuick.Window
// Recorre la app apretando botones de mentira, como con un control, y revisa que cada cosa pase de verdad.
Item {
    id: p
    property var r
    property int paso: 0
    property int esperado: 0
    property var notas: []
    property int con: 0
    property double t0: 0
    property var ventana: null
    readonly property var lista: r ? r.contentItem.children : null
    function viendo(i) { return vid(i).estado === "viendo" && vid(i).posicion() > 0.3; }
    function vid(i) { for (let k = 0, n = 0; k < lista.length; k++) if (lista[k].conexiones !== undefined && n++ === i) return lista[k]; }
    property string porque
    property bool xt: false
    property bool tv: false
    property var jf: ({ visto: {}, quejas: [], avisos: [] })
    /** Lo que recuerda el Jellyfin inventado. */
    function jfEstado(ruta) { const x = new XMLHttpRequest(); x.onreadystatechange = () => { if (x.readyState === 4 && !ruta) p.jf = JSON.parse(x.responseText); }; x.open("GET", base + "/jf/" + (ruta || "estado")); x.send(); }
    function campoDe(t) { return busca((x) => x.titulo === t && x.texto !== undefined); }
    property int malo: 0
    readonly property string base: prueba.lista.replace("/l.m3u", "")
    function pantalla(a, b) { for (let k = 0; k < lista.length; k++) if (lista[k][a] !== undefined && (!b || lista[k][b] !== undefined)) return lista[k]; }
    function lista_() { return pieza("moviendo"); }
    /** Busca en toda la pantalla, solo entre lo que se ve. */
    function busca(f, raiz) {
        const l = (raiz || r.contentItem).children;
        for (let i = l.length - 1; i >= 0; i--) { if (!l[i].visible) continue; if (f(l[i])) return l[i]; const x = busca(f, l[i]); if (x) return x; }
        return null;
    }
    function clic(x, fx, fy) { if (!x) return; const q = x.mapToItem(null, x.width * (fx === undefined ? 0.5 : fx), x.height * (fy === undefined ? 0.5 : fy)); control.raton("clic", q.x, q.y); }
    function clicBoton(icono, texto) { clic(busca((x) => x.tocado !== undefined && x.icono !== undefined && x.icono === icono && (!texto || x.texto === texto))); }
    function clicRiel(t) { clic(busca((x) => x.modelData !== undefined && x.modelData && x.modelData.texto === t && x.marcado !== undefined)); }
    function clicFila(t, fx) { clic(busca((x) => x.conPrograma !== undefined && x.titulo === t), fx); }
    function clicTexto(t) { clic(busca((x) => x.elide !== undefined && x.text === t)); }
    property bool fin: false
    function pieza(prop) { for (let k = 0; k < lista.length; k++) if (lista[k][prop] !== undefined) return lista[k]; }
    function vod() { return r.pantallaCine; }
    property var grabadas: []
    property var ajuste: null
    function grabaciones(f) { cerebro.pedir("grabaciones", [], (x) => p.grabadas = x.grabaciones); return f(); }
    function aj() { return pantalla("recordatorios", "secciones"); }
    function ficha() { return pieza("deTemporada"); }
    function cv() { return pieza("sinSiguiente"); }
    function guia() { for (let k = 0; k < lista.length; k++) if (lista[k].celdas !== undefined) return lista[k]; }
    /** La imagen del video i se ve bien en su lugar. */
    function seVe(i) {
        const v = vid(i), an = Math.min(v.width, v.height * 16 / 9), al = an * 9 / 16; // sin las franjas negras
        porque = prueba.imagen(r, v.x + (v.width - an) / 2, v.y + (v.height - al) / 2, an, al);
        return porque === "";
    }
    readonly property var pasos: [
        ["la lista carga", null, () => r.grupos.cuantos === 5 && Object.keys(r.progreso).length === 0 && cerebro.hayGuia(r.abierta)],
        ["entra al grupo con OK", Qt.Key_Return, () => r.canales.cuantos > 3],
        ["baja con flechas", Qt.Key_Down, () => true],
        ["OK abre el canal", Qt.Key_Return, () => viendo(r.actual)],
        ["imagen bien en la vista previa", null, () => seVe(0)],
        ["la guía llega y le toca al canal", null, () => r.programa.titulo === "Programa 2 de Deportes 2"],
        ["foto", "casa"],
        ["abre la guía", Qt.Key_E, () => r.capa === "guia"],
        ["la guía marca el canal y el programa de ahora", null, () => guia().fila === 1 && guia().marcada.titulo === "Programa 2 de Deportes 2"],
        ["imagen bien en la esquina de la guía", null, () => seVe(0)],
        ["derecha: el que sigue", Qt.Key_Right, () => guia().marcada.titulo === "Programa 3 de Deportes 2"],
        ["OK en uno que no empieza ofrece avisar", Qt.Key_Return, () => r.elMenu.abierto && r.canal.nombre.startsWith("Deportes 2")], ["sin elegir nada", Qt.Key_Escape, () => !r.elMenu.abierto && r.capa === "guia"],
        ["foto", "guia"],
        ["abajo: el canal de abajo a la misma hora", Qt.Key_Down, () => guia().marcada.titulo === "Programa 3 de Deportes 3"],
        ["un canal sin guía no estorba", Qt.Key_Down, () => guia().fila === 3 && guia().marcada.titulo === ""],
        ["sube", Qt.Key_Up, () => guia().fila === 2], ["sube", Qt.Key_Up, () => guia().fila === 1],
        ["izquierda: regresa a ahora", Qt.Key_Left, () => guia().marcada.titulo === "Programa 2 de Deportes 2"],
        ["izquierda: uno que ya pasó", Qt.Key_Left, () => guia().marcada.titulo === "Programa 1 de Deportes 2"],
        ["cierra la guía", Qt.Key_Escape, () => r.capa === ""],
        ["OK otra vez: pantalla completa", Qt.Key_Return, () => r.modo === "completa" && r.width >= Screen.width && r.height >= Screen.height],
        ["sin volver a conectar", null, () => r.video.conexiones === 1],
        ["imagen bien en pantalla completa", null, () => seVe(0)],
        ["OK muestra los botones", Qt.Key_Return, () => r.capa === "controles"],
        ["los datos salen", Qt.Key_I, () => r.verInfo && !!r.video.datos().imagen],
        ["foto", "completa"],
        ["cierra los datos", Qt.Key_I, () => !r.verInfo],
        ["Atrás esconde los botones", Qt.Key_Escape, () => r.capa === ""],
        ["izquierda: lista encima del video", Qt.Key_Left, () => r.capa === "lista"],
        ["foto", "lista-encima"],
        ["cierra la lista", Qt.Key_Right, () => r.capa === ""],
        ["canal siguiente", Qt.Key_PageUp, () => r.canal.nombre.startsWith("Deportes 3") && viendo(r.actual)],
        ["ventana flotante", Qt.Key_P, () => r.modo === "flotante" && r.width === 480],
        ["flotante sin volver a conectar", null, () => r.video.conexiones === 1 && viendo(r.actual)],
        ["imagen bien en la flotante", null, () => seVe(0)],
        ["foto", "flotante"],
        ["regresa a completa", Qt.Key_Escape, () => r.modo === "completa" && r.width >= Screen.width],
        ["cuatro canales", Qt.Key_G, () => r.modo === "cuatro"],
        ["cuadro 2", Qt.Key_Right, () => r.actual === 1], ["lista", Qt.Key_Return, () => r.capa === "lista"], ["elige", Qt.Key_Return, () => viendo(1)],
        ["cuadro 4", Qt.Key_Down, () => r.actual === 3], ["lista", Qt.Key_Return, () => r.capa === "lista"], ["elige", Qt.Key_Return, () => viendo(3)],
        ["cuadro 3", Qt.Key_Left, () => r.actual === 2], ["lista", Qt.Key_Return, () => r.capa === "lista"], ["elige", Qt.Key_Return, () => viendo(2)],
        ["los cuatro a la vez, con sonido solo en uno", null, () => [0, 1, 2, 3].every(viendo) && [0, 1, 2, 3].filter((i) => !vid(i).silencio).length === 1],
        ["imagen bien en las cuatro", null, () => [0, 1, 2, 3].every(seVe)],
        ["foto", "cuatro"],
        ["Atrás deja el elegido", Qt.Key_Escape, () => r.modo === "completa" && r.actual === 2 && viendo(2) && vid(0).estado === "quieto"],
        ["Atrás a la lista", Qt.Key_Escape, () => r.modo === "casa" && r.visibility === Window.Windowed && viendo(2)],
        ["al riel", Qt.Key_M, () => r.zona === "riel"], ["a Películas", Qt.Key_Down, () => r.riel === 1],
        ["Películas de la lista M3U", Qt.Key_Return, () => r.seccion === "peliculas" && vod().cats.length === 2 && vid(r.actual).estado === "quieto"],
        ["las películas no salen como canales", null, () => r.grupos.cuantos === 5],
        ["a Buscar", Qt.Key_Down, () => vod().categoria === 1], ["entra a escribir", Qt.Key_Return, () => vod().zona === "texto"],
        ["escribe", null, () => { control.escribir("pelicula 7"); return true; }], ["encuentra sin acentos", null, () => vod().titulos.cuantos === 2 && vod().titulos.en(0).titulo.startsWith("Película 7")],
        ["regresa a categorías", Qt.Key_Escape, () => vod().zona === "categorias"],
        ["baja", Qt.Key_Down, () => vod().categoria === 2], ["categoría Comedia", Qt.Key_Down, () => vod().categoria === 3 && vod().titulos.cuantos === 20],
        ["a los carteles", Qt.Key_Return, () => vod().zona === "contenido"], ["derecha", Qt.Key_Right, () => true], ["foto", "peliculas"],
        ["abre la ficha", Qt.Key_Return, () => r.enFicha && !!ficha().f.direccion && ficha().t.titulo === "Película 2 (2002)"],
        ["Ver", Qt.Key_Return, () => r.modo === "completa" && viendo(r.actual)],
        ["película: imagen bien", null, () => seVe(r.actual)], ["película: sabe cuánto dura", null, () => cv().dur > 230],
        ["esperar a que se escondan los botones", null, () => !cv().visibles],
        ["adelantar", Qt.Key_Right, () => cv().destino >= 10 || cv().pos >= 10], ["adelantar", Qt.Key_Right, () => true], ["adelantar", Qt.Key_Right, () => true], ["adelantar", Qt.Key_Right, () => cv().fila === "barra" && cv().pos >= 40 && cv().destino < 0 && viendo(r.actual)],
        ["pausa", Qt.Key_Space, () => vid(r.actual).estado === "pausa"], ["foto", "pelicula"],
        ["Atrás sale a la ficha", Qt.Key_Escape, () => r.modo === "casa" && r.enFicha && !r.peli],
        ["ofrece continuar", null, () => ficha().botones.length > 0 && ficha().botones[0].texto.startsWith("Continuar en 0:")],
        ["continúa donde iba", Qt.Key_Return, () => viendo(r.actual) && vid(r.actual).posicion() > 30 && vid(r.actual).posicion() < 60],
        ["esconder", Qt.Key_Escape, () => !cv().visibles], ["salir", Qt.Key_Escape, () => !r.peli],
        ["a Mi lista", Qt.Key_Right, () => ficha().boton === 1], ["y otro", Qt.Key_Right, () => ficha().boton === 2], ["y otro", Qt.Key_Right, () => ficha().boton === 3], ["la agrega", Qt.Key_Return, () => ficha().enLista],
        ["cierra la ficha", Qt.Key_Escape, () => !r.enFicha], ["a categorías", Qt.Key_Escape, () => vod().zona === "categorias"],
        ["sube", Qt.Key_Up, () => vod().categoria === 2 && vod().cuantosAqui === 1], ["sube", Qt.Key_Up, () => true], ["Inicio: continuar viendo y mi lista", Qt.Key_Up, () => vod().categoria === 0 && vod().filas.length >= 2 && vod().filas[0].titulo === "Continuar viendo" && vod().filas[1].titulo === "Mi lista"],
        ["segunda lista, Xtream, sin perder la primera", () => cerebro.pedir("guardarLista", [{ tipo: "xtream", nombre: "Xtream X", servidor: base, usuario: "u", clave: "p" }], () => r.leerListas()), () => r.listas.length === 2 && r.laLista.nombre === "Xtream X" && r.grupos.cuantos === 3 && Object.keys(r.progreso).length === 0],
        ["a En vivo", () => r.cambiarSeccion("vivo"), () => r.seccion === "vivo"],
        ["al riel", Qt.Key_M, () => r.zona === "riel"], ["a Series", Qt.Key_Down, () => r.riel === 2],
        ["Series de Xtream", Qt.Key_Return, () => r.seccion === "series" && vod().cats.length === 1 && vod().filas.length >= 1],
        ["entra a lo más nuevo", Qt.Key_Return, () => vod().zona === "contenido"],
        ["ficha de la serie", Qt.Key_Return, () => ficha().episodios.length === 3 && ficha().temporadas.length === 2 && ficha().botones[0].texto === "Ver T1 · E1"],
        ["foto", "serie"],
        ["ver el primero", Qt.Key_Return, () => viendo(r.actual) && r.peli.sub === "T1 · E1 · Capítulo 1"],
        ["casi al final sale el aviso", null, () => { if (!fin) { fin = true; vid(r.actual).irA(cv().dur - 14); } return cv().avisa; }], ["foto", "siguiente"],
        ["pasa solo al siguiente", null, () => r.peli.sub === "T1 · E2 · Capítulo 2" && viendo(r.actual)],
        ["esconder", null, () => !cv().visibles], ["salir", Qt.Key_Escape, () => !r.peli],
        ["el primero quedó visto y sigue el segundo", null, () => ficha().botones[0].texto.endsWith("T1 · E2") && ficha().episodios[0].visto],
        ["a temporadas", Qt.Key_Down, () => ficha().zona === "temporadas"], ["temporada 2", Qt.Key_Right, () => ficha().deTemporada.length === 1], ["a episodios", Qt.Key_Down, () => ficha().zona === "episodios"],
        ["ver T2 E1", Qt.Key_Return, () => viendo(r.actual) && r.peli.sub.startsWith("T2 · E1")],
        ["flotante con la serie", Qt.Key_P, () => r.modo === "flotante" && viendo(r.actual) && vid(r.actual).conexiones === 1], ["regresa", Qt.Key_Escape, () => r.modo === "completa"],
        ["esconder", null, () => !cv().visibles], ["salir", Qt.Key_Escape, () => !r.peli], ["cierra la ficha", Qt.Key_Escape, () => !r.enFicha], ["a categorías", Qt.Key_Escape, () => vod().zona === "categorias"], ["foto", "inicio-series"], ["al riel", Qt.Key_Escape, () => r.zona === "riel"],
        ["pantalla del control", () => r.capa = "control", () => r.capa === "control"],
        ["asignar «Arriba»", Qt.Key_Return, () => control.asignando === "arriba"],
        ["botón raro asignado", Qt.Key_HomePage, () => control.asignando === "" && control.acciones[0].propia],
        ["el botón asignado manda", Qt.Key_Down, () => true], ["y sube", Qt.Key_HomePage, () => true],
        ["foto", "control"],
        ["sale", Qt.Key_Escape, () => r.capa === "ajustes"], ["sale de ajustes", Qt.Key_Escape, () => r.capa === ""],
        // ---------- Portal Stalker, todo con el mouse ----------
        ["portal: tercera lista", () => cerebro.pedir("guardarLista", [{ tipo: "stalker", nombre: "Portal P", servidor: base.replace("127.0.0.1", "127.1") + "/c/", mac: "00:1A:79:AA:BB:01" }], () => r.leerListas()), () => (r.listas.length === 3 || prueba.desde) && r.laLista.nombre === "Portal P" && r.grupos.cuantos === 4 && Object.keys(r.progreso).length === 0],
        ["portal: En vivo", () => r.cambiarSeccion("vivo"), () => r.seccion === "vivo"],
        ["mouse: abre un grupo", () => clicFila("Portal uno"), () => r.canales.cuantos === 29 && control.conMouse],
        ["mouse: un clic pone el canal", () => clicFila("Canal P2", 0.4), () => viendo(r.actual) && r.canal.nombre === "Canal P2"],
        ["guía corta del portal", null, () => r.programa.titulo === "Corto 1 de 102"],
        ["mouse: la rueda baja el volumen", () => control.raton("rueda", vid(r.actual).x + 200, vid(r.actual).y + 100, -120), () => r.nivel < 100 && vid(r.actual).nivel === r.nivel],
        ["mouse: la estrella lo hace favorito", () => clicFila("Canal P2", 0.85), () => r.favorito && r.canal.nombre === "Canal P2"],
        ["foto", "mouse-casa"],
        ["mouse: regresa a los grupos", () => clicTexto("Portal uno"), () => r.grupos.en(0).cuantos === 1],
        ["a los 5 segundos cuenta como visto", null, () => r.grupos.en(1).cuantos === 1],
        ["mouse: Favoritos", () => clicFila("Favoritos"), () => r.canales.cuantos === 1 && r.canales.en(0).nombre === "Canal P2"],
        ["mouse: clic en el video, pantalla completa", () => clic(vid(r.actual), 0.5, 0.4), () => r.modo === "completa" && r.width >= Screen.width && vid(r.actual).conexiones === 1],
        ["mouse: moverlo muestra los botones", () => control.raton("mover", 500, 300), () => r.capa === "controles"],
        ["foto", "mouse-completa"],
        ["solos se esconden", null, () => r.capa === ""],
        ["mouse: moverlo", () => control.raton("mover", 700, 200), () => r.capa === "controles"],
        ["mouse: flecha de regresar", () => clicBoton("back"), () => r.modo === "casa"],
        ["mouse: Películas", () => clicRiel("Películas"), () => r.seccion === "peliculas" && vod().filas.length === 1 && vod().filas[0].lista.length === 14 && vod().porPaginas],
        ["foto", "mouse-peliculas"],
        ["mouse: una categoría", () => clicTexto("Cine P"), () => vod().titulos.cuantos >= 28],
        ["mouse: la rueda trae más", null, () => { control.raton("rueda", 900, 500, -480); return vod().titulos.cuantos >= 56; }],
        ["mouse: Buscar", () => clicTexto("Buscar"), () => vod().zona === "texto"],
        ["escribe", null, () => { control.escribir("p33"); return true; }], ["busca el portal", null, () => vod().titulos.cuantos === 1 && vod().titulos.en(0).titulo === "Cinta P33"],
        ["mouse: el cartel abre la ficha", () => clic(busca((x) => x.avanzado !== undefined && x.conTexto)), () => r.enFicha && !!ficha().f.direccion && ficha().f.reparto.length === 2],
        ["mouse: un clic en lo vacío no abre lo de atrás", () => control.raton("clic", r.width * 0.6, r.height * 0.8), () => ficha().t.titulo === "Cinta P33"],
        ["mouse: Ver", () => clicBoton("play", "Ver"), () => viendo(r.actual) && vid(r.actual).duracion() > 200],
        ["mouse: un clic pausa", () => clic(vid(r.actual), 0.5, 0.3), () => vid(r.actual).estado === "pausa"],
        ["mouse: clic en la barra adelanta", () => control.raton("clic", r.width / 2, r.height - 320 + 156), () => cv().pos > 100],
        ["mouse: otro clic sigue", () => clic(vid(r.actual), 0.5, 0.3), () => viendo(r.actual) && cv().pos > 100],
        ["foto", "mouse-pelicula"],
        ["mouse: regresar", () => clicBoton("back"), () => !r.peli && r.enFicha],
        ["mouse: cerrar la ficha", () => clicBoton("back"), () => !r.enFicha],
        ["mouse: Series", () => clicRiel("Series"), () => r.seccion === "series" && vod().filas.length === 1],
        ["mouse: la serie", () => clic(busca((x) => x.avanzado !== undefined && x.conTexto)), () => ficha().episodios.length === 6 && ficha().temporadas.length === 2],
        ["mouse: Temporada 2", () => clicTexto("Temporada 2"), () => ficha().temporada === 1],
        ["mouse: el episodio 2", () => clicTexto("Episodio 2"), () => viendo(r.actual) && r.peli.sub.startsWith("T2 · E2")],
        ["foto", "mouse-serie"],
        ["mouse: flotante", () => clicBoton("flotante"), () => r.modo === "flotante" && viendo(r.actual)],
        ["mouse: moverlo", () => control.raton("mover", 100, 100), () => r.ratonVivo], ["foto", "mouse-flotante"],
        ["mouse: cerrar la flotante", () => clicBoton("close"), () => r.modo === "casa" && !r.peli && r.enFicha],
        ["mouse: cerrar la ficha", () => clicBoton("back"), () => !r.enFicha],
        ["mouse: En vivo", () => clicRiel("En vivo"), () => r.seccion === "vivo" && viendo(r.actual)], // enlace nuevo: el de antes ya no sirve
        ["mouse: la guía", () => clicRiel("Guía"), () => r.capa === "guia" && guia().marcada.titulo === "Corto 1 de 102"],
        ["mouse: más tarde", () => clicBoton("chevron"), () => guia().desde > Date.now()], ["foto", "mouse-guia"],
        ["mouse: ahora", () => clicBoton("reloj"), () => guia().marcada.titulo === "Corto 1 de 102"],
        ["mouse: cerrar la guía", () => clicBoton("back"), () => r.capa === ""],
        // ---------- Grabar con la misma conexión (el portal deja una sola) ----------
        ["portal: R ofrece grabar", Qt.Key_R, () => r.elMenu.abierto && r.elMenu.titulo === "Grabar Canal P2" && r.elMenu.opciones.length === 5], ["foto", "grabar"],
        ["portal: hasta que yo la pare", () => clicTexto("Hasta que yo la pare"), () => r.grabaEste && Object.keys(r.conVideo).length === 1 && viendo(r.actual)],
        ["portal: graba unos segundos", () => { malo = 0; }, () => ++malo > 60 && vid(r.actual).conexiones === 1],
        ["portal: R otra vez la para", Qt.Key_R, () => !r.grabando.cuantas && viendo(r.actual)],
        ["portal: queda lista", null, () => grabaciones(() => grabadas.length === 1 && grabadas[0].estado === "done" && grabadas[0].bytes > 100000 && grabadas[0].titulo === "Corto 1 de 102")],
        // ---------- Manejo de listas, grupos y canales ----------
        ["mouse: Mis listas", () => clicRiel("Mis listas"), () => r.capa === "listas"], ["foto", "listas"],
        ["borrar pide confirmar", () => clic(busca((x) => x.modelData && x.modelData.ayuda === "Eliminar" && x.foco !== undefined && x.parent.parent.modelData.nombre === "Portal P")), () => r.elDialogo.abierto && r.elDialogo.p.titulo === "¿Eliminar «Portal P»?"], ["foto", "borrar"],
        ["borra solo esa lista", () => clicBoton("", "Eliminar"), () => r.listas.length === (prueba.desde ? 1 : 2) && r.listas.every((l) => l.nombre !== "Portal P")],
        ["abre otra al instante", () => pantalla("columna", "progreso").abrir(r.listas.find((l) => l.nombre === "M3U").id), () => r.laLista.nombre === "M3U" && r.grupos.cuantos === 5 && r.capa === ""],
        ["opciones de la lista", () => { r.capa = "listas"; pantalla("columna", "progreso").enOpciones = r.laLista; }, () => !!busca((x) => x.text === "User-Agent")], ["foto", "opciones-lista"], ["regresa", Qt.Key_Escape, () => true], ["sale", Qt.Key_Escape, () => r.capa === ""],
        ["mouse: menú del grupo", () => { const f = busca((x) => x.conPrograma !== undefined && x.titulo === "Noticias"), q = f.mapToItem(null, 100, 20); control.raton("derecho", q.x, q.y); }, () => r.elMenu.abierto && r.elMenu.titulo === "Noticias"], ["foto", "menu-grupo"],
        ["ocultar el grupo", () => clicTexto("Ocultar"), () => r.grupos.cuantos === 4 && r.grupos.donde("nombre", "Noticias") < 0],
        ["renombrar el grupo", () => cerebro.pedir("renombrarGrupo", [r.abierta, r.grupos.en(2).sid, "Mis deportes"], () => r.leerGrupos(false)), () => r.grupos.en(2).nombre === "Mis deportes"],
        ["acomodar los grupos", () => { lista_().ponerGrupo(2); r.empezarMover(); }, () => lista_().moviendo], ["abajo", Qt.Key_Down, () => r.grupos.en(3).nombre === "Mis deportes"], ["guardar", Qt.Key_Return, () => !lista_().moviendo && r.modoGrupos === "manual" && r.grupos.en(3).nombre === "Mis deportes"],
        ["abre el grupo", () => r.abrirGrupo(r.grupos.en(3)), () => r.canales.cuantos === 8],
        ["renombrar un canal", () => cerebro.pedir("renombrarCanal", [r.canales.en(0).key, "Mi canal"], () => r.releer()), () => r.canales.en(0).nombre === "Mi canal" && r.canales.en(0).deLista.startsWith("Deportes 1")],
        ["ocultar un canal", () => cerebro.pedir("ocultarCanal", [r.canales.en(7).key, true], () => r.releer()), () => r.canales.cuantos === 7],
        ["por nombre", () => cerebro.pedir("ordenarCanales", [r.grupo.id, "name"], () => r.releer()), () => r.canales.en(6).nombre === "Mi canal"],
        // ---------- Grabar aparte: se puede cambiar de canal ----------
        ["pone un canal", () => r.ver(1), () => viendo(r.actual)],
        ["graba 2 a la vez, uno sin verlo", () => { r.grabar(r.canales.en(1), 0); r.grabar(r.canales.en(3), 0); }, () => r.grabando.cuantas === 2 && r.grabaEste], ["foto", "grabando"],
        ["cambiar de canal no la corta", () => r.ver(2), () => viendo(r.actual) && r.grabando.cuantas === 2 && !r.grabaEste],
        ["cerrar T-Max pregunta", () => r.close(), () => r.elDialogo.abierto && r.elDialogo.p.titulo.startsWith("Hay 2 grabaciones")], ["no cierra", Qt.Key_Escape, () => !r.elDialogo.abierto],
        ["programa una que ya empieza", () => cerebro.pedir("programarGrabacion", [r.canales.en(4).key, { titulo: "Programada", descripcion: "", inicio: Date.now() + 5000, fin: Date.now() + 900000 }], () => {}, (e) => porque = e), () => r.grabando.cuantas === 3],
        ["graba unos segundos", () => { malo = 0; }, () => ++malo > 70],
        ["para las tres", () => cerebro.pedir("grabaciones", [], (x) => { for (const g of x.grabaciones) if (g.estado === "recording") cerebro.pedir("pararGrabacion", [g.id]); }), () => !r.grabando.cuantas],
        ["quedan listas", null, () => grabaciones(() => grabadas.length === 4 && grabadas.every((g) => g.estado === "done" && g.bytes > 100000))],
        ["mouse: Grabaciones", () => clicRiel("Grabaciones"), () => r.capa === "grabaciones" && !!busca((x) => x.text === "Listas")], ["foto", "grabaciones"],
        ["ver una grabación", () => clicTexto("Ver"), () => r.peli && r.peli.tipo === "g" && viendo(r.actual) && r.modo === "completa"],
        ["se ve bien", null, () => seVe(r.actual)],
        ["regresa a Grabaciones", () => r.cerrarPelicula(), () => r.capa === "grabaciones" && viendo(r.actual) && r.canal.direccion === vid(r.actual).direccion],
        ["borrar una pide confirmar", () => clicTexto("Borrar"), () => r.elDialogo.abierto], ["la borra", () => clicBoton("", "Borrar"), () => grabaciones(() => grabadas.length === 3)], ["sale", Qt.Key_Escape, () => r.capa === ""],
        // ---------- Plugins ----------
        ["revisar un plugin", () => { r.capa = "ajustes"; aj().irA("plugins"); clicTexto("Agregar"); }, () => r.elDialogo.abierto],
        ["pega la dirección", () => { r.elDialogo.preguntar(Object.assign({}, r.elDialogo.p, { valor: base + "/plugin/manifest.json" }), r.elDialogo.alSi); }, () => r.elDialogo.abierto],
        ["pide instalar", Qt.Key_Return, () => { return r.elDialogo.abierto && r.elDialogo.p.titulo === "¿Instalar «Plugin inventado»?"; }], ["foto", "plugin-instalar"],
        ["lo instala", () => clicBoton("", "Instalar"), () => aj().plugins.length === 1 && r.plugins.length === 1], ["foto", "plugin-ajustes"], ["a los cuadros", Qt.Key_Escape, () => !aj().dentro], ["sale", Qt.Key_Escape, () => r.capa === ""],
        ["mouse: Plugins", () => clicRiel("Plugins"), () => r.seccion === "plugins" && vod().nombre === "Plugin inventado" && vod().filas.length === 2 && vod().filas[0].titulo === "Obras de prueba" && vod().cats.length === 1], ["foto", "plugin"],
        ["ver más", () => clic(busca((x) => x.g && x.g.nombre === "Obras de prueba")), () => vod().titulos.cuantos >= 30], ["la rueda trae otra página", null, () => { control.raton("rueda", r.width * 0.7, r.height * 0.6, -480); return vod().titulos.cuantos >= 60; }],
        ["buscar en el plugin", () => clicTexto("Buscar"), () => vod().zona === "texto"], ["escribe", null, () => { control.escribir("algo"); return true; }], ["encuentra", null, () => vod().titulos.cuantos === 1 && vod().titulos.en(0).titulo === "Encontré algo"],
        ["la ficha, y no se sale de su caja", () => r.abrirFicha(vod().filas[0].lista[0]), () => r.enFicha && ficha().f.sinopsis === "no salió undefined undefined undefined undefined undefined undefined"], ["foto", "plugin-ficha"],
        ["Ver", () => clicBoton("play", "Ver"), () => viendo(r.actual) && r.peli.titulo === "Obra 1"],
        ["sus subtítulos", null, () => vid(r.actual).pistas("sub").some((s) => s.texto.indexOf("Español aparte") >= 0)],
        ["adelanta", () => cv().saltar(60), () => cv().pos > 50 && cv().destino < 0 && viendo(r.actual)],
        ["regresa a la ficha con el avance", () => r.cerrarPelicula(), () => ficha().desde > 50], ["cierra la ficha", Qt.Key_Escape, () => !r.enFicha],
        ["sale en Continuar viendo", null, () => vod().filas.length === 3 && vod().filas[0].titulo === "Continuar viendo"],
        ["una serie", () => r.abrirFicha(vod().filas[1].lista[4]), () => ficha().episodios.length === 2], ["cierra", Qt.Key_Escape, () => !r.enFicha],
        ["uno que se traba no congela la app", () => cerebro.pedir("buscarVod", [vod().lista, "movie", "vueltas"], () => {}, () => {}), () => true], ["y se corta solo", () => { malo = 0; cerebro.pedir("buscarVod", [vod().lista, "movie", "sigue"], (x) => malo = x.titulos.length, () => {}); }, () => malo === 1],
        // ---------- Recomendaciones, saltar intro, Trakt, colores, dormir, versión ----------
        ["llaves de Trakt", () => cerebro.pedir("traktLlaves", ["llave1", "secreto"], () => cerebro.pedir("traktConectar", [], (x) => porque = x.codigo, (e) => porque = e)), () => porque === "ABCD1234"],
        ["Trakt se conecta solo", null, () => r.ajustes.trakt.connected && r.ajustes.trakt.user === "inventado"],
        ["Ajustes de películas", () => { r.capa = "ajustes"; aj().irA("vod"); }, () => !!busca((x) => x.text === "Conectado como inventado")], ["saltar con botón", () => clicTexto("Con un botón"), () => r.ajustes.saltar === "button"], ["foto", "ajustes-peliculas"], ["a los cuadros", Qt.Key_Escape, () => !aj().dentro], ["sale", Qt.Key_Escape, () => r.capa === ""],
        ["la lista Xtream", () => r.abrirLista_(r.listas.find((l) => l.nombre === "Xtream X").id), () => r.laLista.nombre === "Xtream X"],
        ["Películas con recomendaciones", () => r.cambiarSeccion("peliculas"), () => vod().filas.some((f) => f.titulo === "Acción" && f.lista.length === 4) && vod().filas.find((f) => f.top).lista.map((t) => t.titulo).join() === "Película X 7,Película X 3,Película X 21" && !vod().filas.some((f) => f.titulo === "Drama")], ["foto", "recomendaciones"],
        ["ofrece saltar la intro", () => cerebro.pedir("buscarVod", [r.abierta, "movie", "Película X 40"], (x) => cerebro.pedir("ficha", [x.titulos[0].id], (f) => r.verPelicula({ clave: f.key, tipo: "m", titulo: f.titulo, sub: "", direccion: f.direccion, dur: 240, desde: 5 }, [], 0))), () => cv().ofrece && cv().queSalta === "Saltar intro" && viendo(r.actual)], ["foto", "saltar"],
        ["la salta", () => cv().saltarParte(), () => cv().pos >= 59 && cv().destino < 0 && !cv().ofrece && viendo(r.actual)], ["sale", () => r.cerrarPelicula(), () => !r.peli], ["En vivo", () => r.cambiarSeccion("vivo"), () => r.seccion === "vivo"],
        ["otro color", () => control.guardarAjuste("acento", "#6cb8ff"), () => String(tema.acento) === "#6cb8ff"], ["foto", "color"], ["el de siempre", () => control.guardarAjuste("acento", "#d7f36a"), () => String(tema.acento) === "#d7f36a"],
        ["el temporizador la detiene", () => { r.abrirGrupo(r.grupos.en(2), "", () => r.ver(0)); }, () => viendo(r.actual)], ["se duerme", () => r.dormirA = Date.now() + 500, () => r.capa === "dormida" && !r.suena && r.despierta === 0], ["un botón la despierta", Qt.Key_Down, () => r.capa === "" && r.modo === "casa"],
        ["avisa de la versión nueva", () => { control.guardarAjuste("versionVista", ""); r.buscarVersion(false); }, () => r.elDialogo.abierto && r.elDialogo.p.titulo === "Hay una versión nueva: 99.0.0"], ["después", Qt.Key_Escape, () => !r.elDialogo.abierto],
        // ---------- Jellyfin ----------
        ["Jellyfin: el formulario", () => r.agregarLista(), () => r.capa === "fuente"], ["elige Jellyfin", () => clicBoton("", "Jellyfin"), () => !!campoDe("Contraseña") && !campoDe("Guía XMLTV aparte (opcional)")],
        ["con la contraseña mal lo dice y no guarda", () => { campoDe("Servidor").texto = base + "/jf/web/index.html#/home"; campoDe("Usuario").texto = "ana"; campoDe("Contraseña").texto = "otra"; clicBoton("", "Guardar y actualizar"); }, () => !!busca((x) => x.text === "Jellyfin no aceptó el usuario o la contraseña.") && r.capa === "fuente"],
        ["compartir lo visto", () => clicBoton("check", "Compartir lo visto con Jellyfin: no"), () => !!busca((x) => x.texto === "Compartir lo visto con Jellyfin: sí")], ["foto", "jellyfin-agregar"],
        ["entra y se va a Películas", () => { campoDe("Contraseña").texto = "clave con espacio "; clicBoton("", "Guardar y actualizar"); }, () => r.laLista.nombre === "Casa de prueba" && r.seccion === "peliculas" && r.capa === "listas" && Object.keys(r.progreso).length === 0 && r.laLista.cuentas && r.laLista.cuentas.movies === 3 && r.laLista.cuentas.series === 1],
        ["foto", "jellyfin-lista"], ["saltar intro, encendido", () => cerebro.pedir("modoSaltar", ["button"]), () => true], ["cierra Mis listas", Qt.Key_Escape, () => r.capa === ""],
        ["la biblioteca es una categoría", null, () => vod().cats.length === 1 && vod().cats[0].nombre === "Cine de casa"],
        ["trae lo que se vio en otro aparato", null, () => vod().filas.some((f) => f.titulo === "Continuar viendo" && f.lista.length === 1 && f.lista[0].titulo === "Vuelo con dron" && f.lista[0].pos === 100) && vod().filas.some((f) => f.titulo === "Mi lista" && f.lista[0].titulo === "Ya la vimos")], ["foto", "jellyfin-inicio"],
        ["la ficha con sus versiones", () => cerebro.pedir("buscarVod", [r.abierta, "movie", "boda"], (x) => r.abrirFicha(x.titulos[0])), () => r.enFicha && ficha().f.sinopsis === "Grabada por nosotros." && ficha().f.versiones.length === 2 && !!busca((x) => x.texto === "Versión: 1080p")], ["foto", "jellyfin-ficha"],
        ["elige la 4K", () => clicBoton("settings", "Versión: 1080p"), () => !!busca((x) => x.texto === "Versión: 4K")], ["la reproduce", () => clicBoton("play", "Ver"), () => viendo(r.actual)], ["y pidió la 4K", () => jfEstado(), () => jf.avisos.indexOf("video a2") >= 0], ["cierra", () => r.cerrarPelicula(), () => !r.peli],
        ["regresa a la 1080p", () => clicBoton("settings", "Versión: 4K"), () => !!busca((x) => x.texto === "Versión: 1080p")], ["la abre", () => clicBoton("play"), () => viendo(r.actual)],
        ["con sus subtítulos aparte", null, () => vid(r.actual).pistas("sub").some((s) => s.texto.indexOf("Español de casa") >= 0)], ["la intro la dice el servidor", null, () => cv().ofrece && cv().queSalta === "Saltar intro"], ["imagen bien en Jellyfin", null, () => seVe(r.actual)],
        ["la salta en el archivo original", () => cv().saltarParte(), () => cv().pos >= 59 && cv().destino < 0 && viendo(r.actual)], ["cierra otra vez", () => r.cerrarPelicula(), () => ficha().desde > 50],
        ["el servidor sabe dónde se quedó", () => jfEstado(), () => { if (jf.visto.a1.PlaybackPositionTicks < 5e8) jfEstado(); return jf.visto.a1.PlaybackPositionTicks > 5e8 && !!jf.visto.a1.LastPlayedDate; }],
        ["a Mi lista", () => clicBoton("star", "Mi lista"), () => ficha().enLista], ["marcarla como vista", () => clicBoton("check", "Marcar como vista"), () => ficha().visto.visto], ["el servidor se entera", null, () => { jfEstado(); return jf.visto.a1.IsFavorite && jf.visto.a1.Played && jf.visto.a1.PlaybackPositionTicks === 0; }], ["cierra la ficha de Jellyfin", Qt.Key_Escape, () => !r.enFicha],
        ["Series de Jellyfin", () => r.cambiarSeccion("series"), () => vod().cats.length === 1 && vod().filas.some((f) => f.titulo === "Continuar viendo" && f.lista[0].titulo === "Viajes")],
        ["sigue en el que toca", () => r.abrirFicha(vod().filas[0].lista[0]), () => r.enFicha && ficha().episodios.length === 3 && ficha().episodios[0].visto && ficha().toca.episode.titulo === "El río"], ["foto", "jellyfin-serie"],
        ["ve el episodio", () => clicBoton("play"), () => viendo(r.actual)], ["cierra el episodio", () => r.cerrarPelicula(), () => !r.peli], ["y la serie", Qt.Key_Escape, () => !r.enFicha],
        ["En vivo lo explica", () => r.cambiarSeccion("vivo"), () => !!busca((x) => x.text !== undefined && String(x.text).indexOf("Esta lista es de tu Jellyfin") === 0)],
        ["otro aparato siguió la del dron", () => { jfEstado("otra-persona?id=b1&seg=180"); cerebro.pedir("actualizar", [r.abierta]); }, () => Object.keys(r.progreso).length === 0], ["y aquí también se ve", () => r.cambiarSeccion("peliculas"), () => vod().filas.some((f) => f.titulo === "Continuar viendo" && f.lista[0].titulo === "Vuelo con dron" && f.lista[0].pos === 180)],
        ["con tope de calidad pide la convertida", () => cerebro.pedir("ajustarLista", [r.abierta, { maxMbps: 6 }, null], (x) => { r.ponerListas(x); r.abrirFicha(vod().filas[0].lista[0]); }), () => r.enFicha && !!ficha().f.direccion], ["la ve convertida", () => clicBoton("play"), () => viendo(r.actual) && r.peli], ["y era la convertida", () => jfEstado(), () => jf.avisos.indexOf("convertida") >= 0], ["cierra la convertida", () => r.cerrarPelicula(), () => !r.peli], ["y su ficha", Qt.Key_Escape, () => !r.enFicha],
        ["opciones de la lista", () => { r.capa = "listas"; const l = pantalla("enOpciones"); l.enOpciones = r.laLista; }, () => !!busca((x) => x.text === "Calidad máxima (Mbps)") && !busca((x) => x.text === "Formato del canal")], ["foto", "jellyfin-opciones"], ["editar sin repetir la contraseña", () => cerebro.pedir("guardarLista", [{ id: r.abierta, tipo: "jellyfin", nombre: "Mi Jellyfin", servidor: base + "/jf", usuario: "ana", clave: "", compartir: true }], () => r.leerListas(), (e) => porque = e), () => r.laLista.nombre === "Mi Jellyfin" && r.laLista.comparte && Object.keys(r.progreso).length === 0], ["sale de las listas", () => r.capa = "", () => r.capa === ""],
        ["el servidor se apaga", () => jfEstado("apagar?si=1"), () => true], ["marcar vista sin servidor", () => cerebro.pedir("marcarVisto", [r.abierta + ":m:b1", "movie", true, { title: "Vuelo con dron" }], () => porque = "aquí sí"), () => porque === "aquí sí"], ["actualizar falla y no borra nada", () => cerebro.pedir("actualizar", [r.abierta]), () => Object.keys(r.progreso).length === 0 && !!r.laLista.error && r.laLista.cuentas.movies === 3], ["el servidor vuelve", () => jfEstado("apagar?si=0"), () => true], ["al actualizar se entera de lo que se vio", () => cerebro.pedir("actualizar", [r.abierta]), () => { jfEstado(); return Object.keys(r.progreso).length === 0 && !r.laLista.error && jf.visto.b1.Played; }],
        ["nada mal pedido a Jellyfin", () => jfEstado(), () => { porque = jf.quejas.join(" | "); return jf.avisos.length > 5 && jf.quejas.length === 0; }],
        ["regresa a la M3U", () => r.abrirLista_(r.listas.find((l) => l.nombre === "M3U").id), () => r.laLista.nombre === "M3U" && r.grupos.cuantos === 4],
        ["buscar", Qt.Key_B, () => r.capa === "buscar"], ["escribe", null, () => { control.escribir("deportes 3"); return true; }], ["encuentra canales y programas", null, () => pantalla("faltan").canales.length === 1 && pantalla("faltan").guia.length >= 1 && pantalla("faltan").faltan === 0], ["foto", "buscar"], ["sale", Qt.Key_Escape, () => r.capa === ""],
        ["respaldo e importar: vuelve igual", () => cerebro.pedir("respaldo", ["", "0"], (t) => cerebro.pedir("restaurar", [t], () => { r.abierta = ""; r.leerListas(); })), () => r.laLista && r.laLista.nombre === "M3U" && Object.keys(r.progreso).length === 0 && r.grupos.cuantos === 4 && r.grupos.en(3).nombre === "Mis deportes"],
        ["respaldo de la TV", () => cerebro.pedir("respaldo", ["tv", "0"], (t) => { const j = JSON.parse(t); tv = j.app === "T-Max TV" && j.sources.length >= 1; }), () => tv],
        ["perfil nuevo", () => cerebro.pedir("guardarPerfil", [{ id: "", name: "Niños", kid: true, pin: "" }], (l) => r.perfiles = l), () => r.perfiles.length === 2],
        ["bloquear con PIN", () => cerebro.pedir("ponerPin", ["1234", ""], () => cerebro.pedir("bloquear", ["group", r.grupos.en(2).id, true], () => r.releer())), () => r.grupos.cuantos === 3 && r.ajustes.hayPin],
        ["un PIN malo no abre", () => cerebro.pedir("abrirBloqueos", ["9999"], () => malo = 1, () => malo = 2), () => malo === 2],
        ["el bueno sí", () => cerebro.pedir("abrirBloqueos", ["1234"], () => r.releer()), () => r.grupos.cuantos === 4],
        ["entra al perfil infantil: lo bloqueado no está", () => r.usarPerfil(r.perfiles[1].id), () => r.ajustes.perfil.kid && r.grupos.cuantos === 3],
        ["Ajustes", () => { aj().seccion = 0; r.capa = "ajustes"; }, () => r.capa === "ajustes" && !aj().dentro && aj().secciones.length === 15], ["foto", "ajustes"],
        ["derecha y abajo", Qt.Key_Right, () => aj().cual === "canales"], ["baja un cuadro", Qt.Key_Down, () => aj().cual === "perfiles"], ["en la orilla no se sale", Qt.Key_Left, () => aj().cual === "vod"], ["ahí se queda", Qt.Key_Left, () => aj().cual === "vod" && r.capa === "ajustes"], ["foto", "ajustes-teclado"],
        ["sube", Qt.Key_Up, () => aj().cual === "listas"], ["a canales", Qt.Key_Right, () => aj().cual === "canales"], ["OK lo abre", Qt.Key_Return, () => aj().dentro && !!busca((x) => x.text === "Numeración")], ["foto", "ajustes-canales"],
        ["Atrás: el mismo cuadro", Qt.Key_Escape, () => !aj().dentro && aj().cual === "canales" && r.capa === "ajustes"],
        ["con el mouse: Acerca de", () => clicTexto("Acerca de"), () => aj().dentro && !!busca((x) => x.text === "Software libre (GPL-3.0)")], ["foto", "ajustes-acerca"], ["el botón de regreso", () => clicBoton("back"), () => !aj().dentro],
        ["Control remoto se abre aparte", () => clicTexto("Control remoto"), () => r.capa === "control"], ["y regresa a los cuadros", Qt.Key_Escape, () => r.capa === "ajustes" && !aj().dentro],
        ["Subtítulos", () => clicTexto("Subtítulos"), () => aj().dentro], ["foto", "ajustes-subtitulos"], ["a los cuadros", Qt.Key_Escape, () => !aj().dentro], ["sale", Qt.Key_Escape, () => r.capa === ""],
        ["se abre el cuadro para elegir archivo", () => r.pedirArchivo("importar"), () => r.elArchivo.visible], ["y se cierra", () => r.elArchivo.close(), () => !r.elArchivo.visible],
        ["y el de guardar", () => r.pedirArchivo("tv"), () => r.elArchivo.visible], ["también se cierra", () => r.elArchivo.close(), () => !r.elArchivo.visible],
        ["agregar lista", () => r.agregarLista(), () => r.capa === "fuente"], ["Portal Stalker", () => clicBoton("", "Portal Stalker"), () => !!busca((x) => x.titulo === "MAC")], ["más opciones", () => clicBoton("", "Más opciones"), () => !!busca((x) => x.titulo === "Device ID 2")], ["foto", "agregar"]
    ]
    Timer {
        interval: 100; repeat: true; running: p.r !== undefined
        onTriggered: {
            const now = Date.now();
            if (p.t0 === 0) { p.t0 = now; cerebro.pedir("guardarLista", [{ tipo: "m3u", nombre: "M3U", m3u: prueba.lista }], () => r.leerListas(), (e) => p.porque = e); return; }
            if (p.paso === -1 && prueba.desde === "ESFUERZO") { esf.running = true; running = false; return; }
            const s = p.pasos[p.paso];
            if (!s) { control.restablecer(); running = false; prueba.terminar("OK\n" + p.notas.join("\n"), true); return; }
            if (s[0] === "foto") { prueba.foto(p.r, s[1]); p.paso++; p.con = 0; p.t0 = now; return; }
            if (p.con === 0) { registro.paso("prueba: " + s[0]); if (typeof s[1] === "function") s[1](); else if (s[1] !== null) control.apretar(s[1]); p.con = 1; p.t0 = now; return; }
            if (now - p.t0 < 400) return;
            if (s[2]()) { p.notas.push("✓ " + s[0] + " (" + (now - p.t0) + " ms)"); p.paso = p.paso === 0 && prueba.desde ? p.pasos.findIndex((x) => x[0] === prueba.desde) : p.paso + 1; p.con = 0; p.t0 = now; }
            else if (now - p.t0 > prueba.limite) { running = false; prueba.foto(p.r, "falla"); prueba.terminar("FALLA en: " + s[0] + " · modo " + p.r.modo + " capa " + p.r.capa + " video " + p.r.video.estado + " " + p.r.video.mensaje + " mensajes " + JSON.stringify([p.r.progreso, p.r.listas.map((l) => l.nombre + ":" + l.error), p.r.grupos.cuantos, p.r.canales.cuantos, grabadas.map((g) => [g.titulo, g.estado, g.bytes, g.error])]) + " ventana " + p.r.width + "x" + p.r.height + " " + p.porque + "\n" + p.notas.join("\n"), false); }
        }
    }

    // Prueba de esfuerzo (TMAX_DESDE=ESFUERZO): abrir, renombrar, ocultar y cambiar de pantalla sin parar, para que salgan las caídas raras.
    property int vuelta: 0
    Timer { id: esf; interval: 25; repeat: true
        onTriggered: { const n = ++p.vuelta, g = p.r.grupos, c = p.r.canales;
            if (n % 500 === 0) registro.paso("vuelta " + n);
            if (n > 6000) { running = false; prueba.terminar("OK", true); return; }
            switch (n % 8) {
            case 0: if (g.cuantos > 2) p.r.abrirGrupo(g.en(2 + n % (g.cuantos - 2))); break;
            case 1: if (c.cuantos) cerebro.pedir("renombrarCanal", [c.en(0).key, "Canal " + n], () => p.r.releer()); break;
            case 2: if (c.cuantos) cerebro.pedir("ocultarCanal", [c.en(c.cuantos - 1).key, true], () => p.r.releer()); break;
            case 3: p.r.releer(); break;
            case 4: cerebro.pedir("ocultos", [], () => {}, () => {}); if (c.cuantos) cerebro.pedir("ocultarCanal", [c.en(0).key, false], () => p.r.releer()); break;
            case 5: p.r.capa = n % 24 === 5 ? "guia" : n % 24 === 13 ? "ajustes" : "listas"; break;
            case 6: p.r.capa = ""; break;
            case 7: p.r.leerGrupos(false); break; } } }
}
