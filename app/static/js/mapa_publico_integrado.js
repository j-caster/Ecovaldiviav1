"use strict";

(() => {
    const INTERVALO_ACTUALIZACION_MS = 5000;
    const ESPERA_REINTENTO_IMPORTADOS_MS = 3000;
    const MAX_INTENTOS_IMPORTADOS = 3;
    const ZOOM_PUNTOS_INDIVIDUALES = 16;
    const FORMATO_CHILE = new Intl.DateTimeFormat("es-CL", {
        timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    });

    function fechaChile(valor) {
        if (!valor) return null;
        const fecha = new Date(valor);
        if (Number.isNaN(fecha.getTime())) return null;
        const partes = {};
        for (const parte of FORMATO_CHILE.formatToParts(fecha)) partes[parte.type] = parte.value;
        return `${partes.day}-${partes.month}-${partes.year} ${partes.hour}:${partes.minute}:${partes.second}`;
    }

    function haceTiempo(minutos) {
        if (minutos === null || minutos === undefined) return "Sin actualización registrada";
        if (minutos < 1) return "hace menos de 1 min";
        if (minutos < 60) return `hace ${minutos} min`;
        const horas = Math.floor(minutos / 60);
        if (horas < 24) return `hace ${horas} h`;
        const dias = Math.floor(horas / 24);
        return dias === 1 ? "hace 1 día" : `hace ${dias} días`;
    }

    function normalizarTexto(valor) {
        return String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    }

    function textoBusqueda() {
        return entradaBusqueda ? normalizarTexto(entradaBusqueda.value) : "";
    }

    function coincideBusqueda(...valores) {
        const aguja = textoBusqueda();
        return !aguja || valores.some(valor => normalizarTexto(valor).includes(aguja));
    }

    const CATEGORIAS_MATERIAL = [
        ["vidrio", /vidrio/],
        ["pilas", /pila/],
        ["aluminio", /aluminio|latas?\b/],
        ["pet", /\bpet\b/],
        ["aceite", /aceite/],
        ["neumaticos", /neumatic/]
    ];

    // El selector trae materiales de la base; se traducen a las categorías del JSON importado.
    function materialSeleccionado() {
        if (!selectMaterial || !selectMaterial.value) return null;
        const opcion = (selectMaterial.selectedOptions && selectMaterial.selectedOptions[0])
            || (selectMaterial.options && selectMaterial.options[selectMaterial.selectedIndex]);
        const nombre = opcion ? String(opcion.textContent || "").trim() : "";
        const normalizado = normalizarTexto(nombre);
        return {
            nombre,
            categorias: CATEGORIAS_MATERIAL.filter(([, patron]) => patron.test(normalizado)).map(([clave]) => clave)
        };
    }

    const contenedor = document.getElementById("mapa-publico");
    const datos = document.getElementById("datos-mapa-publico");
    const aviso = document.getElementById("mapa-aviso");
    const estadoFiltros = document.getElementById("estado-filtros-mapa");
    const listaPuntos = document.getElementById("lista-puntos-ecovaldivia");
    const panelVacio = document.getElementById("panel-puntos-vacio");
    const estadoPanel = document.getElementById("panel-puntos-estado");
    const contadorPanel = document.getElementById("contador-puntos-ecovaldivia");
    const selectMaterial = document.getElementById("material");
    const entradaBusqueda = document.getElementById("buscar-punto");
    if (!contenedor || !datos) return;

    let puntosInteligentes = [];
    try {
        const iniciales = JSON.parse(datos.textContent);
        if (Array.isArray(iniciales)) puntosInteligentes = iniciales;
    } catch {
        // La primera consulta periódica puede recuperar los datos de las tarjetas.
    }

    const puntosPorId = new Map(puntosInteligentes.map(punto => [String(punto.punto_id), punto]));
    const tarjetasInteligentes = new Map();

    function esControl(nodo) {
        return Boolean(nodo && typeof nodo.closest === "function"
            && nodo.closest("button, a, summary, input, label"));
    }

    for (const articulo of document.querySelectorAll("article[data-punto-id]")) {
        const id = String(articulo.dataset.puntoId);
        tarjetasInteligentes.set(id, articulo);
        const envoltorio = articulo.parentElement;
        if (envoltorio) {
            envoltorio.addEventListener("click", evento => {
                if (esControl(evento.target)) return;
                seleccionar("inteligente", id, {centrar: true});
            });
        }
    }

    function parrafo(texto) {
        const p = document.createElement("p");
        p.textContent = texto;
        return p;
    }

    function popupInteligente(punto) {
        const contenido = document.createElement("div");
        contenido.className = "mapa-popup";
        const tipo = document.createElement("span");
        tipo.className = "mapa-tipo inteligente";
        tipo.textContent = "Contenedor inteligente";
        const titulo = document.createElement("h3");
        titulo.className = "h6";
        titulo.textContent = punto.nombre;
        contenido.append(tipo, titulo, parrafo(punto.direccion),
            parrafo(`Materiales: ${punto.materiales.join(", ") || "Sin materiales registrados"}`));
        for (const c of punto.contenedores) {
            const porcentaje = Number.isFinite(c.porcentaje_llenado)
                ? `${c.porcentaje_llenado.toFixed(1)}%` : "Sin datos de llenado";
            const sinConexion = c.conectividad === "OFFLINE" ? " · sensor sin conexión" : "";
            contenido.append(parrafo(`${c.codigo}: ${c.estado || "Sin estado"} · ${porcentaje}${sinConexion}`));
        }
        if (!punto.contenedores.length) contenido.append(parrafo("Sin contenedores activos registrados."));
        return contenido;
    }

    function limpiarTexto(valor) {
        if (typeof valor !== "string") return "";
        return valor
            .replace(/<br\s*\/?>/gi, " ")
            .replace(/<[^>]*>/g, " ")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&amp;/gi, "&")
            .replace(/\s+/g, " ")
            .trim();
    }

    // El origen (Google My Maps) guarda cada dato como "Etiqueta valor<br>...".
    // Se extraen solo los campos que la app ya muestra en sus propias tarjetas.
    function campoImportado(segmentos, etiquetas) {
        for (const etiqueta of etiquetas) {
            const prefijo = `${etiqueta.toLowerCase()} `;
            for (const segmento of segmentos) {
                if (segmento.toLowerCase().startsWith(prefijo)) {
                    return segmento.slice(prefijo.length).trim();
                }
            }
        }
        return "";
    }

    function detalleImportado(punto) {
        const segmentos = String(punto.descripcion || "").split(/<br\s*\/?>/i)
            .map(limpiarTexto).filter(Boolean);
        const ubicacion = campoImportado(segmentos, ["Dirección ruta", "Dirección", "Ubicación", "Lugar"]);
        const materiales = campoImportado(segmentos, ["Materiales", "Material"])
            .split(/\s+y\s+|,\s*/)
            .map(valor => valor.replace(/\s*\([^)]*\)\s*$/, "").trim())
            .filter(Boolean);
        const categoria = String(punto.categoria || "").replace(/\s*\(\d+\)\s*$/, "").trim();
        return {
            ubicacion: ubicacion || `Latitud ${punto.latitud}, longitud ${punto.longitud}`,
            materiales,
            categoria: categoria || "Sin categoría"
        };
    }

    function popupImportado(punto, detalle = detalleImportado(punto)) {
        const contenido = document.createElement("div");
        contenido.className = "mapa-popup";
        const tipo = document.createElement("span");
        tipo.className = "mapa-tipo convencional";
        tipo.textContent = "Punto limpio convencional";
        const titulo = document.createElement("h3");
        titulo.className = "h6";
        titulo.textContent = String(punto.nombre || "Punto de reciclaje");
        const ubicacion = document.createElement("p");
        ubicacion.textContent = detalle.ubicacion;
        const materiales = document.createElement("p");
        materiales.textContent = `Materiales: ${detalle.materiales.join(", ") || "Sin materiales registrados"}`;
        const categoria = document.createElement("p");
        categoria.textContent = `Categoría: ${detalle.categoria}`;
        contenido.append(tipo, titulo, ubicacion, materiales, categoria);
        return contenido;
    }

    const mapa = window.L ? L.map(contenedor, {scrollWheelZoom: false}) : null;
    const marcadoresInteligentes = new Map();

    if (mapa) {
        mapa.setView([-39.8142, -73.2459], 13);
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(mapa);
        tiles.on("tileerror", () => {
            if (aviso) aviso.textContent = "No se pudo cargar parte del mapa base. Las tarjetas siguen disponibles.";
        });
    } else if (aviso) {
        aviso.textContent = "No se pudo cargar el mapa. Consulta los puntos en las tarjetas.";
    }

    function coordenadasValidas(punto) {
        return Number.isFinite(punto.latitud) && Number.isFinite(punto.longitud)
            && Math.abs(punto.latitud) <= 90 && Math.abs(punto.longitud) <= 180;
    }

    function iconoInteligente() {
        return L.divIcon({
            className: "punto-inteligente-icono",
            html: '<span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" '
                + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
                + '<path d="M12 3.8 15 9.4 9 9.4ZM18 14.4 12 14.4 15 20ZM6 14.4 12 14.4 9 20Z"/></svg></span>',
            iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30]
        });
    }

    function actualizarMapaInteligente(nuevosPuntos) {
        if (!mapa) return;
        const ids = new Set();
        for (const punto of nuevosPuntos) {
            if (!coordenadasValidas(punto) || !coincideBusqueda(punto.nombre, punto.direccion)) continue;
            const id = String(punto.punto_id);
            ids.add(id);
            const posicion = [punto.latitud, punto.longitud];
            const existente = marcadoresInteligentes.get(id);
            if (existente) {
                const popup = existente.marcador.getPopup();
                const autoPan = popup.options.autoPan;
                // Leaflet ajusta la vista al actualizar el contenido o posición de un popup abierto.
                popup.options.autoPan = false;
                try {
                    if (existente.latitud !== punto.latitud || existente.longitud !== punto.longitud) {
                        existente.marcador.setLatLng(posicion);
                        existente.latitud = punto.latitud;
                        existente.longitud = punto.longitud;
                    }
                    popup.setContent(popupInteligente(punto));
                } finally {
                    popup.options.autoPan = autoPan;
                }
            } else {
                const marcador = L.marker(posicion, {title: punto.nombre, alt: punto.nombre, icon: iconoInteligente()})
                    .addTo(mapa).bindPopup(popupInteligente(punto), {maxWidth: 300});
                marcador.on("click", () => seleccionar("inteligente", id));
                marcadoresInteligentes.set(id, {marcador, latitud: punto.latitud, longitud: punto.longitud});
            }
        }
        for (const [id, existente] of marcadoresInteligentes) {
            if (!ids.has(id)) {
                mapa.removeLayer(existente.marcador);
                marcadoresInteligentes.delete(id);
            }
        }
    }

    function actualizarTarjetas(nuevosPuntos) {
        const colores = {"Disponible": "state-disponible", "Medio": "state-medio",
            "Casi lleno": "state-casi", "Lleno": "state-lleno"};
        const porId = new Map(nuevosPuntos.map(punto => [String(punto.punto_id), punto]));
        for (const tarjeta of document.querySelectorAll("article[data-punto-id]")) {
            const punto = porId.get(tarjeta.dataset.puntoId);
            if (!punto) continue;
            const porCodigo = new Map(punto.contenedores.map(c => [c.codigo, c]));
            for (const bloque of tarjeta.querySelectorAll("[data-contenedor-codigo]")) {
                const c = porCodigo.get(bloque.dataset.contenedorCodigo);
                bloque.hidden = !c;
                if (!c) continue;
                bloque.querySelector('[data-campo="estado"]').textContent = c.estado || "Sin estado";
                bloque.querySelector('[data-campo="estado"]').className = `badge status-badge ${colores[c.estado] || "state-neutral"}`;
                bloque.querySelector('[data-campo="porcentaje"]').textContent = Number.isFinite(c.porcentaje_llenado)
                    ? `${c.porcentaje_llenado.toFixed(1)}%` : "Sin datos";
                const progreso = bloque.querySelector('[data-campo="progreso"]');
                if (progreso) {
                    if (c.porcentaje_llenado !== null) {
                        progreso.setAttribute("aria-valuenow", String(c.porcentaje_llenado));
                        progreso.removeAttribute("aria-valuetext");
                    } else {
                        progreso.removeAttribute("aria-valuenow");
                        progreso.setAttribute("aria-valuetext", "Sin datos");
                    }
                    progreso.firstElementChild.style.width = `${c.porcentaje_llenado ?? 0}%`;
                    progreso.firstElementChild.className = `progress-bar ${colores[c.estado] || "state-neutral"}`;
                }
                bloque.querySelector('[data-campo="fecha"]').textContent = fechaChile(c.ultima_actualizacion) || "Sin actualización registrada";
                const hace = bloque.querySelector('[data-campo="hace"]');
                if (hace) hace.textContent = c.ultima_actualizacion ? haceTiempo(c.hace_minutos) : "Sin actualización registrada";
                const conectividad = bloque.querySelector('[data-campo="conectividad"]');
                if (conectividad) {
                    const enLinea = c.conectividad === "ONLINE";
                    conectividad.textContent = enLinea ? "Sensor en línea" : "Sensor sin conexión";
                    conectividad.className = `badge status-badge ${enLinea ? "state-disponible" : "state-neutral"}`;
                }
            }
        }
    }

    const CATEGORIAS = {
        vidrio: {color: "#2b9a79", icono: "V"},
        pilas: {color: "#7656a6", icono: "P"},
        aluminio: {color: "#3778a8", icono: "A"},
        pet: {color: "#d97832", icono: "1"},
        aceite: {color: "#9a7431", icono: "O"},
        neumaticos: {color: "#4d5350", icono: "N"}
    };

    function categoriaPunto(punto) {
        const texto = `${punto.categoria || ""} ${punto.descripcion || ""}`
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        const categorias = [];
        if (/aluminio|lata/.test(texto)) categorias.push("aluminio");
        if (/pet\s*[-]?\s*1\b/.test(texto) || (/plastico|plastic|pet/.test(texto) && /1/.test(texto))) categorias.push("pet");
        if (/pilas/.test(texto)) categorias.push("pilas");
        if (/vidrio|campanas/.test(texto)) categorias.push("vidrio");
        if (/aceite/.test(texto)) categorias.push("aceite");
        if (/neumatico/.test(texto)) categorias.push("neumaticos");
        return categorias;
    }

    function leerCoordenada(valor) {
        if (typeof valor === "number") return valor;
        return typeof valor === "string" && valor.trim() ? Number(valor) : NaN;
    }

    function prepararImportados(datosJson) {
        return datosJson.flatMap((registro, id) => {
            if (!registro) return [];
            const punto = {...registro, latitud: leerCoordenada(registro.latitud),
                longitud: leerCoordenada(registro.longitud)};
            if (!coordenadasValidas(punto)) return [];
            const categorias = categoriaPunto(punto);
            if (!categorias.length) return [];
            const detalle = detalleImportado(punto);
            return [{id, punto, detalle, categorias, posicion: [punto.latitud, punto.longitud],
                ubicacion: `${punto.latitud},${punto.longitud}`}];
        });
    }

    let registrosImportados = [];
    let filtroImportado = "";
    let puntosVisibles = [];
    let seleccion = null;
    const capasConvencionales = new Map();

    function modoResultados() {
        return Boolean(textoBusqueda()) || Boolean(materialSeleccionado());
    }

    function coincideRegistro(registro) {
        const detalle = registro.detalle || detalleImportado(registro.punto);
        return coincideBusqueda(registro.punto.nombre, detalle.ubicacion, detalle.categoria,
            detalle.materiales.join(" "));
    }

    function visibleInteligente(id) {
        if (modoResultados()) {
            const punto = puntosPorId.get(id);
            return Boolean(punto) && coincideBusqueda(punto.nombre, punto.direccion);
        }
        return Boolean(seleccion) && seleccion.tipo === "inteligente" && seleccion.id === id;
    }

    function visibleConvencional(registro) {
        if (modoResultados()) {
            const material = materialSeleccionado();
            if (material && !material.categorias.some(clave => registro.categorias.includes(clave))) return false;
            return coincideRegistro(registro);
        }
        return Boolean(seleccion) && seleccion.tipo === "convencional" && seleccion.id === registro.id;
    }

    function actualizarPanel() {
        let visibles = 0;
        for (const [id, articulo] of tarjetasInteligentes) {
            const visible = visibleInteligente(id);
            if (articulo.parentElement) articulo.parentElement.hidden = !visible;
            if (visible) visibles++;
        }
        for (const registro of registrosImportados) {
            if (!registro.tarjeta) continue;
            registro.tarjeta.hidden = !visibleConvencional(registro);
            if (!registro.tarjeta.hidden) visibles++;
        }
        if (contadorPanel) {
            contadorPanel.textContent = String(visibles);
            contadorPanel.setAttribute("aria-label", `${visibles} fichas visibles`);
        }
        if (panelVacio) panelVacio.hidden = visibles > 0;
        if (estadoPanel) {
            const busqueda = entradaBusqueda ? entradaBusqueda.value.trim() : "";
            const material = materialSeleccionado();
            if (modoResultados()) {
                const filtros = [];
                if (busqueda) filtros.push(`«${busqueda}»`);
                if (material) filtros.push(`el material «${material.nombre}»`);
                estadoPanel.hidden = false;
                estadoPanel.textContent = visibles
                    ? `${visibles === 1 ? "1 punto coincide" : `${visibles} puntos coinciden`} con ${filtros.join(" y ")}.`
                    : `Ningún punto coincide con ${filtros.join(" y ")}.`;
            } else {
                estadoPanel.hidden = true;
            }
        }
    }

    function elementoSeleccionado(tipo, id) {
        if (tipo === "inteligente") {
            const articulo = tarjetasInteligentes.get(id);
            return articulo ? articulo.parentElement : null;
        }
        const registro = registrosImportados.find(candidato => candidato.id === id);
        return registro ? registro.tarjeta : null;
    }

    function centrarYAbrir(tipo, id) {
        if (!mapa) return;
        if (tipo === "inteligente") {
            const existente = marcadoresInteligentes.get(id);
            if (!existente) return;
            mapa.setView([existente.latitud, existente.longitud], Math.max(mapa.getZoom(), 15));
            existente.marcador.openPopup();
            return;
        }
        const registro = registrosImportados.find(candidato => candidato.id === id);
        if (!registro) return;
        mapa.setView(registro.posicion, ZOOM_PUNTOS_INDIVIDUALES, {animate: false});
        const capa = [...capasConvencionales.values()].find(candidata => candidata.miembros.includes(registro));
        if (capa && capa.mostrarPunto) capa.mostrarPunto(registro.id);
        else if (capa) capa.marcador.openPopup();
    }

    function seleccionar(tipo, id, {centrar = false} = {}) {
        seleccion = {tipo, id};
        actualizarPanel();
        if (centrar) centrarYAbrir(tipo, id);
        const elemento = elementoSeleccionado(tipo, id);
        if (elemento && typeof window !== "undefined" && window.innerWidth < 1200
            && typeof elemento.scrollIntoView === "function") {
            elemento.scrollIntoView({block: "nearest"});
        }
    }

    function agruparConvencionales(visibles) {
        const zoom = mapa.getZoom();
        if (zoom >= ZOOM_PUNTOS_INDIVIDUALES) {
            const porUbicacion = new Map();
            for (const registro of visibles) {
                if (!porUbicacion.has(registro.ubicacion)) porUbicacion.set(registro.ubicacion, []);
                porUbicacion.get(registro.ubicacion).push(registro);
            }
            return porUbicacion.values();
        }

        // La distancia entre proyecciones a este zoom es independiente del centro del mapa.
        const umbral = window.matchMedia?.("(max-width: 576px)").matches ? 64 : 48;
        const grupos = [];
        for (const registro of visibles) {
            const pixel = mapa.project(registro.posicion, zoom);
            const cercano = grupos.find(grupo => Math.hypot(pixel.x - grupo.pixel.x, pixel.y - grupo.pixel.y) < umbral);
            if (cercano) cercano.miembros.push(registro);
            else grupos.push({pixel, miembros: [registro]});
        }
        return grupos.map(grupo => grupo.miembros);
    }

    function marcadorConvencional(registro) {
        const {punto, posicion, categorias} = registro;
        const {color, icono} = CATEGORIAS[categorias[0]];
        const nombre = String(punto.nombre || "Punto de reciclaje");
        return L.marker(posicion, {
            title: nombre, alt: nombre,
            icon: L.divIcon({
                className: "punto-importado-icono",
                html: `<span style="background:${color}" aria-hidden="true">${icono}</span>`,
                iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30]
            })
        }).bindPopup(popupImportado(punto, registro.detalle), {maxWidth: 300})
            .on("click", () => seleccionar("convencional", registro.id));
    }

    function vincularPuntosCoincidentes(marcador, miembros) {
        const contenido = document.createElement("div");
        contenido.className = "mapa-popup mapa-puntos-coincidentes";
        const titulo = document.createElement("h3");
        titulo.textContent = "Puntos en esta ubicación";
        contenido.append(titulo);
        const detalles = new Map();
        for (const registro of miembros) {
            const {id, punto} = registro;
            const detalle = document.createElement("details");
            const resumen = document.createElement("summary");
            resumen.textContent = String(punto.nombre || "Punto de reciclaje");
            resumen.addEventListener("click", () => seleccionar("convencional", id));
            detalle.append(resumen, popupImportado(punto, registro.detalle));
            contenido.append(detalle);
            detalles.set(id, detalle);
            detalle.addEventListener("toggle", () => {
                if (marcador.isPopupOpen()) marcador.getPopup().update();
            });
        }
        marcador.bindPopup(contenido, {maxWidth: 300, maxHeight: 210});
        return id => {
            for (const [idDetalle, detalle] of detalles) detalle.open = id === idDetalle;
            marcador.openPopup();
        };
    }

    function crearCapaConvencional(miembros) {
        if (miembros.length === 1) return {miembros, marcador: marcadorConvencional(miembros[0])};

        const coincidentes = miembros.every(registro => registro.ubicacion === miembros[0].ubicacion);
        const posicion = coincidentes ? miembros[0].posicion : [
            miembros.reduce((suma, registro) => suma + registro.punto.latitud, 0) / miembros.length,
            miembros.reduce((suma, registro) => suma + registro.punto.longitud, 0) / miembros.length
        ];
        const titulo = `${miembros.length} puntos convencionales`;
        const marcador = L.marker(posicion, {
            title: titulo,
            icon: L.divIcon({
                className: "punto-cluster-icono",
                html: `<span aria-label="${titulo}">${miembros.length}</span>`,
                iconSize: [42, 42], iconAnchor: [21, 42], popupAnchor: [0, -38]
            })
        });
        if (coincidentes) {
            const mostrarPunto = vincularPuntosCoincidentes(marcador, miembros);
            return {miembros, marcador, mostrarPunto};
        }

        const contenido = document.createElement("div");
        contenido.className = "mapa-popup";
        const nombre = document.createElement("strong");
        nombre.textContent = titulo;
        contenido.append(nombre, parrafo("Haz zoom para verlos por separado."));
        marcador.bindPopup(contenido, {autoPan: false});
        marcador.on("click", () => {
            mapa.setView(posicion, Math.min(mapa.getZoom() + 2, ZOOM_PUNTOS_INDIVIDUALES));
        });
        return {miembros, marcador};
    }

    function actualizarCapasConvencionales() {
        const grupos = new Map();
        for (const miembros of agruparConvencionales(puntosVisibles)) {
            grupos.set(miembros.map(registro => registro.id).join(","), miembros);
        }
        for (const [clave, capa] of capasConvencionales) {
            if (!grupos.has(clave)) {
                mapa.removeLayer(capa.marcador);
                capasConvencionales.delete(clave);
            }
        }
        for (const [clave, miembros] of grupos) {
            if (capasConvencionales.has(clave)) continue;
            const capa = crearCapaConvencional(miembros);
            capasConvencionales.set(clave, capa);
            capa.marcador.addTo(mapa);
        }
    }

    const ICONO_UBICACION = '<svg class="eco-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        + 'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
        + '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/></svg>';

    function tarjetaConvencional(registro) {
        const detalle = registro.detalle || detalleImportado(registro.punto);
        const envoltorio = document.createElement("div");
        const tarjeta = document.createElement("article");
        tarjeta.className = "card h-100";
        tarjeta.setAttribute("data-punto-convencional-id", String(registro.id));
        const cuerpo = document.createElement("div");
        cuerpo.className = "card-body";

        const titulo = document.createElement("h2");
        titulo.className = "h4 card-title";
        titulo.textContent = String(registro.punto.nombre || "Punto de reciclaje");
        const direccion = document.createElement("p");
        direccion.className = "small text-secondary point-address";
        const icono = document.createElement("span");
        icono.innerHTML = ICONO_UBICACION;
        const textoDireccion = document.createElement("span");
        textoDireccion.textContent = detalle.ubicacion;
        direccion.append(icono, textoDireccion);

        const tituloMateriales = document.createElement("h3");
        tituloMateriales.className = "visually-hidden";
        tituloMateriales.textContent = "Materiales aceptados";
        const materiales = document.createElement("div");
        materiales.className = "d-flex flex-wrap gap-1 mb-2";
        for (const material of detalle.materiales) {
            const insignia = document.createElement("span");
            insignia.className = "badge material-badge";
            insignia.textContent = material;
            materiales.append(insignia);
        }
        if (!detalle.materiales.length) {
            const sinMateriales = document.createElement("span");
            sinMateriales.className = "small text-secondary";
            sinMateriales.textContent = "Sin materiales registrados.";
            materiales.append(sinMateriales);
        }
        const categoria = document.createElement("p");
        categoria.className = "small text-secondary mb-0";
        categoria.textContent = `Categoría: ${detalle.categoria}`;

        cuerpo.append(titulo, direccion, tituloMateriales, materiales, categoria);
        tarjeta.append(cuerpo);
        envoltorio.append(tarjeta);
        envoltorio.hidden = true;
        tarjeta.addEventListener("click", evento => {
            if (esControl(evento.target)) return;
            seleccionar("convencional", registro.id, {centrar: true});
        });
        return envoltorio;
    }

    function crearTarjetasConvencionales() {
        if (!listaPuntos) return;
        for (const registro of registrosImportados) {
            const tarjeta = tarjetaConvencional(registro);
            registro.tarjeta = tarjeta;
            listaPuntos.append(tarjeta);
        }
    }

    function aplicarFiltroImportado() {
        const material = materialSeleccionado();
        puntosVisibles = registrosImportados.filter(registro => {
            if (filtroImportado && !registro.categorias.includes(filtroImportado)) return false;
            if (material && !material.categorias.some(clave => registro.categorias.includes(clave))) return false;
            return coincideRegistro(registro);
        });
        actualizarCapasConvencionales();
        actualizarPanel();
        if (estadoFiltros) {
            const cantidad = puntosVisibles.length;
            const puntos = cantidad === 1 ? "1 punto convencional" : `${cantidad} puntos convencionales`;
            const conFiltros = filtroImportado || material ? " con los filtros seleccionados" : "";
            estadoFiltros.textContent = `${puntos}${conFiltros} en el mapa.`;
        }
    }

    const filtros = document.querySelectorAll("[data-filtro-mapa]");
    const botonUbicar = document.getElementById("ubicar-mas-cercano");
    const botonReintentar = document.getElementById("reintentar-puntos-mapa");
    let timerDatos;
    let timerImportados;
    let detenido = false;

    function habilitarControles(habilitados) {
        for (const boton of filtros) boton.disabled = !habilitados;
        if (botonUbicar) botonUbicar.disabled = !habilitados;
    }

    async function consultarJson(url) {
        const controlador = new AbortController();
        const timeout = setTimeout(() => controlador.abort(), INTERVALO_ACTUALIZACION_MS);
        try {
            const respuesta = await fetch(url, {
                cache: "no-store", signal: controlador.signal, headers: {Accept: "application/json"}
            });
            if (!respuesta.ok) throw new Error("Respuesta pública no disponible.");
            return await respuesta.json();
        } finally {
            clearTimeout(timeout);
        }
    }

    async function cargarImportados(intento = 1) {
        if (detenido) return;
        if (botonReintentar) botonReintentar.hidden = true;
        if (intento === 1 && estadoFiltros) estadoFiltros.textContent = "Cargando puntos convencionales…";
        try {
            const datosJson = await consultarJson(contenedor.dataset.importedUrl);
            if (!Array.isArray(datosJson)) throw new Error("Formato de puntos inválido.");
            if (detenido) return;
            registrosImportados = prepararImportados(datosJson);
            crearTarjetasConvencionales();
            aplicarFiltroImportado();
            habilitarControles(true);
        } catch {
            if (detenido) return;
            const reintento = intento < MAX_INTENTOS_IMPORTADOS;
            if (estadoFiltros) {
                estadoFiltros.textContent = reintento
                    ? "No se pudieron cargar los puntos convencionales. Reintentando…"
                    : "No se pudieron cargar los puntos convencionales. Los contenedores inteligentes siguen disponibles.";
            }
            if (reintento) {
                timerImportados = setTimeout(() => cargarImportados(intento + 1), ESPERA_REINTENTO_IMPORTADOS_MS);
            } else if (botonReintentar) {
                botonReintentar.hidden = false;
            }
        }
    }

    for (const boton of filtros) {
        boton.addEventListener("click", () => {
            const clave = boton.dataset.filtroMapa;
            filtroImportado = filtroImportado === clave ? "" : clave;
            for (const otro of filtros) otro.setAttribute("aria-pressed", String(otro.dataset.filtroMapa === filtroImportado));
            aplicarFiltroImportado();
        });
    }
    botonReintentar?.addEventListener("click", () => cargarImportados());

    function haversine(lat1, lon1, lat2, lon2) {
        const rad = Math.PI / 180;
        const dLat = (lat2 - lat1) * rad;
        const dLon = (lon2 - lon1) * rad;
        const a = Math.sin(dLat / 2) ** 2
            + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    botonUbicar?.addEventListener("click", () => {
        if (!navigator.geolocation) {
            if (aviso) aviso.textContent = "Tu navegador no permite geolocalización.";
            return;
        }
        botonUbicar.disabled = true;
        navigator.geolocation.getCurrentPosition(posicion => {
            const origen = posicion.coords;
            let cercano = null;
            let distanciaCercana = Infinity;
            for (const registro of puntosVisibles) {
                const distancia = haversine(origen.latitude, origen.longitude, ...registro.posicion);
                if (distancia < distanciaCercana) {
                    distanciaCercana = distancia;
                    cercano = registro;
                }
            }
            botonUbicar.disabled = false;
            if (!cercano) {
                if (aviso) aviso.textContent = "No hay puntos convencionales visibles para localizar.";
                return;
            }
            if (aviso) aviso.textContent = "";
            mapa.setView(cercano.posicion, ZOOM_PUNTOS_INDIVIDUALES, {animate: false});
            const capa = [...capasConvencionales.values()].find(capa => capa.miembros.includes(cercano));
            if (capa.mostrarPunto) capa.mostrarPunto(cercano.id);
            else capa.marcador.openPopup();
            seleccionar("convencional", cercano.id);
            if (estadoFiltros) estadoFiltros.textContent = `Punto convencional más cercano: ${cercano.punto.nombre}.`;
        }, error => {
            botonUbicar.disabled = false;
            if (aviso) {
                aviso.textContent = error?.code === 1
                    ? "No autorizaste la geolocalización. Puedes usar los filtros o seleccionar un punto del mapa."
                    : "No fue posible obtener tu ubicación. Inténtalo nuevamente.";
            }
        }, {enableHighAccuracy: true, timeout: 10000, maximumAge: 300000});
    });

    habilitarControles(false);
    if (mapa) {
        mapa.on("zoomend resize", actualizarCapasConvencionales);
        actualizarMapaInteligente(puntosInteligentes);
        if (contenedor.dataset.importedUrl) cargarImportados();
    } else if (estadoFiltros) {
        estadoFiltros.textContent = "Los puntos convencionales requieren el mapa interactivo.";
    }
    actualizarPanel();

    function urlDatos() {
        const url = new URL(contenedor.dataset.endpoint, window.location.href);
        const parametros = new URLSearchParams(window.location.search);
        const material = parametros.get("material") || document.getElementById("material")?.value;
        if (material) url.searchParams.set("material", material);
        const busqueda = entradaBusqueda ? entradaBusqueda.value.trim() : "";
        if (busqueda) url.searchParams.set("q", busqueda);
        return url;
    }

    let ultimosPuntosInteligentes = puntosInteligentes;

    async function actualizar() {
        try {
            const nuevos = await consultarJson(urlDatos());
            if (!Array.isArray(nuevos.puntos)) throw new Error("Respuesta pública inválida.");
            if (detenido) return;
            ultimosPuntosInteligentes = nuevos.puntos;
            puntosPorId.clear();
            for (const punto of nuevos.puntos) puntosPorId.set(String(punto.punto_id), punto);
            aplicarPuntosInteligentes();
        } catch {
            console.debug("EcoValdivia: actualización pública no disponible; se reintentará.");
        } finally {
            if (!detenido) timerDatos = setTimeout(actualizar, INTERVALO_ACTUALIZACION_MS);
        }
    }

    function aplicarPuntosInteligentes() {
        actualizarTarjetas(ultimosPuntosInteligentes);
        actualizarMapaInteligente(ultimosPuntosInteligentes);
        actualizarPanel();
    }

    // La búsqueda se aplica al instante sobre lo ya cargado y luego se sincroniza con el servidor.
    let timerBusqueda;
    function alEscribirBusqueda() {
        aplicarFiltroImportado();
        aplicarPuntosInteligentes();
        const url = new URL(window.location.href);
        const valor = entradaBusqueda ? entradaBusqueda.value.trim() : "";
        if (valor) url.searchParams.set("q", valor);
        else url.searchParams.delete("q");
        window.history.replaceState(null, "", url);
        clearTimeout(timerDatos);
        actualizar();
    }

    if (entradaBusqueda) {
        entradaBusqueda.addEventListener("input", () => {
            clearTimeout(timerBusqueda);
            timerBusqueda = setTimeout(alEscribirBusqueda, 250);
        });
    }

    timerDatos = setTimeout(actualizar, INTERVALO_ACTUALIZACION_MS);
    window.addEventListener("pagehide", () => {
        detenido = true;
        clearTimeout(timerDatos);
        clearTimeout(timerImportados);
        clearTimeout(timerBusqueda);
    });
})();
