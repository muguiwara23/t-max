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
        ["al riel", Qt.Key_M, () => r.zona === "riel"], ["baja", Qt.Key_Down, () => r.riel === 1], ["baja", Qt.Key_Down, () => r.riel === 2], ["baja", Qt.Key_Down, () => r.riel === 3],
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
