const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../app/static/js/mapa_publico_integrado.js"), "utf8");
const registros = JSON.parse(fs.readFileSync(path.join(__dirname, "../app/static/puntos_reciclaje.json"), "utf8"));
const categorias = {
    vidrio: /campanas de vidrio/i,
    pilas: /^pilas/i,
    aluminio: /latas de aluminio/i,
    pet: /pet 1/i,
    aceite: /^aceite/i,
    neumaticos: /^neumáticos/i
};

class Nodo {
    children = [];
    eventos = {};
    atributos = {};
    dataset = {};
    textContent = "";
    value = "";
    disabled = false;
    hidden = false;

    constructor(tag) { this.tag = tag; }
    append(...hijos) { this.children.push(...hijos); }
    replaceChildren(...hijos) { this.children = hijos; }
    addEventListener(evento, callback) { this.eventos[evento] = callback; }
    setAttribute(nombre, valor) { this.atributos[nombre] = valor; }
    click() { if (!this.disabled) return this.eventos.click?.(); }
}

const siguienteTurno = () => new Promise(resolve => setImmediate(resolve));

function montar({fallos = 0, puntos = registros, material = null} = {}) {
    const capas = new Set(), eventosMapa = {}, timers = [], solicitudes = [];
    const mapa = {
        centro: null, zoom: null, popup: null, remociones: 0,
        on(nombres, fn) { for (const nombre of nombres.split(" ")) eventosMapa[nombre] = fn; },
        setView(centro, zoom) {
            const zoomCambio = this.zoom !== zoom;
            this.centro = centro;
            this.zoom = zoom;
            if (zoomCambio) eventosMapa.zoomend?.();
            eventosMapa.moveend?.();
        },
        getZoom() { return this.zoom; },
        project([y, x], zoom) { return {x: x * 2 ** zoom, y: y * 2 ** zoom}; },
        removeLayer(capa) {
            this.remociones++;
            capas.delete(capa);
            if (this.popup === capa) this.popup = null;
        }
    };
    const L = {
        map: () => mapa,
        tileLayer: () => ({addTo() { return this; }, on() {}}),
        divIcon: opciones => opciones,
        marker: (posicion, opciones) => ({
            posicion, opciones, eventos: {},
            bindPopup(contenido) {
                this.popup = {contenido, update() {}, options: {autoPan: true}};
                return this;
            },
            addTo() { capas.add(this); return this; },
            on(nombre, fn) { this.eventos[nombre] = fn; return this; },
            openPopup() { mapa.popup = this; },
            getPopup() { return this.popup; },
            isPopupOpen() { return mapa.popup === this; }
        })
    };
    const filtros = Object.fromEntries(Object.keys(categorias).map(clave => {
        const boton = new Nodo("button");
        boton.dataset = {filtroMapa: clave};
        return [clave, boton];
    }));
    const nodos = {
        "mapa-publico": {dataset: {endpoint: "/public/datos", importedUrl: "/static/puntos_reciclaje.json"}},
        "datos-mapa-publico": {textContent: "[]"},
        "mapa-aviso": new Nodo("p"), "estado-filtros-mapa": new Nodo("p"),
        "ubicar-mas-cercano": new Nodo("button"), "reintentar-puntos-mapa": new Nodo("button"),
        "eco-ruta-resultados": new Nodo("ol"), "eco-ruta-estado": new Nodo("p"),
        "eco-ruta-limpiar": new Nodo("button"), "eco-ruta-modo": new Nodo("select"),
        "eco-ruta-prioridad": new Nodo("select"),
        "lista-puntos-ecovaldivia": new Nodo("div"),
        "panel-puntos-vacio": new Nodo("div"),
        "panel-puntos-estado": new Nodo("p"),
        "contador-puntos-ecovaldivia": new Nodo("span"),
        "buscar-punto": new Nodo("input"),
        "material": material ? {value: String(material.valor), selectedOptions: [{textContent: material.nombre}]} : null
    };
    const estado = {fallos, posicion: null, errorGeolocalizacion: null, peticionesUbicacion: 0};
    const contexto = {L, URL, URLSearchParams, AbortController,
        navigator: {geolocation: {getCurrentPosition(bien, error) {
            estado.peticionesUbicacion++;
            if (estado.errorGeolocalizacion) error(estado.errorGeolocalizacion);
            else bien({coords: estado.posicion});
        }}},
        window: {L, location: {href: "http://localhost/", search: ""}, innerWidth: 1280,
            addEventListener() {}, history: {replaceState() {}}},
        document: {
            getElementById: id => nodos[id], createElement: tag => new Nodo(tag),
            querySelectorAll: selector => selector === "[data-filtro-mapa]" ? Object.values(filtros) : []
        },
        setTimeout(fn, ms) { const timer = {fn, ms}; timers.push(timer); return timer; },
        clearTimeout(timer) { const i = timers.indexOf(timer); if (i !== -1) timers.splice(i, 1); },
        fetch: async url => {
            solicitudes.push(String(url));
            if (String(url) !== "/static/puntos_reciclaje.json") return {ok: true, json: async () => ({puntos: []})};
            if (estado.fallos > 0) {
                estado.fallos--;
                throw new Error("Sin JSON");
            }
            return {ok: true, json: async () => puntos};
        }
    };
    vm.runInNewContext(script, contexto);
    async function reintentar() {
        const i = timers.findIndex(t => t.ms === 3000);
        assert.notEqual(i, -1);
        await timers.splice(i, 1)[0].fn();
    }
    return {mapa, capas, filtros, nodos, estado, solicitudes, timers, reintentar};
}

function representados(capas) {
    return [...capas].reduce((total, capa) => total + (capa.opciones.icon.className === "punto-cluster-icono"
        ? parseInt(capa.opciones.title, 10) : 1), 0);
}

function nombresIndividuales(capas) {
    return [...capas].flatMap(capa => capa.opciones.icon.className === "punto-importado-icono"
        ? [capa.opciones.title]
        : capa.popup.contenido.children.filter(nodo => nodo.tag === "details").map(nodo => nodo.children[0].textContent)
    ).sort();
}

function nombresPorMaterial(clave) {
    return registros.filter(punto => categorias[clave].test(punto.categoria)).map(punto => punto.nombre).sort();
}

test("representa los 161 registros y los seis filtros consecutivos sin capas residuales", async () => {
    const {mapa, capas, filtros, nodos} = montar();
    await siguienteTurno();
    assert.equal(registros.length, 161);
    assert.equal(representados(capas), 161);
    assert.ok(capas.size < 161);
    const esperados = {vidrio: 33, pilas: 64, aluminio: 60, pet: 60, aceite: 3, neumaticos: 1};
    for (const [clave, cantidad] of Object.entries(esperados)) {
        filtros[clave].click();
        assert.equal(representados(capas), cantidad, clave);
        assert.match(nodos["estado-filtros-mapa"].textContent, new RegExp("^" + cantidad + "\\b"));
        assert.equal(Object.values(filtros).filter(boton => boton.atributos["aria-pressed"] === "true").length, 1);
    }
    filtros.neumaticos.click();
    assert.equal(representados(capas), 161);
    const agrupacion = [...capas].find(capa => capa.eventos.click);
    agrupacion.eventos.click();
    assert.equal(mapa.zoom, 15);
    assert.equal(representados(capas), 161);

    mapa.setView(mapa.centro, 16);
    const todos = registros.map(punto => punto.nombre).sort();
    for (const clave of Object.keys(esperados)) {
        filtros[clave].click();
        assert.deepEqual(nombresIndividuales(capas), nombresPorMaterial(clave), clave);
        filtros[clave].click();
        assert.deepEqual(nombresIndividuales(capas), todos);
    }
});

test("conserva una ventana convencional al desplazar y al cambiar a un filtro que incluye el punto", async () => {
    const {mapa, capas, filtros} = montar();
    await siguienteTurno();
    mapa.setView(mapa.centro, 16);
    const individual = [...capas].find(capa => capa.opciones.title.startsWith("Neumáticos"));
    individual.openPopup();
    const remociones = mapa.remociones;
    mapa.setView([-39.8, -73.2], 16);
    assert.equal(mapa.popup, individual);
    assert.equal(mapa.remociones, remociones);
    filtros.neumaticos.click();
    assert.equal(mapa.popup, individual);
    assert.ok(capas.has(individual));
    filtros.vidrio.click();
    assert.equal(mapa.popup, null);
    assert.equal(capas.has(individual), false);
});

test("los grupos con coordenadas coincidentes conservan todos sus registros en el selector", async () => {
    const original = registros[0];
    const copia = {...original, nombre: `${original.nombre} (copia)`,
        id_convencional: "00000000-0000-0000-0000-000000000000"};
    const puntos = [...registros, copia];
    const {mapa, capas} = montar({puntos});
    await siguienteTurno();
    mapa.setView(mapa.centro, 19);
    const porCoordenada = new Map();
    for (const punto of puntos) {
        const clave = [punto.latitud, punto.longitud].join(",");
        if (!porCoordenada.has(clave)) porCoordenada.set(clave, []);
        porCoordenada.get(clave).push(punto.nombre);
    }
    const agrupados = [...capas].filter(capa => capa.popup.contenido.className === "mapa-popup mapa-puntos-coincidentes");
    assert.equal(agrupados.length, 1);
    for (const capa of agrupados) {
        capa.openPopup();
        const detalles = capa.popup.contenido.children.filter(nodo => nodo.tag === "details");
        assert.deepEqual(detalles.map(detalle => detalle.children[0].textContent), porCoordenada.get(capa.posicion.join(",")));
        for (const detalle of detalles) {
            assert.equal(detalle.children[0].textContent, detalle.children[1].children[1].textContent);
        }
    }
    assert.equal(representados(capas), puntos.length);
});

test("la geolocalización respeta el filtro, sugiere destinos sin mover el mapa y solo abre el elegido", async () => {
    const {mapa, filtros, nodos, estado, solicitudes} = montar();
    await siguienteTurno();
    const boton = nodos["ubicar-mas-cercano"];
    const resultados = nodos["eco-ruta-resultados"];
    const zoomInicial = mapa.zoom;
    const centroInicial = mapa.centro;
    const solicitudesIniciales = solicitudes.slice();
    filtros.neumaticos.click();
    estado.posicion = {latitude: -39.808188, longitude: -73.262742};
    boton.click();
    assert.equal(estado.peticionesUbicacion, 1);
    assert.equal(resultados.children.length, 1);
    assert.match(resultados.children[0].children[0].textContent, /Parque Harnecker/);
    assert.equal(mapa.zoom, zoomInicial);
    assert.equal(mapa.centro, centroInicial);
    assert.equal(mapa.popup, null);
    assert.equal(boton.disabled, false);
    const enlace = resultados.children[0].children.find(n => n.tag === "a");
    const url = new URL(enlace.href);
    assert.equal(url.origin, "https://www.google.com");
    const destino = registros.find(p => /Neumáticos.*Parque Harnecker/.test(p.nombre));
    assert.equal(url.searchParams.get("destination"), `${destino.latitud},${destino.longitud}`);
    assert.equal(url.searchParams.has("origin"), false);
    assert.deepEqual([...url.searchParams.keys()].sort(), ["api", "destination", "travelmode"]);
    nodos["eco-ruta-modo"].value = "bicycling";
    enlace.click();
    assert.equal(new URL(enlace.href).searchParams.get("travelmode"), "bicycling");
    assert.deepEqual(solicitudes, solicitudesIniciales);
    resultados.children[0].children.find(n => n.tag === "button").click();
    assert.equal(mapa.zoom, 16);
    assert.match(mapa.popup.opciones.title, /Parque Harnecker/);

    filtros.vidrio.click();
    assert.equal(resultados.children.length, 0);
    boton.click();
    assert.equal(estado.peticionesUbicacion, 2);
    assert.equal(resultados.children.length, 3);
    assert.ok(resultados.children.every(fila => /^Vidrio/.test(fila.children[0].textContent)));
    assert.match(resultados.children[0].children[0].textContent, /F3496/);
    resultados.children[0].children.find(n => n.tag === "button").click();
    assert.deepEqual(Array.from(mapa.popup.posicion), [-39.808188, -73.262742]);
    assert.match(mapa.popup.opciones.title, /F3496/);
    estado.errorGeolocalizacion = {code: 1};
    boton.click();
    assert.match(nodos["eco-ruta-estado"].textContent, /No autorizaste/);
    assert.equal(resultados.children.length, 0);
    assert.equal(boton.disabled, false);
    assert.deepEqual(solicitudes, solicitudesIniciales);
});

test("las fichas convencionales replican el formato de las tarjetas de la app y parten ocultas", async () => {
    const {nodos} = montar();
    await siguienteTurno();
    const lista = nodos["lista-puntos-ecovaldivia"];
    assert.equal(lista.children.length, 161);
    assert.equal(nodos["contador-puntos-ecovaldivia"].textContent, "0");
    assert.equal(nodos["panel-puntos-vacio"].hidden, false);
    assert.equal(nodos["panel-puntos-estado"].hidden, true);

    const primera = lista.children[0];
    assert.equal(primera.tag, "div");
    assert.equal(primera.hidden, true);
    const tarjeta = primera.children[0];
    assert.equal(tarjeta.tag, "article");
    assert.equal(tarjeta.className, "card h-100");
    assert.equal(tarjeta.atributos["data-punto-convencional-id"], "0");
    const cuerpo = tarjeta.children[0];
    assert.equal(cuerpo.className, "card-body");
    const [titulo, direccion, tituloMateriales, materiales, categoria] = cuerpo.children;
    assert.equal(titulo.className, "h4 card-title");
    assert.equal(titulo.textContent, registros[0].nombre);
    assert.equal(direccion.className, "small text-secondary point-address");
    assert.equal(direccion.children[1].textContent, "club regata");
    assert.equal(tituloMateriales.className, "visually-hidden");
    assert.deepEqual(materiales.children.map(nodo => nodo.textContent), ["Latas de aluminio", "PET 1"]);
    assert.equal(categoria.textContent, `Categoría: ${registros[0].categoria.replace(" (61)", "")}`);
});

test("al seleccionar un punto en el mapa se muestra solo su ficha", async () => {
    const {capas, nodos} = montar();
    await siguienteTurno();
    const lista = nodos["lista-puntos-ecovaldivia"];
    const marcador = [...capas].find(capa => capa.opciones.icon.className === "punto-importado-icono");
    marcador.eventos.click();
    const visibles = lista.children.filter(nodo => !nodo.hidden);
    assert.equal(visibles.length, 1);
    assert.equal(visibles[0].children[0].children[0].children[0].textContent, marcador.opciones.title);
    assert.equal(nodos["contador-puntos-ecovaldivia"].textContent, "1");
    assert.equal(nodos["panel-puntos-vacio"].hidden, true);
});

test("los filtros de categoría del mapa siguen filtrando los marcadores convencionales", async () => {
    const {filtros, nodos, capas} = montar();
    await siguienteTurno();
    filtros.vidrio.click();
    assert.equal(representados(capas), 33);
    assert.equal(nodos["contador-puntos-ecovaldivia"].textContent, "33");
    const visibles = nodos["lista-puntos-ecovaldivia"].children.filter(n => !n.hidden);
    assert.deepEqual(visibles.map(n => n.children[0].children[0].children[0].textContent).sort(), nombresPorMaterial("vidrio"));
    filtros.vidrio.click();
    assert.equal(representados(capas), 161);
    assert.equal(nodos["contador-puntos-ecovaldivia"].textContent, "0");
});

function normalizar(valor) {
    return String(valor).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

async function buscar(nodos, timers, texto) {
    const entrada = nodos["buscar-punto"];
    entrada.value = texto;
    entrada.eventos.input();
    const indice = timers.findIndex(timer => timer.ms === 250);
    assert.notEqual(indice, -1, "falta el retardo de la búsqueda");
    await timers.splice(indice, 1)[0].fn();
    await siguienteTurno();
}

test("la búsqueda filtra los puntos limpios por nombre o dirección sin tildes", async () => {
    const {nodos, capas, timers} = montar();
    await siguienteTurno();
    const lista = nodos["lista-puntos-ecovaldivia"];
    const visibles = () => lista.children.filter(nodo => !nodo.hidden);
    const esperados = registros.filter(registro =>
        normalizar(`${registro.nombre} ${registro.categoria} ${registro.descripcion}`).includes("picarte"));
    assert.ok(esperados.length > 0);

    await buscar(nodos, timers, "picarte");
    assert.equal(visibles().length, esperados.length);
    assert.equal(nodos["contador-puntos-ecovaldivia"].textContent, String(esperados.length));
    assert.match(nodos["panel-puntos-estado"].textContent, /puntos coinciden con «picarte»/);
    assert.equal(representados(capas), esperados.length);
    const titulos = visibles().map(nodo => nodo.children[0].children[0].children[0].textContent).sort();
    assert.deepEqual(titulos, esperados.map(registro => registro.nombre).sort());

    await buscar(nodos, timers, "neumaticos");
    assert.equal(visibles().length, 1);

    await buscar(nodos, timers, "");
    assert.equal(visibles().length, 0);
    assert.equal(nodos["panel-puntos-vacio"].hidden, false);
    assert.equal(nodos["panel-puntos-estado"].hidden, true);
});

test("el selector de material filtra también las fichas de los puntos limpios", async () => {
    const vidrio = montar({material: {valor: 3, nombre: "Vidrio"}});
    await siguienteTurno();
    assert.equal(vidrio.nodos["lista-puntos-ecovaldivia"].children.filter(nodo => !nodo.hidden).length, 33);
    assert.equal(vidrio.nodos["contador-puntos-ecovaldivia"].textContent, "33");
    assert.match(vidrio.nodos["panel-puntos-estado"].textContent, /33 puntos coinciden con el material «Vidrio»/);
    assert.equal(representados(vidrio.capas), 33);

    const carton = montar({material: {valor: 2, nombre: "Cartón"}});
    await siguienteTurno();
    assert.equal(carton.nodos["lista-puntos-ecovaldivia"].children.filter(nodo => !nodo.hidden).length, 0);
    assert.match(carton.nodos["panel-puntos-estado"].textContent, /Ningún punto coincide con el material «Cartón»/);

    const combinado = montar({material: {valor: 3, nombre: "Vidrio"}});
    await siguienteTurno();
    await buscar(combinado.nodos, combinado.timers, "picarte");
    assert.equal(combinado.nodos["lista-puntos-ecovaldivia"].children.filter(nodo => !nodo.hidden).length, 0);
    assert.match(combinado.nodos["panel-puntos-estado"].textContent,
        /Ningún punto coincide con «picarte» y el material «Vidrio»/);
});

test("el popup convencional conserva los campos esenciales y ofrece enlaces seguros de destino", async () => {
    const {mapa, capas} = montar();
    await siguienteTurno();
    mapa.setView(mapa.centro, 16);
    const capa = [...capas].find(candidata => candidata.opciones.icon.className === "punto-importado-icono");
    const [tipo, titulo, ubicacion, materiales, categoria] = capa.popup.contenido.children;
    assert.equal(capa.popup.contenido.children.length, 8);
    const reporte = capa.popup.contenido.children[5];
    assert.equal(reporte.tag, "button");
    assert.equal(reporte.textContent, "Reportar un problema");
    assert.equal(reporte.dataset.puntoNombre, titulo.textContent);
    assert.ok(registros.some(p => "conv:" + p.id_convencional === reporte.dataset.puntoId));
    assert.equal(tipo.textContent, "Punto limpio convencional");
    assert.equal(titulo.textContent, capa.opciones.title);
    assert.ok(ubicacion.textContent.length > 0);
    assert.match(materiales.textContent, /^Materiales: /);
    assert.match(categoria.textContent, /^Categoría: /);
    const [compartir, ruta] = capa.popup.contenido.children.slice(6);
    const punto = registros.find(p => p.nombre === titulo.textContent);
    const whatsapp = new URL(compartir.href);
    assert.equal(whatsapp.origin, "https://wa.me");
    assert.match(whatsapp.searchParams.get("text"), /Ubicación registrada/);
    assert.ok(whatsapp.searchParams.get("text").includes(punto.nombre));
    const osm = new URL(whatsapp.searchParams.get("text").split(": ").at(-1));
    assert.equal(osm.origin, "https://www.openstreetmap.org");
    assert.equal(osm.searchParams.get("mlat"), String(punto.latitud));
    assert.equal(osm.searchParams.get("mlon"), String(punto.longitud));
    const maps = new URL(ruta.href);
    assert.equal(maps.origin, "https://www.google.com");
    assert.equal(maps.searchParams.get("destination"), `${punto.latitud},${punto.longitud}`);
    assert.equal(maps.searchParams.has("origin"), false);
    for (const enlace of [compartir, ruta]) {
        assert.equal(enlace.tag, "a");
        assert.equal(enlace.target, "_blank");
        assert.equal(enlace.rel, "noopener noreferrer");
    }
    for (const nodo of capa.popup.contenido.children.slice(0, 6)) {
        assert.doesNotMatch(nodo.textContent, /Coordenadas|Google Maps|Convenio|Administración|Folio|^N°|^ID /);
    }
});

test("una caída temporal del JSON recupera los puntos con un reintento automático", async () => {
    const {capas, filtros, nodos, solicitudes, reintentar} = montar({fallos: 1});
    await siguienteTurno();
    assert.match(nodos["estado-filtros-mapa"].textContent, /Reintentando/);
    assert.equal(filtros.vidrio.disabled, true);
    await reintentar();
    assert.equal(solicitudes.length, 2);
    assert.equal(representados(capas), 161);
    assert.equal(filtros.vidrio.disabled, false);
    assert.equal(nodos["reintentar-puntos-mapa"].hidden, true);
});

test("el fallo permanente se informa tras tres intentos y permite recuperación manual", async () => {
    const {capas, estado, nodos, timers, solicitudes, reintentar} = montar({fallos: 3});
    const boton = nodos["reintentar-puntos-mapa"];
    await siguienteTurno();
    await reintentar();
    await reintentar();
    assert.match(nodos["estado-filtros-mapa"].textContent, /Los contenedores inteligentes siguen disponibles/);
    assert.equal(solicitudes.length, 3);
    assert.equal(capas.size, 0);
    assert.equal(boton.hidden, false);
    assert.equal(timers.some(t => t.ms === 3000), false);
    estado.fallos = 0;
    await boton.click();
    assert.equal(boton.hidden, true);
    assert.equal(solicitudes.length, 4);
    assert.equal(representados(capas), 161);
});


test("todos los puntos convencionales tienen un botón con identificador persistente", async () => {
    const {nodos} = montar();
    await siguienteTurno();
    const lista = nodos["lista-puntos-ecovaldivia"];
    assert.equal(lista.children.length, registros.length);
    const ids = lista.children.map((envoltorio, i) => {
        const cuerpo = envoltorio.children[0].children[0];
        const boton = cuerpo.children.find(n => n.tag === "button" && n.className.includes("btn-avisar-problema"));
        assert.ok(boton);
        assert.equal(boton.dataset.puntoId, "conv:" + registros[i].id_convencional);
        return boton.dataset.puntoId;
    });
    assert.equal(new Set(ids).size, registros.length);
});
