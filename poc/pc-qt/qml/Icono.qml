import QtQuick
// Los mismos iconos de T-Max (clients/ios/src/ui/Icon.tsx).
Image {
    property string nombre
    property color color: "#F4F5F7"
    property int lado: 22
    readonly property var lineas: ({
        live: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="m8 3 4 4 4-4"/>',
        settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
        list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
        plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="m15 18-6-6 6-6"/>', chevron: '<path d="m9 6 6 6-6 6"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>',
        prev: '<path d="M6 5v14"/><path d="M18 5 9 12l9 7z"/>', next: '<path d="M18 5v14"/><path d="M6 5l9 7-9 7z"/>',
        subtitles: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/>',
        audio: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
        expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', collapse: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
        multi: '<rect x="3" y="5" width="8" height="6" rx="1"/><rect x="13" y="5" width="8" height="6" rx="1"/><rect x="3" y="13" width="8" height="6" rx="1"/><rect x="13" y="13" width="8" height="6" rx="1"/>',
        flotante: '<rect x="3" y="4" width="18" height="15" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>',
        control: '<rect x="7" y="2" width="10" height="20" rx="4"/><circle cx="12" cy="8" r="2.4"/><path d="M10.5 14h.01M13.5 14h.01M10.5 17h.01M13.5 17h.01"/>',
        movies: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
        series: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M6 4.5h12"/><path d="m10 11.5 5 2.5-5 2.5z"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
        star: '<path d="m12 3 2.8 5.8 6.2.8-4.5 4.4 1.1 6.3L12 17.3 6.4 20.3l1.1-6.3L3 9.6l6.2-.8z"/>', check: '<path d="m5 12 5 5L20 7"/>',
        restart: '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 3.5v5h5"/>', atras10: '<path d="M12 6 6 12l6 6M19 6l-6 6 6 6"/>', adelante10: '<path d="m12 6 6 6-6 6M5 6l6 6-6 6"/>',
        speed: '<path d="M4 17a8.5 8.5 0 1 1 16 0"/><path d="m12 15 4-5"/>',
        mudo: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m17 9.5 5 5M22 9.5l-5 5"/>', pistas: '<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>',
        reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', izq: '<path d="m15 18-6-6 6-6"/>',
        mas: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>', abajo: '<path d="m6 9 6 6 6-6"/>', arriba: '<path d="m6 15 6-6 6 6"/>', editar: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
        basura: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', ojo: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', noojo: '<path d="M3 3l18 18M10 5.2A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.5 6.7A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4.5-1.1"/>',
        candado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', mover: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>', persona: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', campana: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>', descarga: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
        grabar: '<circle cx="12" cy="12" r="9"/>', luna: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.500 10.500z"/>', plugins: '<path d="M9 7V3M15 7V3M6 7h12v5a6 6 0 0 1-12 0zM12 18v3"/>', carpeta: '<path d="M3 6h6l2 2h10v11H3z"/>', color: '<path d="M12 3s7 7 7 11.500a7 7 0 0 1-14 0C5 10 12 3 12 3z"/>',
        guia: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M9 4v17"/>',
        pulso: '<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
    })
    readonly property var rellenos: ({ grabando: '<circle cx="12" cy="12" r="7"/>', play: '<path d="M7 4v16l13-8z"/>', estrella: '<path d="m12 3 2.8 5.8 6.2.8-4.5 4.4 1.1 6.3L12 17.3 6.4 20.3l1.1-6.3L3 9.6l6.2-.8z"/>', pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>' })
    width: lado; height: lado
    sourceSize: Qt.size(lado * 2, lado * 2)
    source: {
        const c = String(color), r = rellenos[nombre];
        const g = r ? '<g fill="' + c + '">' + r : '<g fill="none" stroke="' + c + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (lineas[nombre] || '');
        return 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' + g + '</g></svg>');
    }
}
