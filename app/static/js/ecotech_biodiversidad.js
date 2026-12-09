"use strict";
(()=>{
 // Si una foto externa falla, mantenemos la ficha y su fuente accesibles.
 for (const img of document.querySelectorAll('.eco-bio-external')) {
   const unavailable = () => {
     img.hidden = true;
     const fallback = img.parentElement?.querySelector('.eco-photo-fallback');
     if (fallback) fallback.hidden = false;
   };
   img.addEventListener('error', unavailable, {once: true});
   if (img.complete && img.naturalWidth === 0) unavailable();
 }
 const root = document.querySelector('.eco-fauna-feature');
 if (root) {
   const slides = [...root.querySelectorAll('.eco-fauna-slide')];
   const pause = document.getElementById('eco-fauna-pause');
   const prev = document.getElementById('eco-fauna-prev');
   const next = document.getElementById('eco-fauna-next');
   const pref = matchMedia('(prefers-reduced-motion: reduce)');
   const status = document.getElementById('eco-fauna-position');
   const visual = root.querySelector('.eco-fauna-slides');
   let current = 0, visible = false, hover = false, paused = pref.matches, timer = null;
   function render() {
     slides.forEach((slide, i) => {
       slide.hidden = i !== current;
       slide.classList.toggle('is-current', i === current);
     });
     if (status) status.textContent = `${current + 1} / ${slides.length}`;
   }
   function updateButton() {
     pause.textContent = paused ? 'Reproducir' : 'Pausar';
     pause.setAttribute('aria-pressed', String(paused));
   }
   function stop() { clearTimeout(timer); timer = null; }
   function schedule() {
     stop();
     if (slides.length > 1 && visible && !hover && !paused && !document.hidden) {
       timer = setTimeout(() => { current = (current + 1) % slides.length; render(); schedule(); }, 5000);
     }
   }
   function setPaused(value) { paused = value; updateButton(); schedule(); }
   function move(n) { current = (current + n + slides.length) % slides.length; render(); schedule(); }
   if (slides.length && pause && prev && next) {
     prev.addEventListener('click', () => { setPaused(true); move(-1); });
     next.addEventListener('click', () => { setPaused(true); move(1); });
     pause.addEventListener('click', () => setPaused(!paused));
     // Pausa al inspeccionar la imagen, no al pasar sobre los textos externos.
     visual?.addEventListener('mouseenter', () => { hover = true; schedule(); });
     visual?.addEventListener('mouseleave', () => { hover = false; schedule(); });
     // La navegación por teclado detiene el movimiento; Reproducir permite retomarlo.
     root.addEventListener('focusin', e => {
       if (e.target.matches?.(':focus-visible') && !root.contains(e.relatedTarget)) setPaused(true);
     });
     document.addEventListener('visibilitychange', schedule);
     pref.addEventListener?.('change', e => { if (e.matches) setPaused(true); });
     function check() {
       const bounds = root.getBoundingClientRect();
       visible = bounds.height > 0 && bounds.bottom > 0 && bounds.top < innerHeight;
       schedule();
     }
     if ('IntersectionObserver' in window) {
       new IntersectionObserver(entries => {
         visible = entries[0].isIntersecting;
         schedule();
       }, {threshold: 0}).observe(root);
     } else {
       window.addEventListener('scroll', check, {passive: true});
       window.addEventListener('resize', check);
       window.addEventListener('hashchange', () => requestAnimationFrame(check));
       check();
     }
     updateButton(); render(); schedule();
   }
 }
 const kind=document.getElementById('eco-bio-kind'),risk=document.getElementById('eco-bio-risk');if(kind&&risk){const cards=[...document.querySelectorAll('[data-bio-kind]')],count=document.getElementById('eco-bio-count'),empty=document.getElementById('eco-bio-empty');const filter=()=>{let n=0;for(const card of cards){const k=kind.value==='all'||kind.value===card.dataset.bioKind;const r=risk.value==='all'||risk.value===card.dataset.bioRisk||(risk.value==='threat'&&['EN','VU'].includes(card.dataset.bioRisk));card.hidden=!(k&&r);if(!card.hidden)n++;}count.textContent=n===1?'1 especie':`${n} especies`;empty.hidden=n!==0;};kind.addEventListener('change',filter);risk.addEventListener('change',filter);filter();}
})();
