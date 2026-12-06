/* Śnieg na stronie głównej w stylu zimowym (panel: Ustawienia → Wygląd strony → Styl strony głównej: Zimowy).
   Płótno na cały ekran nad treścią, które nie łapie kliknięć: drobne płatki spadają powoli, lekko falują
   i znoszą je słaby wiatr. Działa tylko przy html[data-style="winter"] (ustawia to motion.js z ustawień panelu,
   a przy kolejnych wizytach skrypt w <head> strony). Przy ograniczonym ruchu (prefers-reduced-motion) śniegu nie ma. */
(() => {
  'use strict';
  const root = document.documentElement;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const WIND = 7; // px/s w prawo
  let canvas = null;
  let ctx = null;
  let flakes = [];
  let raf = 0;
  let last = 0;
  let w = 0;
  let h = 0;

  // Przeważnie drobne płatki, kilka większych; większe spadają szybciej. fresh - gdziekolwiek na ekranie (start),
  // inaczej tuż nad górną krawędzią (płatek, który spadł, wraca na górę).
  function flake(fresh) {
    const r = 0.7 + Math.random() ** 2 * 2.1;
    return {
      x: Math.random() * (w + 40) - 20,
      y: fresh ? Math.random() * h : -r * 4,
      r,
      vy: 16 + r * 15 + Math.random() * 10,
      sway: 6 + Math.random() * 16,
      phase: Math.random() * Math.PI * 2,
      freq: 0.4 + Math.random() * 0.8,
      a: 0.35 + Math.random() * 0.5,
    };
  }

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Gęstość zależna od powierzchni ekranu: od 40 płatków na telefonie do 140 na dużym monitorze.
    const want = Math.round(Math.min(140, Math.max(40, (w * h) / 14000)));
    while (flakes.length < want) flakes.push(flake(true));
    flakes.length = want;
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    for (const f of flakes) {
      f.phase += f.freq * dt;
      f.y += f.vy * dt;
      f.x += WIND * dt;
      if (f.y - f.r > h || f.x > w + 30) Object.assign(f, flake(false));
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x + Math.sin(f.phase) * f.sway, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function start() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.className = 'snow';
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas = null;
      return;
    }
    document.body.append(canvas);
    size();
    addEventListener('resize', size);
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (!canvas) return;
    cancelAnimationFrame(raf);
    removeEventListener('resize', size);
    canvas.remove();
    canvas = null;
    ctx = null;
    flakes = [];
  }

  const sync = () => (root.dataset.style === 'winter' && !still.matches ? start() : stop());
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-style'] });
  still.addEventListener?.('change', sync);
  // Karta w tle: bez rysowania; po powrocie płatki ruszają od miejsca, w którym były.
  document.addEventListener('visibilitychange', () => {
    if (!canvas) return;
    cancelAnimationFrame(raf);
    if (!document.hidden) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  });
  sync();
})();
