// Comprobaciones del refresco que ejecuta la portada.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../app/static/js/mapa_publico_integrado.js"), "utf8");
const inicial = {punto_id: 1, nombre: "Punto", direccion: "Dirección", latitud: -39.8,
    longitud: -73.2, materiales: ["Vidrio"], contenedores: [{codigo: "C1", estado: "Medio",
        porcentaje_llenado: 50, ultima_actualizacion: null}]};

class Nodo {
    constructor() { this.children = []; this.textContent = ""; this.eventos = {}; }
    addEventListener(nombre, fn) { this.eventos[nombre] = fn; }
    replaceChildren(...nodos) { this.children = nodos; }
    get firstElementChild() { return this.children[0]; }
    append(...nodos) { this.children.push(...nodos); }
}

function montar({leaflet = true} = {}) {
    const campos = {estado: new Nodo(), porcentaje: new Nodo(), fecha: new Nodo()};
    const bloque = {dataset: {contenedorCodigo: "C1"}, hidden: false,
        querySelector: selector => campos[selector.match(/"(.*?)"/)[1]]};
    const compartir = new Nodo();
    const tarjeta = {querySelector: selector => selector === "[data-compartir-punto]" ? compartir : null, dataset: {puntoId: "1"}, parentElement: {hidden: false, addEventListener() {}},
        querySelectorAll: () => [bloque]};
    const nodos = {
        "mapa-publico": {dataset: {endpoint: "/public/datos"}},
        "datos-mapa-publico": {textContent: JSON.stringify([inicial])},
        "mapa-aviso": new Nodo(), "estado-filtros-mapa": new Nodo(), "material": {value: "2", selectedOptions: [{textContent: "Vidrio"}]}
    };
    const timers = [], solicitudes = [], marcadores = [], eventos = {};
    const mapa = {
        centrados: 0, removidos: 0, desplazamientos: 0,
        setView(centro, zoom) { this.centrados++; this.centro = centro; this.zoom = zoom; },
        removeLayer() { this.removidos++; },
        on() {}
    };
    const L = {
        map: () => mapa,
        tileLayer: () => ({addTo() { return this; }, on() {}}),
        divIcon: opciones => opciones,
        marker: posicion => {
            const popup = {
                options: {autoPan: true},
                setContent(contenido) {
                    this.contenido = contenido;
                    if (this.abierto && this.options.autoPan) mapa.desplazamientos++;
                }
            };
            const marcador = {
                posicion, movimientos: 0, popup,
                addTo() { return this; },
                on() { return this; },
                bindPopup(p) { popup.setContent(p); return this; },
                getPopup() { return popup; },
                setLatLng(posicion) {
                    this.posicion = posicion;
                    this.movimientos++;
                    if (popup.abierto && popup.options.autoPan) mapa.desplazamientos++;
                }
            };
            marcadores.push(marcador);
            return marcador;
        }
    };
    const estado = {
        respuesta: {puntos: [{...inicial, materiales: ["<script>texto</script>"],
            contenedores: [{codigo: "C1", estado: "Lleno", porcentaje_llenado: 96,
                ultima_actualizacion: "2026-10-08T12:30:00Z"}]}]},
        fallar: false
    };
    const contexto = {L, URL, URLSearchParams, AbortController,
        window: {L: leaflet ? L : undefined, location: {href: "http://localhost/?material=2", search: "?material=2"},
            addEventListener: (nombre, fn) => { eventos[nombre] = fn; }},
        document: {getElementById: id => nodos[id], createElement: () => new Nodo(),
            querySelectorAll: selector => selector === "article[data-punto-id]" ? [tarjeta] : []},
        setTimeout: (fn, ms) => { const t = {fn, ms}; timers.push(t); return t; },
        clearTimeout: t => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
        console: {debug() {}},
        fetch: async url => {
            solicitudes.push(String(url));
            if (estado.fallar) throw new Error("temporal");
            return {ok: true, json: async () => estado.respuesta};
        }
    };
    vm.runInNewContext(script, contexto);
    async function consultar() {
        assert.equal(timers.length, 1);
        assert.equal(timers[0].ms, 5000);
        await timers.shift().fn();
    }
    return {estado, mapa, marcadores, solicitudes, campos, consultar, tarjeta, nodos, timers, eventos, compartir};
}

test("refresca el popup abierto y las tarjetas sin cambiar la vista ni mover coordenadas iguales", async () => {
    const {mapa, consultar, solicitudes, campos, marcadores, estado, tarjeta, eventos, timers, compartir} = montar();
    const marcador = marcadores[0];
    marcador.popup.abierto = true;
    mapa.setView([-40.1, -73.3], 10);
    await consultar();

    assert.deepEqual(solicitudes, ["http://localhost/public/datos?material=2"]);
    assert.equal(campos.estado.textContent, "Lleno");
    assert.equal(campos.porcentaje.textContent, "96.0%");
    assert.match(campos.fecha.textContent, /08-10-2026/);
    assert.ok(marcador.popup.contenido.children.some(nodo => nodo.textContent.includes("<script>texto</script>")));
    assert.equal(marcador.movimientos, 0);
    assert.equal(marcadores.length, 1);
    assert.deepEqual(mapa.centro, [-40.1, -73.3]);
    assert.equal(mapa.zoom, 10);
    assert.equal(mapa.centrados, 2);
    assert.equal(mapa.desplazamientos, 0);
    assert.equal(marcador.popup.options.autoPan, true);
    assert.equal(compartir.children.length, 2);
    assert.equal(new URL(compartir.children[1].href).searchParams.get("destination"), "-39.8,-73.2");

    estado.fallar = true;
    await consultar();
    assert.equal(campos.porcentaje.textContent, "96.0%");
    assert.equal(mapa.removidos, 0);

    estado.fallar = false;
    estado.respuesta.puntos[0].longitud = -73.1;
    await consultar();
    assert.equal(marcador.movimientos, 1);
    assert.deepEqual(Array.from(marcador.posicion), [-39.8, -73.1]);
    assert.equal(new URL(compartir.children[1].href).searchParams.get("destination"), "-39.8,-73.1");
    assert.equal(mapa.desplazamientos, 0);
    await consultar();
    assert.equal(marcador.movimientos, 1);

    estado.respuesta = {puntos: []};
    await consultar();
    assert.equal(mapa.removidos, 1);
    assert.equal(tarjeta.parentElement.hidden, true);

    estado.respuesta = {puntos: [inicial]};
    await consultar();
    assert.equal(marcadores.length, 2);
    assert.equal(tarjeta.parentElement.hidden, false);
    eventos.pagehide();
    assert.equal(timers.length, 0);
});

test("las tarjetas siguen consultando y actualizándose sin Leaflet", async () => {
    const {nodos, consultar, solicitudes, campos, marcadores, compartir} = montar({leaflet: false});
    assert.match(nodos["mapa-aviso"].textContent, /No se pudo cargar el mapa/);
    assert.match(nodos["estado-filtros-mapa"].textContent, /requieren el mapa interactivo/);
    await consultar();
    assert.equal(solicitudes.length, 1);
    assert.equal(campos.porcentaje.textContent, "96.0%");
    assert.equal(marcadores.length, 0);
    assert.equal(compartir.children.length, 2);
    assert.equal(new URL(compartir.children[1].href).searchParams.has("origin"), false);
});
