"use strict";
(() => {
 const byId = id => document.getElementById(id);
 const asset = document.querySelector('script[data-eco-assets]')?.dataset.ecoAssets;
 const art = name => asset + (['pudu','humedal','bosque'].includes(name) ? 'fotos/' + name + '.jpg' : name + '.svg');
 if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
   const observer = new IntersectionObserver(entries => entries.forEach(e => {if(e.isIntersecting){e.target.classList.remove('eco-wait');observer.unobserve(e.target);}}),{threshold:0});
   document.querySelectorAll('.eco-section').forEach(el=>{if(el.getBoundingClientRect().top>innerHeight){el.classList.add('eco-reveal','eco-wait');observer.observe(el);}});
 }
 // Arcade local: la partida vive en memoria y no se envía al servidor.
 const arcade = byId('eco-arcade');
 if (arcade) {
   const objects = [
     {name: 'Botella de vidrio', emoji: '🍾', bin: 'vidrio'},
     {name: 'Caja de cartón', emoji: '📦', bin: 'carton'},
     {name: 'Botella PET 1', emoji: '🧴', bin: 'pet'},
     {name: 'Lata de bebida', emoji: '🥫', bin: 'aluminio'},
     {name: 'Frasco de vidrio', emoji: '🫙', bin: 'vidrio'},
     {name: 'Periódico', emoji: '📰', bin: 'carton'}
   ];
   const names = {vidrio: 'vidrio', carton: 'papel y cartón', pet: 'PET 1', aluminio: 'aluminio'};
   const bins = [...arcade.querySelectorAll('[data-arcade-bin]')];
   const restart = byId('eco-arcade-restart');
   const status = byId('eco-arcade-feedback');
   let index = 0, points = 0, lives = 3;
   function render() {
     const finished = lives === 0 || index === objects.length;
     byId('eco-arcade-score').textContent = `${points} puntos`;
     byId('eco-arcade-lives').textContent = '♥ '.repeat(lives) + '♡ '.repeat(3 - lives);
     byId('eco-arcade-lives').setAttribute('aria-label', `${lives} de 3 vidas`);
     byId('eco-arcade-count').textContent = `${index} de ${objects.length} clasificados`;
     byId('eco-arcade-progress').style.width = `${index / objects.length * 100}%`;
     byId('eco-arcade-stage').hidden = finished;
     byId('eco-arcade-bins').hidden = finished;
     byId('eco-arcade-result').hidden = !finished;
     bins.forEach(button => { button.disabled = finished; });
     restart.textContent = finished ? 'Volver a jugar' : 'Reiniciar partida';
     if (finished) {
       byId('eco-arcade-result').textContent = lives > 0 ? '¡Misión completada!' : 'Fin de la partida';
       return;
     }
     const object = objects[index];
     byId('eco-arcade-emoji').textContent = object.emoji;
     byId('eco-arcade-object').textContent = object.name;
   }
   bins.forEach(button => button.addEventListener('click', () => {
     if (lives === 0 || index >= objects.length) return;
     const object = objects[index];
     if (button.dataset.arcadeBin === object.bin) {
       points += 100;
       index++;
       status.textContent = `¡Excelente! ${object.name}: +100 puntos.`;
       if (index < objects.length) status.textContent += ` Ahora: ${objects[index].name}.`;
     } else {
       lives--;
       status.textContent = lives ? `¡Cuidado! Este residuo va en ${names[object.bin]}. Intenta otra vez.`
         : `Sin vidas. ${object.name} va en ${names[object.bin]}.`;
     }
     render();
     if (lives === 0 || index === objects.length) restart.focus();
   }));
   restart.addEventListener('click', () => {
     index = 0; points = 0; lives = 3;
     status.textContent = 'Selecciona el contenedor correcto.';
     render();
     bins[0]?.focus();
   });
   render();
 }
 // Flujo educativo: no realiza solicitudes ni modifica las mediciones reales.
 const flow = byId('eco-tech-flow');
 if (flow) {
   const steps = [...flow.querySelectorAll('[data-tech-step]')];
   const stages = [
     ['Sensores', 'Los sensores miden distancias para estimar el espacio libre en el contenedor.'],
     ['Arduino', 'El microcontrolador recibe las mediciones y la integración permite transmitirlas al sistema.'],
     ['Servidor', 'El backend recibe y valida las lecturas antes de calcular el estado del contenedor.'],
     ['Base de datos', 'Las mediciones permiten mantener un registro del estado de los contenedores.'],
     ['EcoValdivia', 'El mapa informa a la ciudadanía y el panel permite gestionar alertas y reportes.']
   ];
   let current = 0;
   const prev = byId('eco-tech-prev'), next = byId('eco-tech-next');
   function renderStage() {
     steps.forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
     byId('eco-tech-stage-title').textContent = stages[current][0];
     byId('eco-tech-stage-text').textContent = stages[current][1];
     byId('eco-tech-count').textContent = `${current + 1} de ${stages.length}`;
     prev.disabled = current === 0;
     next.textContent = current === stages.length - 1 ? 'Reiniciar' : 'Siguiente';
   }
   steps.forEach((button, i) => button.addEventListener('click', () => { current = i; renderStage(); }));
   prev.addEventListener('click', () => { if (current > 0) current--; renderStage(); });
   next.addEventListener('click', () => { current = (current + 1) % stages.length; renderStage(); });
   renderStage();
 }
 const example = byId('eco-tech-example');
 if (example) {
   const range = byId('eco-tech-range'), connected = byId('eco-tech-connected');
   const bar = byId('eco-tech-fill-bar'), status = byId('eco-tech-status');
   function renderExample() {
     const value = Number(range.value);
     if (!Number.isFinite(value) || value < 0 || value > 100) return;
     const online = connected.checked;
     const state = !online ? 'offline' : value >= 85 ? 'full' : value >= 60 ? 'limited' : 'available';
     const messages = {offline: ['Sin conexión', 'No podemos confirmar la capacidad actual.'], full: ['Busca otro punto', 'Consulta otro contenedor antes de salir.'], limited: ['Espacio limitado', 'Consulta el estado antes de visitar el punto.'], available: ['Espacio disponible', 'Consulta el mapa para planificar tu visita.']};
     bar.style.height = `${value}%`;
     bar.dataset.state = state;
     status.dataset.state = state;
     byId('eco-tech-value').textContent = `${value}%`;
     byId('eco-tech-bin-value').textContent = online ? `${value}%` : '—';
     status.textContent = messages[state][0];
     byId('eco-tech-advice').textContent = messages[state][1];
   }
   range.addEventListener('input', renderExample);
   connected.addEventListener('change', renderExample);
   byId('eco-tech-reset').addEventListener('click', () => { range.value = '35'; connected.checked = true; renderExample(); });
   renderExample();
 }
 const thanks=byId('eco-thanks-modal'),report=byId('modal-aviso');
 const causes=[['Proyecto Pudú','Un pequeño gesto puede contribuir a una ciudad más amigable con la fauna nativa.','pudu','https://reciclajepudu.cl/'],['Humedales de Angachilla','Cuidar nuestros espacios ayuda a prevenir que los residuos lleguen a los humedales.','humedal','https://angachillasantuario.cl/'],['Reserva Costera Valdiviana','El consumo responsable ayuda a cuidar los recursos de nuestros bosques.','bosque','https://www.nature.org/es-us/sobre-tnc/donde-trabajamos/tnc-en-latinoamerica/chile/reserva-costera-valdiviana/']];
 if(thanks&&report&&window.bootstrap){let cursor=Math.floor(Math.random()*causes.length),pending=false;report.addEventListener('eco:reporte-confirmado',()=>{pending=true;});report.addEventListener('hidden.bs.modal',()=>{if(!pending)return;pending=false;const c=causes[cursor];cursor=(cursor+1)%causes.length;byId('eco-thanks-img').src=art(c[2]);byId('eco-thanks-cause').textContent=c[0];byId('eco-thanks-message').textContent=c[1];byId('eco-thanks-link').href=c[3];bootstrap.Modal.getOrCreateInstance(thanks).show();});}
 byId('eco-go-map')?.addEventListener('click',()=>byId('mapa-titulo').scrollIntoView({block:'start'}));byId('eco-go-list')?.addEventListener('click',()=>byId('lista-puntos').scrollIntoView({block:'start'}));
})();

/* Navigation: progressive enhancement; without JS all content remains accessible. */
(() => {
 const views = [...document.querySelectorAll('[data-eco-view]')];
 if (!views.length) return;
 const links = [...document.querySelectorAll('[data-eco-nav]')];
 const byId = id => document.getElementById(id);
 function show(initial=false){
   let id=location.hash.slice(1); try{id=decodeURIComponent(id);}catch{}
   const anchor=byId(id);
   const selected=anchor?.closest('[data-eco-view]')?.dataset.ecoView || (!id && ['material','q'].some(key=>new URLSearchParams(location.search).has(key)) ? 'mapa' : 'inicio');
   for(const view of views) view.hidden=view.dataset.ecoView!==selected;
   for(const link of links){if(link.dataset.ecoNav===selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
   const active=views.find(v=>v.dataset.ecoView===selected);
   if(selected==='mapa')requestAnimationFrame(()=>window.dispatchEvent(new Event('eco:map-visible')));
   requestAnimationFrame(()=>{
     if(anchor && active.contains(anchor) && ['desafio','reutilizar','materiales-aceptados','lista-puntos'].includes(id)) anchor.scrollIntoView({block:'start'});
     else if(!initial || id) window.scrollTo({top:0,behavior:'instant'});
     if(!initial) active.focus({preventScroll:true});
   });
   const menu=byId('navegacion-principal');
   if(menu?.classList.contains('show') && window.bootstrap) bootstrap.Collapse.getOrCreateInstance(menu,{toggle:false}).hide();
 }
 window.addEventListener('hashchange',()=>show());show(true);
})();
