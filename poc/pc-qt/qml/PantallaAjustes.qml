import QtQuick
Rectangle {
    id: p
    property var aj: ({}) // lo que contesta "ajustes"
    property var perfiles: []
    property var ocultos: ({ grupos: [], canales: [] })
    property var recordatorios: []
    property string registroTexto
    property string lista
    property int seccion: 0
    property bool dentro: false
    property string ordenado
    signal salir()
    signal cambio()                 // hay que volver a leer canales y grupos
    signal ajustes(var aj)
    signal pregunta(var que, var si)
    signal ir(string donde)         // listas · control · perfiles · importar · exportar · exportar-tv · guardar-registro
    signal aviso(string texto)
    signal pistas(var props)
    signal verCanal(string clave)
    signal revisarVersion()
    property var plugins: []
    property string trakt // código que hay que escribir en su página
    property bool ocupado: false
    readonly property var colores: [["Lima", "#D7F36A"], ["Azul", "#6CB8FF"], ["Naranja", "#FFA24C"], ["Rosa", "#FF7DB8"], ["Morado", "#B79BFF"], ["Turquesa", "#4FDCCB"]]
    property int cuantasListas: 0
    property bool directo: false
    readonly property int porFila: 5
    function irA(id) { seccion = secciones.findIndex((s) => s.id === id); if (visible) dentro = true; else directo = true; op.alInicio(); } // se puede llamar antes de mostrar la pantalla
    function abrir(i) { seccion = i; if (cual === "listas" || cual === "control") return ir(cual); dentro = true; op.alInicio(); }
    function leerPlugins() { cerebro.pedir("plugins", [], (r) => p.plugins = r, (e) => p.aviso(e)); cerebro.pedir("ajustes", [], (r) => p.ajustes(r)); }
    color: "#0A0B0D"
    // Cada cuadro abre su propia pantalla. «n» es como está puesto hoy.
    readonly property var secciones: {
        const a = aj, v = a.vista, hoy = (n, uno, varios) => n + " " + (n === 1 ? uno : varios), oc = ocultos.grupos.length + ocultos.canales.length;
        const color = colores.find((c) => c[1].toLowerCase() === String(tema.acento).toLowerCase());
        const letra = { xsmall: "Muy chico", small: "Chico", medium: "Normal", large: "Grande", xlarge: "Muy grande" };
        const idi = { auto: "el del canal", es: "español", en: "inglés" };
        return [{ id: "listas", t: "Mis listas", i: "list", n: cuantasListas ? hoy(cuantasListas, "lista", "listas") : "Agrega tu lista" },
            { id: "canales", t: "Canales", i: "live", n: v ? (v.numbering === "group" ? "Número por grupo" : "Número de la lista") : "Número y orden" },
            { id: "ocultos", t: "Ocultos", i: "noojo", n: oc ? hoy(ocultos.grupos.length, "grupo", "grupos") + " · " + hoy(ocultos.canales.length, "canal", "canales") : "Nada oculto" },
            { id: "video", t: "Video y sonido", i: "pistas", n: a.idiomas ? "Audio: " + (idi[a.idiomas.audio] || "") : "Audio y formato" },
            { id: "subs", t: "Subtítulos", i: "subtitles", n: a.subtitulos ? (letra[a.subtitulos.size] || "Tamaño") + " · color y fondo" : "Tamaño, color y fondo" },
            { id: "vod", t: "Películas y series", i: "movies", n: "Inicio, Trakt y saltar intro" },
            { id: "perfiles", t: "Perfiles", i: "persona", n: a.perfil ? "Viendo: " + a.perfil.name : "Quién está viendo" },
            { id: "padres", t: "Control parental", i: "candado", n: a.hayPin ? "PIN puesto · " + hoy(a.bloqueos, "bloqueo", "bloqueos") : "Sin PIN" },
            { id: "plugins", t: "Plugins", i: "plugins", n: a.plugins && a.plugins.length ? hoy(a.plugins.length, "encendido", "encendidos") : "Agregar contenido" },
            { id: "color", t: "Color", i: "color", n: color ? color[0] : "El de T-Max" },
            { id: "programas", t: "Mis programas", i: "campana", n: recordatorios.length ? hoy(recordatorios.length, "aviso guardado", "avisos guardados") : "Sin avisos" },
            { id: "control", t: "Control remoto", i: "control", n: "Botones y teclas" },
            { id: "respaldo", t: "Respaldo", i: "descarga", n: "Guardar y pasar a la TV" },
            { id: "diag", t: "Diagnóstico", i: "pulso", n: "Registro de lo que pasó" },
            { id: "acerca", t: "Acerca de", i: "info", n: "Versión " + Qt.application.version }];
    }
    readonly property string cual: secciones[seccion].id
    readonly property var si: [{ v: true, t: "Sí" }, { v: false, t: "No" }]
    onVisibleChanged: if (visible) { dentro = directo; directo = false; leer(); leerCuadros(); }
    onDentroChanged: if (!dentro && visible) leerCuadros()
    function leerOcultos() { if (lista) cerebro.pedir("grupos", [lista, true], (g) => cerebro.pedir("ocultos", [], (c) => p.ocultos = { grupos: g.grupos.filter((x) => x.oculto), canales: c })); }
    function leerCuadros() { cerebro.pedir("recordatorios", [], (r) => p.recordatorios = r); leerOcultos(); }
    onCualChanged: leer()
    function leer() {
        cerebro.pedir("ajustes", [], (r) => p.ajustes(r));
        if (cual === "plugins") cerebro.pedir("plugins", [], (r) => p.plugins = r);
        if (cual === "perfiles") cerebro.pedir("perfiles", [], (r) => p.perfiles = r);
        if (cual === "programas") cerebro.pedir("recordatorios", [], (r) => p.recordatorios = r);
        if (cual === "diag") cerebro.pedir("registro", [], (r) => p.registroTexto = r);
        if (cual === "ocultos") leerOcultos();
    }
    function manda(n, a, despues) { cerebro.pedir(n, a, () => { cerebro.pedir("ajustes", [], (r) => p.ajustes(r)); if (despues) despues(); }, (e) => p.aviso(e)); }
    function sub(que) { const s = Object.assign({}, aj.subtitulos, que); cerebro.pedir("subtitulos", [s], (r) => { p.pistas(r); cerebro.pedir("ajustes", [], (x) => p.ajustes(x)); }); }
    function idioma(que) { manda("idiomas", [Object.assign({}, aj.idiomas, que)]); }
    function accion(a) {
        if (dentro) return op.accion(a);
        const n = secciones.length, c = seccion % porFila;
        if (a === "arriba") { if (seccion >= porFila) seccion -= porFila; } else if (a === "abajo") { if (seccion + porFila < n) seccion += porFila; }
        else if (a === "izquierda") { if (c > 0) seccion--; } else if (a === "derecha") { if (c < porFila - 1 && seccion < n - 1) seccion++; }
        else if (a === "ok") abrir(seccion); else if (a === "atras") salir();
    }
    function pin(titulo, texto, alSi) { pregunta({ titulo: titulo, texto: texto, campo: true, oculto: true, numeros: true, si: "Listo" }, alSi); }
    function hora(ms) { return new Date(ms).toLocaleString(Qt.locale("es_MX"), "ddd d, h:mm ap"); }
    MouseArea { anchors.fill: parent; hoverEnabled: true; onWheel: {} }
    Boton { x: 48; y: 24; icono: "back"; onTocado: if (p.dentro) p.dentro = false; else p.salir() }
    Row {
        x: 120; y: 51 - height / 2; spacing: 14
        Icono { visible: p.dentro; nombre: p.secciones[p.seccion].i; lado: 30; color: tema.acento; anchors.verticalCenter: parent.verticalCenter }
        Letra { font.pixelSize: 30; font.weight: Font.Bold; text: p.dentro ? p.secciones[p.seccion].t : "Ajustes" }
    }
    Grid {
        id: cuadros
        readonly property int filas: Math.ceil(p.secciones.length / p.porFila)
        readonly property real alto: Math.max(96, Math.min(250, (p.height - y - 60 - (filas - 1) * spacing) / filas))
        visible: !p.dentro
        x: 48; y: 104; width: Math.min(1900, p.width - 96); columns: p.porFila; spacing: 16
        Repeater {
            model: p.secciones.length
            Rectangle {
                id: cu
                required property int index
                readonly property var cuadro: p.secciones[index] || ({})
                readonly property bool actual: index === p.seccion && !control.conMouse
                width: (cuadros.width - (p.porFila - 1) * cuadros.spacing) / p.porFila; height: cuadros.alto; radius: 18
                color: actual ? tema.acento : rs.containsMouse && control.conMouse ? "#252930" : "#14161A"
                Icono { x: 20; y: 18; nombre: cu.cuadro.i || ""; lado: cuadros.alto < 130 ? 26 : 34; color: cu.actual ? "#0A0B0D" : tema.acento }
                Column {
                    x: 20; width: parent.width - 32; anchors { bottom: parent.bottom; bottomMargin: 16 } spacing: 2
                    Letra { width: parent.width; font.pixelSize: cuadros.alto > 210 ? 22 : 19; font.weight: Font.Bold; text: cu.cuadro.t || ""; color: cu.actual ? "#0A0B0D" : "#F4F5F7" }
                    Letra { width: parent.width; font.pixelSize: cuadros.alto > 210 ? 15 : 13; text: cu.cuadro.n || ""; color: cu.actual ? "#2E3412" : "#A4AAB4" }
                }
                MouseArea { id: rs; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: p.abrir(cu.index) }
            }
        }
    }
    Letra { visible: !p.dentro; x: 48; y: cuadros.y + cuadros.height + 18; font.pixelSize: 14; color: "#8A909A"; text: "Clic, flechas o control. Esc o Atrás para salir." }
    Opciones {
        id: op
        visible: p.dentro
        x: 48; y: 104; width: Math.min(1100, parent.width - 96); height: parent.height - y - 24 - (p.cual === "diag" ? 300 : 0)
        activa: p.dentro
        onSalir: p.dentro = false
        filas: {
            const a = p.aj; if (!a.vista) return [];
            const s = a.subtitulos;
            switch (p.cual) {
            case "canales": return [
                { texto: "Numeración", sub: "«Por grupo» empieza en 1 en cada grupo. «De la lista» usa el número que manda tu proveedor.", opciones: [{ v: "group", t: "Por grupo" }, { v: "list", t: "De la lista" }], valor: a.vista.numbering, al: (v) => p.manda("numeros", [v], p.cambio) },
                { texto: "Orden de los canales", sub: "El general. En el menú «…» de cada grupo puedes ponerle uno propio.", opciones: [{ v: "list", t: "De la lista" }, { v: "number", t: "Número" }, { v: "name", t: "Nombre" }], valor: a.vista.sort, al: (v) => p.manda("ordenGeneral", [v], p.cambio) }];
            case "video": return [
                { texto: "Audio", sub: "Si el canal o la película trae varios.", opciones: [{ v: "auto", t: "El del canal" }, { v: "es", t: "Español" }, { v: "en", t: "Inglés" }], valor: a.idiomas.audio, al: (v) => p.idioma({ audio: v }) },
                { texto: "Subtítulos", sub: "En TV en vivo, «Los del video» no los enciende solos: se piden con el botón.", opciones: [{ v: "off", t: "Apagados" }, { v: "auto", t: "Los del video" }, { v: "es", t: "Español" }, { v: "en", t: "Inglés" }], valor: a.idiomas.subs, al: (v) => p.idioma({ subs: v }) },
                { texto: "Formato de los canales", sub: "Para listas Xtream. Cada lista puede tener el suyo.", opciones: [{ v: "auto", t: "Auto" }, { v: "ts", t: "TS" }, { v: "m3u8", t: "HLS" }], valor: a.formato, al: (v) => p.manda("formatoVideo", [v]) },
                { texto: "Tolerante a fallas de la señal", sub: "Reconecta solo y aguanta cuadros dañados. Apágalo si algún canal se ve peor.", opciones: p.si, valor: a.tolerante, al: (v) => p.manda("tolerante", [v]) }];
            case "subs": return [
                { texto: "Tamaño", opciones: [{ v: "xsmall", t: "Muy chico" }, { v: "small", t: "Chico" }, { v: "medium", t: "Normal" }, { v: "large", t: "Grande" }, { v: "xlarge", t: "Muy grande" }], valor: s.size, al: (v) => p.sub({ size: v }) },
                { texto: "Color", opciones: [{ v: "white", t: "Blanco" }, { v: "yellow", t: "Amarillo" }, { v: "cyan", t: "Celeste" }, { v: "green", t: "Verde" }], valor: s.color, al: (v) => p.sub({ color: v }) },
                { texto: "Fondo", opciones: [{ v: "outline", t: "Contorno" }, { v: "box", t: "Caja oscura" }, { v: "soft", t: "Sombra suave" }, { v: "none", t: "Nada" }], valor: s.background, al: (v) => p.sub({ background: v }) },
                { texto: "Opacidad del fondo", opciones: [25, 50, 75, 100].map((n) => ({ v: n, t: n + " %" })), valor: s.opacity, al: (v) => p.sub({ opacity: v }) },
                { texto: "Altura", opciones: [{ v: 100, t: "Abajo" }, { v: 95, t: "Normal" }, { v: 88, t: "Más arriba" }, { v: 80, t: "Alto" }], valor: s.position, al: (v) => p.sub({ position: v }) },
                { texto: "Negrita", opciones: p.si, valor: s.bold, al: (v) => p.sub({ bold: v }) }];
            case "vod": return [
                { texto: "Saltar intro, resumen y créditos", sub: "Con TheIntroDB, una base de datos comunitaria: se le pregunta por el número del título que ves. No todos los títulos tienen datos.", opciones: [{ v: "off", t: "Apagado" }, { v: "button", t: "Con un botón" }, { v: "auto", t: "Solo" }], valor: a.saltar, al: (v) => p.manda("modoSaltar", [v]) },
                { titulo: "Recomendaciones del inicio" },
                { texto: "De dónde salen", sub: "Solo se piden listas públicas de lo más visto; nunca se manda qué ves. Con TMDB salen en español y también por plataforma.", opciones: [{ v: "cinemeta", t: "Cinemeta" }, { v: "tmdb", t: "TMDB" }, { v: "addon", t: "Mi servidor" }], valor: a.fichas.source, al: (v) => p.fuenteFichas(v) }]
                .concat(a.fichas.source === "tmdb" ? [{ texto: "Tu llave de TMDB", sub: "Es gratis: themoviedb.org → Ajustes → API. Se guarda solo en esta computadora. This product uses the TMDB API but is not endorsed or certified by TMDB.", boton: "Cambiar", al: () => p.pideLlave() }] : a.fichas.source === "addon" ? [{ texto: "Tu servidor", sub: a.fichas.addonUrl, boton: "Cambiar", al: () => p.pideServidor() }] : [],
                [{ titulo: "Trakt" }, a.trakt.connected ? { texto: "Conectado" + (a.trakt.user ? " como " + a.trakt.user : ""), sub: "Se manda a tu cuenta qué película o episodio ves y tu avance.", boton: "Desconectar", al: () => p.manda("traktSalir", []) }
                    : a.trakt.hasApp ? { texto: p.trakt ? "Escribe este código: " + p.trakt : "Conectar con tu cuenta", sub: p.trakt ? "En trakt.tv/activate, desde el celular o aquí mismo. Se conecta solo al aceptarlo." : "Te doy un código para escribir en la página de Trakt.", opciones: p.trakt ? [{ v: "abrir", t: "Abrir la página" }, { v: "no", t: "Cancelar" }] : [{ v: "si", t: "Conectar" }, { v: "llaves", t: "Cambiar llaves" }], valor: "", al: (v) => p.conTrakt(v) }
                    : { texto: "Llevar la cuenta de lo que ves en Trakt", sub: "Opcional. Crea tu app gratis en trakt.tv/oauth/applications (redirect: urn:ietf:wg:oauth:2.0:oob) y pega aquí sus dos llaves. Las mismas que usas en las otras T-Max sirven.", boton: "Poner llaves", al: () => p.llavesTrakt() }]);
            case "plugins": return [{ texto: "Agregar un plugin", sub: "Pega la dirección de su manifiesto (termina en .json). Corre encerrado: solo se conecta a los sitios que declara y no ve tus listas ni contraseñas.", boton: p.ocupado ? "Un momento…" : "Agregar", al: () => p.agregarPlugin() }]
                .concat(p.plugins.length ? [{ texto: "Buscar versiones nuevas", sub: "También se revisa solo, una vez al día.", boton: "Buscar", al: () => cerebro.pedir("pluginsBuscarNuevos", [], (l) => { p.aviso(l.length ? "Se actualizó: " + l.join(", ") : "Todos están al día."); p.leerPlugins(); }, (e) => p.aviso(e)) }] : [], ...p.plugins.map((x) => [{ titulo: x.nombre },
                    { texto: "Versión " + x.version + (x.autor ? " · " + x.autor : ""), sub: (x.descripcion ? x.descripcion + "  " : "") + "Se conecta a: " + x.sitios.join(", "), opciones: [{ v: true, t: "Encendido" }, { v: false, t: "Apagado" }].concat(x.fijo ? [] : [{ v: "quitar", t: "Quitar" }]), valor: x.activo, al: (v) => p.conPlugin(x, v) }]
                    .concat(x.campos.map((c) => ({ texto: c.nombre, sub: c.valor || c.ayuda, boton: "Cambiar", al: () => p.pregunta({ titulo: c.nombre, texto: "", campo: true, valor: c.valor, ejemplo: c.ayuda, si: "Guardar" }, (t) => { const o = {}; for (const y of x.campos) o[y.clave] = y.clave === c.clave ? t : y.valor; cerebro.pedir("pluginOpciones", [x.id, o], p.leerPlugins, (e) => p.aviso(e)); }) })))));
            case "color": return [{ texto: "Color de T-Max", sub: "Cambia al momento en todas las pantallas de esta computadora.", opciones: p.colores.map((c) => ({ v: c[1].toLowerCase(), t: c[0] })), valor: String(tema.acento), al: (v) => control.guardarAjuste("acento", v) }];
            case "ocultos": return (p.ocultos.grupos.length + p.ocultos.canales.length ? [] : [{ texto: "No hay nada oculto", sub: "Para ocultar un grupo o un canal, abre su menú: clic derecho, los tres puntos o la tecla O." }])
                .concat(p.ocultos.grupos.length ? [{ titulo: "Grupos" }] : [], p.ocultos.grupos.map((g) => ({ texto: g.nombre, sub: g.cuantos + " canales", boton: "Mostrar", al: () => cerebro.pedir("ocultarGrupo", [p.lista, g.sid, false], () => { p.leer(); p.cambio(); }) })),
                        p.ocultos.canales.length ? [{ titulo: "Canales" }] : [], p.ocultos.canales.map((c) => ({ texto: c.nombre, boton: "Mostrar", al: () => cerebro.pedir("ocultarCanal", [c.key, false], () => { p.leer(); p.cambio(); }) })));
            case "programas": return p.recordatorios.length ? p.recordatorios.map((x) => ({ texto: x.title, sub: x.channel_name + "  ·  " + p.hora(x.start), boton: "Quitar", al: () => cerebro.pedir("quitarRecordatorio", [x.id], p.leer) }))
                : [{ texto: "No tienes programas guardados", sub: "En la guía, elige un programa que todavía no empieza y toca «Avisarme». El aviso sale mientras T-Max esté abierta." }];
            case "perfiles": return [{ texto: "Al abrir T-Max", opciones: [{ v: true, t: "Preguntar quién ve" }, { v: false, t: "Entrar al último" }], valor: a.preguntar, al: (v) => p.manda("preguntarPerfil", [v]) },
                { texto: "Cada perfil tiene sus favoritos, recientes y avance", sub: "Lo oculto y el orden de los grupos es igual para todos.", boton: "Agregar perfil", al: () => p.pregunta({ titulo: "Nuevo perfil", campo: true, ejemplo: "Nombre", si: "Agregar" }, (n) => { if (n) cerebro.pedir("guardarPerfil", [{ id: "", name: n, kid: false, pin: "" }], (r) => p.perfiles = r); }) }, { titulo: "Perfiles" }]
                .concat(p.perfiles.map((x) => ({ texto: x.name + (x.id === a.perfil.id ? "  (en uso)" : ""), sub: [x.kid ? "Infantil: no ve nada bloqueado" : "", x.pin ? "Con PIN" : ""].filter((y) => y).join(" · "), opciones: [{ v: "usar", t: "Usar" }, { v: "nombre", t: "Nombre" }, { v: "kid", t: x.kid ? "Quitar infantil" : "Infantil" }, { v: "pin", t: x.pin ? "Quitar PIN" : "PIN" }].concat(x.id !== "main" && x.id !== a.perfil.id ? [{ v: "borrar", t: "Borrar" }] : []), valor: x.id === a.perfil.id ? "usar" : "",
                    al: (v) => p.perfil(x, v) })));
            case "padres": return [
                { texto: a.hayPin ? "Cambiar el PIN" : "Poner un PIN", sub: "Lo bloqueado no se ve en ningún lado hasta que se escribe el PIN. En un perfil infantil no se ve nunca.", boton: a.hayPin ? "Cambiar" : "Poner", al: () => p.ponerPin() },
                { texto: "Lo bloqueado", sub: a.bloqueos + (a.bloqueos === 1 ? " cosa bloqueada" : " cosas bloqueadas") + ". Se bloquea desde el menú de un grupo, canal o categoría.", boton: !a.hayPin ? "" : a.abierto ? "Volver a esconder" : "Mostrar ahora", al: () => { if (a.abierto) p.manda("cerrarBloqueos", [], p.cambio); else p.pin("PIN de control parental", "Se verá hasta que cierres T-Max o cambies de perfil.", (n) => p.manda("abrirBloqueos", [n], p.cambio)); } }]
                .concat(a.hayPin && a.bloqueos ? [{ texto: "Quitar todos los bloqueos", boton: "Quitar", peligro: true, al: () => p.pin("Escribe tu PIN", "", (n) => p.manda("borrarBloqueos", [n], p.cambio)) }] : []);
            case "respaldo": return [
                { texto: "Importar respaldo", sub: "De T-Max de iPad, iPhone, Android, TV o PC. Trae listas, favoritos, grupos y canales acomodados, ocultos, perfiles y avance.", boton: "Elegir archivo", al: () => p.ir("importar") },
                { texto: "Exportar respaldo", sub: "Para iPad, iPhone, Android o esta PC. Lleva tus contraseñas tal cual: guárdalo bien.", boton: "Guardar", al: () => p.ir("exportar") },
                { texto: "Exportar para T-Max TV", sub: "Se sube desde la página del celular en la tele.", boton: "Guardar", al: () => p.ir("exportar-tv") }];
            case "diag": return [{ texto: "Registro", sub: "Lo que ha pasado con los canales y las listas. No lleva direcciones ni contraseñas.", opciones: [{ v: "g", t: "Guardar" }, { v: "a", t: "Actualizar" }, { v: "b", t: "Borrar" }], valor: "", al: (v) => { if (v === "g") p.ir("guardar-registro"); else if (v === "a") p.leer(); else cerebro.pedir("borrarRegistro", [], p.leer); } }];
            case "acerca": return [{ texto: "T-Max " + Qt.application.version, sub: "Se revisa sola una vez al día.", boton: "Buscar versión nueva", al: () => p.revisarVersion() },
                { texto: "Software libre (GPL-3.0)", sub: "github.com/muguiwara23/t-max  ·  Todo corre en esta computadora: sin cuentas, sin servidores de T-Max y sin telemetría." },
                { texto: "T-Max es solo un reproductor", sub: "No incluye canales ni contenido. Usa únicamente listas que tengas derecho a ver." }];
            }
            return [];
        }
    }
    function pideLlave() { pregunta({ titulo: "Tu llave de TMDB", texto: "La «API Key» o el «Read Access Token».", campo: true, valor: aj.fichas.tmdbKey, si: "Guardar" }, (t) => { if (t) manda("fichas", [{ source: "tmdb", tmdbKey: t }], () => { p.aviso("Llave guardada"); p.cambio(); }); }); }
    function pideServidor() { pregunta({ titulo: "Dirección de tu servidor", texto: "Con el formato de Cinemeta (manifest.json).", campo: true, valor: aj.fichas.addonUrl, ejemplo: "https://…/manifest.json", si: "Guardar" }, (t) => { if (t) manda("fichas", [{ source: "addon", addonUrl: t }], p.cambio); }); }
    function fuenteFichas(v) { if (v === "tmdb" && !aj.fichas.tmdbKey) return pideLlave(); if (v === "addon" && !aj.fichas.addonUrl) return pideServidor(); manda("fichas", [{ source: v }], p.cambio); }
    function llavesTrakt() { pregunta({ titulo: "Client ID de tu app de Trakt", campo: true, si: "Seguir" }, (id) => { if (id) p.pregunta({ titulo: "Client Secret", campo: true, oculto: true, si: "Guardar" }, (s) => { if (s) p.manda("traktLlaves", [id, s]); }); }); }
    function conTrakt(v) {
        if (v === "llaves") return llavesTrakt();
        if (v === "abrir") return Qt.openUrlExternally("https://trakt.tv/activate");
        if (v === "no") { trakt = ""; return cerebro.pedir("traktDejar", []); }
        cerebro.pedir("traktConectar", [], (x) => p.trakt = x.codigo, (e) => p.aviso(e));
    }
    function agregarPlugin() {
        if (ocupado) return;
        pregunta({ titulo: "Dirección del plugin", campo: true, ejemplo: "https://…/manifest.json", si: "Revisar" }, (u) => {
            if (!u) return;
            p.ocupado = true;
            cerebro.pedir("pluginVer", [u], (m) => { p.ocupado = false; p.pregunta({ titulo: "¿Instalar «" + m.nombre + "»?", texto: [m.descripcion, (m.autor ? "De " + m.autor + ". " : "") + "Versión " + m.version + ".", "Solo podrá conectarse a: " + m.sitios.join(", ")].filter((t) => t).join("\n"), si: "Instalar" }, () => { p.ocupado = true; cerebro.pedir("pluginPoner", [u], (n) => { p.ocupado = false; p.aviso("«" + n + "» quedó instalado. Está en Plugins, en el menú de la izquierda."); p.leerPlugins(); }, (e) => { p.ocupado = false; p.aviso(e); }); }); }, (e) => { p.ocupado = false; p.aviso(e); });
        });
    }
    function conPlugin(x, v) {
        if (v === "quitar") return pregunta({ titulo: "¿Quitar «" + x.nombre + "»?", texto: "Se borran también sus opciones y su avance.", si: "Quitar", peligro: true }, () => cerebro.pedir("pluginQuitar", [x.id], p.leerPlugins, (e) => p.aviso(e)));
        cerebro.pedir("pluginPrender", [x.id, v], p.leerPlugins, (e) => p.aviso(e));
    }
    function perfil(x, v) {
        if (v === "usar") { if (x.id !== aj.perfil.id) p.ir("perfil:" + x.id); return; }
        if (v === "borrar") return pregunta({ titulo: "¿Borrar el perfil " + x.name + "?", texto: "Se pierden sus favoritos y su avance.", si: "Borrar", peligro: true }, () => cerebro.pedir("borrarPerfil", [x.id], (r) => p.perfiles = r, (e) => p.aviso(e)));
        const guarda = (y) => cerebro.pedir("guardarPerfil", [y], (r) => { p.perfiles = r; p.leer(); });
        if (v === "nombre") return pregunta({ titulo: "Nombre del perfil", campo: true, valor: x.name, si: "Guardar" }, (n) => { if (n) guarda(Object.assign({}, x, { name: n })); });
        if (v === "kid") return guarda(Object.assign({}, x, { kid: !x.kid }));
        if (v === "pin") { if (x.pin) return pin("PIN actual de " + x.name, "", (n) => { if (n === x.pin) guarda(Object.assign({}, x, { pin: "" })); else aviso("Ese no es el PIN."); }); pin("PIN para " + x.name, "4 números.", (n) => { if (/^\d{4}$/.test(n)) guarda(Object.assign({}, x, { pin: n })); else aviso("El PIN son 4 números."); }); }
    }
    function ponerPin() {
        const nuevo = (actual) => pin("PIN nuevo", "4 números.", (n) => { if (!/^\d{4}$/.test(n)) return aviso("El PIN son 4 números."); manda("ponerPin", [n, actual], () => p.aviso("PIN guardado")); });
        if (aj.hayPin) pin("PIN actual", "", nuevo); else nuevo("");
    }
    Rectangle {
        visible: p.dentro && p.cual === "diag"
        x: 48; y: parent.height - 320; width: op.width - 14; height: 296; radius: 14; color: "#14161A"
        Flickable {
            id: fr
            anchors { fill: parent; margins: 16 } clip: true; contentHeight: rt.implicitHeight; boundsBehavior: Flickable.StopAtBounds
            TextEdit { id: rt; width: fr.width; readOnly: true; selectByMouse: true; wrapMode: TextEdit.Wrap; color: "#A4AAB4"; font.family: "Manrope"; font.pixelSize: 13; text: p.registroTexto || "Todavía no hay nada." }
        }
        Barra { de: fr }
    }
}
