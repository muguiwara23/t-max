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
    property bool fin: false
    function pieza(prop) { for (let k = 0; k < lista.length; k++) if (lista[k][prop] !== undefined) return lista[k]; }
    function vod() { return pieza("cuantosAqui"); }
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
        ["la lista carga", null, () => cerebro.grupos.cuantos > 0],
        ["entra al grupo con OK", Qt.Key_Return, () => cerebro.canales.cuantos > 3],
        ["baja con flechas", Qt.Key_Down, () => true],
        ["OK abre el canal", Qt.Key_Return, () => viendo(r.actual)],
        ["imagen bien en la vista previa", null, () => seVe(0)],
        ["la guía llega y le toca al canal", null, () => cerebro.programaEn(r.canal.canalId, Date.now()).titulo === "Programa 2 de Deportes 2"],
        ["foto", "casa"],
        ["abre la guía", Qt.Key_E, () => r.capa === "guia"],
        ["la guía marca el canal y el programa de ahora", null, () => guia().fila === 1 && guia().marcada.titulo === "Programa 2 de Deportes 2"],
        ["imagen bien en la esquina de la guía", null, () => seVe(0)],
        ["derecha: el que sigue", Qt.Key_Right, () => guia().marcada.titulo === "Programa 3 de Deportes 2"],
        ["OK en uno que no empieza no cambia nada", Qt.Key_Return, () => r.capa === "guia" && r.canal.fila === 1],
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
        ["canal siguiente", Qt.Key_PageUp, () => r.canal.fila === 2 && viendo(r.actual)],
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
        ["Películas de la lista M3U", Qt.Key_Return, () => r.seccion === "peliculas" && cerebro.peliculas.total === 25 && vid(r.actual).estado === "quieto"],
        ["las películas no salen como canales", null, () => cerebro.grupos.cuantos === 3],
        ["a Buscar", Qt.Key_Down, () => vod().categoria === 1], ["entra a escribir", Qt.Key_Return, () => vod().zona === "texto"],
        ["escribe", null, () => { control.escribir("pelicula 7"); return true; }], ["encuentra sin acentos", null, () => cerebro.peliculas.cuantos === 2 && cerebro.peliculas.en(0).titulo.startsWith("Película 7")],
        ["regresa a categorías", Qt.Key_Escape, () => vod().zona === "categorias"],
        ["baja", Qt.Key_Down, () => vod().categoria === 2], ["categoría Comedia", Qt.Key_Down, () => vod().categoria === 3 && cerebro.peliculas.cuantos === 20],
        ["a los carteles", Qt.Key_Return, () => vod().zona === "contenido"], ["derecha", Qt.Key_Right, () => true], ["foto", "peliculas"],
        ["abre la ficha", Qt.Key_Return, () => r.enFicha && !!ficha().f.direccion && ficha().t.titulo === "Película 2 (2002)"],
        ["Ver", Qt.Key_Return, () => r.modo === "completa" && viendo(r.actual)],
        ["película: imagen bien", null, () => seVe(r.actual)], ["película: sabe cuánto dura", null, () => cv().dur > 230],
        ["esperar a que se escondan los botones", null, () => !cv().visibles],
        ["adelantar", Qt.Key_Right, () => cv().destino >= 10 || cv().pos >= 10], ["adelantar", Qt.Key_Right, () => true], ["adelantar", Qt.Key_Right, () => true], ["adelantar", Qt.Key_Right, () => cv().fila === "barra" && cv().pos >= 40 && cv().destino < 0 && viendo(r.actual)],
        ["pausa", Qt.Key_Space, () => vid(r.actual).estado === "pausa"], ["foto", "pelicula"],
        ["Atrás sale a la ficha", Qt.Key_Escape, () => r.modo === "casa" && r.enFicha && !r.peli],
        ["ofrece continuar", null, () => ficha().botones[0].texto.startsWith("Continuar en 0:")],
        ["continúa donde iba", Qt.Key_Return, () => viendo(r.actual) && vid(r.actual).posicion() > 30 && vid(r.actual).posicion() < 60],
        ["esconder", Qt.Key_Escape, () => !cv().visibles], ["salir", Qt.Key_Escape, () => !r.peli],
        ["a Mi lista", Qt.Key_Right, () => ficha().boton === 1], ["y otro", Qt.Key_Right, () => ficha().boton === 2], ["y otro", Qt.Key_Right, () => ficha().boton === 3], ["la agrega", Qt.Key_Return, () => ficha().enLista],
        ["cierra la ficha", Qt.Key_Escape, () => !r.enFicha], ["a categorías", Qt.Key_Escape, () => vod().zona === "categorias"],
        ["sube", Qt.Key_Up, () => vod().categoria === 2 && vod().cuantosAqui === 1], ["sube", Qt.Key_Up, () => true], ["Inicio: continuar viendo y mi lista", Qt.Key_Up, () => vod().categoria === 0 && vod().filas.length === 2 && vod().filas[0].titulo === "Continuar viendo"],
        ["lista Xtream", null, () => { if (!xt) { xt = true; cerebro.cargar({ tipo: "xtream", url: prueba.lista.replace("/l.m3u", ""), usuario: "u", clave: "p" }, false); } return !cerebro.cargando && cerebro.grupos.cuantos === 1 && r.seccion === "vivo"; }],
        ["al riel", Qt.Key_M, () => r.zona === "riel"], ["a Series", Qt.Key_Down, () => r.riel === 2],
        ["Series de Xtream", Qt.Key_Return, () => r.seccion === "series" && cerebro.series.total === 1 && cerebro.peliculas.total === 40],
        ["entra a lo más nuevo", Qt.Key_Return, () => vod().zona === "contenido"],
        ["ficha de la serie", Qt.Key_Return, () => ficha().episodios.length === 3 && ficha().temporadas.length === 2 && ficha().botones[0].texto === "Ver T1 · E1"],
        ["foto", "serie"],
        ["ver el primero", Qt.Key_Return, () => viendo(r.actual) && r.peli.sub === "T1 · E1 · Capítulo 1"],
        ["casi al final sale el aviso", null, () => { if (!fin) { fin = true; vid(r.actual).irA(cv().dur - 14); } return cv().avisa; }], ["foto", "siguiente"],
        ["pasa solo al siguiente", null, () => r.peli.sub === "T1 · E2 · Capítulo 2" && viendo(r.actual)],
        ["esconder", null, () => !cv().visibles], ["salir", Qt.Key_Escape, () => !r.peli],
        ["el primero quedó visto y sigue el segundo", null, () => ficha().botones[0].texto.endsWith("T1 · E2") && !!avance.de(ficha().fuente + ":e:101").visto],
        ["a temporadas", Qt.Key_Down, () => ficha().zona === "temporadas"], ["temporada 2", Qt.Key_Right, () => ficha().deTemporada.length === 1], ["a episodios", Qt.Key_Down, () => ficha().zona === "episodios"],
        ["ver T2 E1", Qt.Key_Return, () => viendo(r.actual) && r.peli.id === "201"],
        ["flotante con la serie", Qt.Key_P, () => r.modo === "flotante" && viendo(r.actual) && vid(r.actual).conexiones === 1], ["regresa", Qt.Key_Escape, () => r.modo === "completa"],
        ["esconder", null, () => !cv().visibles], ["salir", Qt.Key_Escape, () => !r.peli], ["cierra la ficha", Qt.Key_Escape, () => !r.enFicha], ["a categorías", Qt.Key_Escape, () => vod().zona === "categorias"], ["foto", "inicio-series"], ["al riel", Qt.Key_Escape, () => r.zona === "riel"],
        ["baja", Qt.Key_Down, () => r.riel === 3], ["baja", Qt.Key_Down, () => r.riel === 4], ["baja", Qt.Key_Down, () => r.riel === 5],
        ["pantalla del control", Qt.Key_Return, () => r.capa === "control"],
        ["asignar «Arriba»", Qt.Key_Return, () => control.asignando === "arriba"],
        ["botón raro asignado", Qt.Key_HomePage, () => control.asignando === "" && control.acciones[0].propia],
        ["el botón asignado manda", Qt.Key_Down, () => true], ["y sube", Qt.Key_HomePage, () => true],
        ["foto", "control"],
        ["sale", Qt.Key_Escape, () => r.capa === ""]
    ]
    Timer {
        interval: 100; repeat: true; running: p.r !== undefined
        onTriggered: {
            const now = Date.now();
            if (p.t0 === 0) { p.t0 = now; cerebro.cargar({ tipo: "m3u", url: prueba.lista }, false); return; }
            const s = p.pasos[p.paso];
            if (!s) { control.restablecer(); running = false; prueba.terminar("OK\n" + p.notas.join("\n"), true); return; }
            if (s[0] === "foto") { prueba.foto(p.r, s[1]); p.paso++; p.con = 0; p.t0 = now; return; }
            if (p.con === 0) { if (s[1] !== null) control.apretar(s[1]); p.con = 1; p.t0 = now; return; }
            if (now - p.t0 < 400) return;
            if (s[2]()) { p.notas.push("✓ " + s[0] + " (" + (now - p.t0) + " ms)"); p.paso++; p.con = 0; p.t0 = now; }
            else if (now - p.t0 > prueba.limite) { running = false; prueba.foto(p.r, "falla"); prueba.terminar("FALLA en: " + s[0] + " · modo " + p.r.modo + " capa " + p.r.capa + " video " + p.r.video.estado + " " + p.r.video.mensaje + " ventana " + p.r.width + "x" + p.r.height + " " + p.porque + "\n" + p.notas.join("\n"), false); }
        }
    }
}
