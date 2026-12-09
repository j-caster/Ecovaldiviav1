"use strict";
(() => {
    const root = document.querySelector("[data-avisos-live]");
    if (!root) return;
    const content = root.querySelector("[data-live-content]");
    const status = root.querySelector("[data-live-status]");
    const notice = root.querySelector("[data-live-notice]");
    const sound = root.querySelector("[data-live-sound]");
    const relogin = root.querySelector("[data-live-relogin]");
    function showStatus(state, message) {
        status.dataset.liveState = state;
        status.textContent = message;
    }
    const url = new URL(root.dataset.endpoint, location.href);
    url.searchParams.set("vista", root.dataset.vista);
    if (root.dataset.vista === "bandeja") {
        url.searchParams.set("page", new URLSearchParams(location.search).get("page") || "1");
    }
    let timer, running = false, posting = false, stopped = false, previous = null;
    let audio = null, enabled = false, activeRequest = null;
    let lastHTML = null;
    function beep() {
        if (!enabled || !audio || audio.state !== "running") return;
        try {
            const tone = audio.createOscillator(), volume = audio.createGain();
            tone.frequency.value = 660;
            volume.gain.setValueAtTime(0.04, audio.currentTime);
            volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.22);
            tone.connect(volume); volume.connect(audio.destination);
            tone.start(); tone.stop(audio.currentTime + 0.23);
        } catch { /* sonido opcional: nunca impedir la actualización */ }
    }
    sound.addEventListener("click", async () => {
        if (enabled) { enabled = false; }
        else {
            try {
                const Audio = window.AudioContext || window.webkitAudioContext;
                if (!Audio) throw new Error("Audio no disponible");
                audio ||= new Audio(); await audio.resume(); enabled = audio.state === "running";
            } catch { notice.textContent = "El sonido no está disponible en este navegador."; }
        }
        sound.setAttribute("aria-pressed", String(enabled));
        sound.textContent = enabled ? "Silenciar avisos" : "Activar sonido";
    });
    function schedule(ms = 5000) {
        clearTimeout(timer);
        if (!stopped && !document.hidden) timer = setTimeout(refresh, ms);
    }
    function expired(response) {
        return response.redirected || [401, 403].includes(response.status);
    }
    function sessionEnded() {
        stopped = true; clearTimeout(timer);
        content.replaceChildren();
        notice.textContent = "";
        enabled = false; sound.hidden = true; relogin.hidden = false;
        const photoModal = document.getElementById("modal-foto-aviso");
        const photo = document.getElementById("foto-aviso-grande");
        if (photoModal) window.bootstrap?.Modal?.getInstance(photoModal)?.hide();
        if (photo) photo.removeAttribute("src");
        showStatus("session", "Sesión vencida o sin permiso. Vuelve a iniciar sesión.");
    }
    async function refresh(force = false) {
        if (running || posting || stopped || document.hidden) return;
        running = true;
        const controller = new AbortController(); activeRequest = controller;
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await fetch(url, {credentials: "same-origin", cache: "no-store",
                headers: {Accept: "application/json"}, signal: controller.signal});
            if (expired(response)) { sessionEnded(); return; }
            if (!response.ok) throw new Error("HTTP " + response.status);
            const data = await response.json();
            if (typeof data.html !== "string" || !Number.isInteger(data.total) ||
                !data.ultimos || !["inteligente", "convencional"].every(k => Number.isInteger(data.ultimos[k]))) throw new Error("Respuesta inválida");
            if (previous && Object.keys(data.ultimos).some(k => data.ultimos[k] > (previous[k] || 0))) {
                notice.textContent = "Se recibieron nuevos avisos. Pendientes: " + data.total + ".";
                beep();
            }
            previous = data.ultimos;
            // No reemplazar una foto abierta; restaurar el foco si cambia el listado.
            const busy = document.querySelector("#modal-foto-aviso.show");
            if (!posting && (force || !busy) && data.html !== lastHTML) {
                const focused = content.contains(document.activeElement) ? document.activeElement : null;
                const focusKey = focused && (focused.closest("form")?.action || focused.dataset.fotoUrl || focused.href);
                const table = content.querySelector(".table-responsive");
                const scroll = table ? table.scrollLeft : 0;
                const template = document.createElement("template");
                template.innerHTML = data.html; // HTML propio, renderizado y escapado por Jinja.
                content.replaceChildren(template.content);
                const updatedTable = content.querySelector(".table-responsive");
                if (updatedTable) updatedTable.scrollLeft = scroll;
                if (focusKey) {
                    const match = [...content.querySelectorAll("button, a")].find(el =>
                        (el.closest("form")?.action || el.dataset.fotoUrl || el.href) === focusKey);
                    if (match) match.focus({preventScroll: true});
                    else sound.focus({preventScroll: true});
                }
                lastHTML = data.html;
            }
            showStatus("online", "Última actualización: " + new Date().toLocaleTimeString("es-CL") + " · cada 5 s");
        } catch (error) {
            if (!posting && !stopped) showStatus("offline", "Sin conexión con el servidor. Los avisos visibles pueden estar desactualizados. Reintentando…");
        } finally {
            clearTimeout(timeout); activeRequest = null; running = false; schedule();
        }
    }
    // El formulario normal conserva su POST y CSRF si JavaScript no funciona.
    content.addEventListener("submit", async event => {
        const form = event.target;
        if (!form.matches("form[data-aviso-atender]")) return;
        event.preventDefault();
        if (posting || stopped) return;
        posting = true; clearTimeout(timer);
        const button = form.querySelector("button[type=submit], button");
        const body = new FormData(form);
        if (button) button.disabled = true;
        if (activeRequest) activeRequest.abort();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(form.action, {method: "POST", body, credentials: "same-origin",
                headers: {Accept: "application/json"}, signal: controller.signal});
            if (expired(response)) { sessionEnded(); return; }
            const result = await response.json().catch(() => null);
            if (response.status === 400 && result?.code === "csrf_invalid") {
                notice.textContent = "Formulario vencido. Actualizando los datos; vuelve a intentar manualmente si corresponde.";
                lastHTML = null;
                return;
            }
            if (!response.ok || !result?.ok) throw new Error("No confirmado");
            notice.textContent = "Aviso marcado como atendido.";
            lastHTML = null;
            if (button) button.blur();
        } catch {
            notice.textContent = "No se pudo confirmar el cambio. Revisa el estado antes de repetirlo.";
        } finally {
            clearTimeout(timeout); posting = false;
            if (button) button.disabled = false;
            if (!running) refresh(true); else schedule(250);
        }
    });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) clearTimeout(timer); else refresh();
    });
    window.addEventListener("pagehide", () => { stopped = true; clearTimeout(timer); activeRequest?.abort(); });
    window.addEventListener("pageshow", e => { if (e.persisted && !relogin.hidden) { location.reload(); } else if (e.persisted) { stopped = false; refresh(); } });
    refresh();
})();
