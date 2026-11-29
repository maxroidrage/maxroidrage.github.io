/* Page atmosphere: a drifting linked-dot field, a soft cursor glow,
   and a click/tap shockwave. Original implementation for this site.
   The layer is pointer-events: none so links and buttons stay clickable. */
(function(){
  if(document.getElementById('fx-atmosphere')) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var root = document.createElement('div');
  root.id = 'fx-atmosphere';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML =
    '<div class="fx-orb fx-orb-a"></div>' +
    '<div class="fx-orb fx-orb-b"></div>' +
    '<div class="fx-orb fx-orb-c"></div>' +
    '<div class="fx-glow"></div>' +
    '<canvas></canvas>';
  document.body.insertBefore(root, document.body.firstChild);

  var glow = root.querySelector('.fx-glow');
  var canvas = root.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  if(!ctx) return;

  var dpr = 1, w = 0, h = 0, running = false, raf = 0;
  var dots = [];
  var waves = [];
  var cursor = { x: -2000, y: -2000, tx: -2000, ty: -2000, on: false };
  var colors = { a: [59,158,255], b: [126,216,255], m: [139,151,168] };
  var visible = document.visibilityState === 'visible';

  function parseColor(raw, fallback){
    raw = (raw || '').trim();
    if(/^#([0-9a-f]{6})$/i.test(raw)){
      var n = parseInt(raw.slice(1), 16);
      return [(n>>16)&255, (n>>8)&255, n&255];
    }
    var m = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if(m) return [+m[1], +m[2], +m[3]];
    return fallback;
  }
  function refreshColors(){
    var s = getComputedStyle(document.documentElement);
    colors.a = parseColor(s.getPropertyValue('--accent'), [59,158,255]);
    colors.b = parseColor(s.getPropertyValue('--accent-2'), [126,216,255]);
    colors.m = parseColor(s.getPropertyValue('--muted'), [139,151,168]);
  }
  function rgba(c, a){ return 'rgba('+c[0]+','+c[1]+','+c[2]+','+a+')'; }

  function resize(){
    var nextW = Math.max(1, window.innerWidth);
    var nextH = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = nextW; h = nextH;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
  }

  function seed(){
    var count = w < 720 ? 22 : (w < 1100 ? 36 : 48);
    dots = [];
    for(var i = 0; i < count; i++){
      var accent = Math.random() > 0.38;
      dots.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.38,
        vy: (Math.random() - 0.5) * 0.38,
        r: accent ? 1.15 + Math.random() * 1.35 : 0.7 + Math.random() * 0.9,
        tint: accent ? (Math.random() > 0.45 ? 'a' : 'b') : 'm',
        a: accent ? 0.35 + Math.random() * 0.4 : 0.18 + Math.random() * 0.22
      });
    }
  }

  function pointFromEvent(e){
    cursor.tx = e.clientX;
    cursor.ty = e.clientY;
    cursor.on = true;
    glow.style.setProperty('--fx-x', cursor.tx + 'px');
    glow.style.setProperty('--fx-y', cursor.ty + 'px');
    glow.classList.add('on');
  }

  function onMove(e){ pointFromEvent(e); }

  function onLeave(){
    cursor.on = false;
    cursor.tx = -2000;
    cursor.ty = -2000;
    glow.classList.remove('on');
  }

  function onDown(e){
    if(reduce.matches) return;
    // Pointerdown on the window must not call preventDefault — links stay live.
    pointFromEvent(e);
    waves.push({ x: e.clientX, y: e.clientY, r: 8, life: 1 });
    if(waves.length > 4) waves.shift();
  }

  function tick(){
    raf = 0;
    if(!visible || reduce.matches) return;
    running = true;
    var i, j, p, q, dx, dy, dist, force, ring, link, col, fade;

    cursor.x += (cursor.tx - cursor.x) * 0.16;
    cursor.y += (cursor.ty - cursor.y) * 0.16;

    ctx.clearRect(0, 0, w, h);

    for(i = 0; i < waves.length; i++){
      waves[i].r += 6.5;
      waves[i].life = 1 - waves[i].r / 220;
      if(waves[i].life <= 0){ waves.splice(i, 1); i--; }
    }

    var linkMax = w < 720 ? 86 : 108;

    for(i = 0; i < dots.length; i++){
      p = dots[i];
      p.x += p.vx;
      p.y += p.vy;
      if(p.x < 0){ p.x = 0; p.vx *= -1; }
      else if(p.x > w){ p.x = w; p.vx *= -1; }
      if(p.y < 0){ p.y = 0; p.vy *= -1; }
      else if(p.y > h){ p.y = h; p.vy *= -1; }

      if(cursor.on){
        dx = p.x - cursor.x; dy = p.y - cursor.y;
        dist = Math.hypot(dx, dy);
        if(dist < 128 && dist > 0.2){
          force = (1 - dist / 128) * 2.8;
          p.x += dx / dist * force;
          p.y += dy / dist * force;
        }
      }

      for(j = 0; j < waves.length; j++){
        dx = p.x - waves[j].x; dy = p.y - waves[j].y;
        dist = Math.hypot(dx, dy);
        ring = Math.abs(dist - waves[j].r);
        if(ring < 28 && dist > 0.2){
          force = (1 - ring / 28) * 3.6;
          p.x += dx / dist * force;
          p.y += dy / dist * force;
        }
      }

      for(j = i + 1; j < dots.length; j++){
        q = dots[j];
        dx = p.x - q.x; dy = p.y - q.y;
        dist = Math.hypot(dx, dy);
        if(dist < linkMax){
          link = (1 - dist / linkMax) * 0.18;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = rgba(colors.a, link);
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }

      col = colors[p.tint] || colors.a;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(col, p.a);
      ctx.fill();
    }

    for(i = 0; i < waves.length; i++){
      fade = Math.max(0, waves[i].life);
      ctx.beginPath();
      ctx.arc(waves[i].x, waves[i].y, waves[i].r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(colors.a, 0.32 * fade);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(waves[i].x, waves[i].y, Math.max(0, waves[i].r - 7), 0, Math.PI * 2);
      ctx.strokeStyle = rgba(colors.b, 0.16 * fade);
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    raf = requestAnimationFrame(tick);
  }

  function play(){
    if(reduce.matches || !visible) return;
    if(!raf) raf = requestAnimationFrame(tick);
  }
  function pause(){
    if(raf){ cancelAnimationFrame(raf); raf = 0; }
    running = false;
  }

  function onVisibility(){
    visible = document.visibilityState === 'visible';
    if(visible) play(); else pause();
  }
  function onMotionChange(){
    root.classList.toggle('fx-static', reduce.matches);
    if(reduce.matches){ pause(); ctx.clearRect(0, 0, w, h); }
    else play();
  }

  refreshColors();
  resize();
  root.classList.toggle('fx-static', reduce.matches);

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  document.addEventListener('mouseleave', onLeave);
  document.addEventListener('visibilitychange', onVisibility);
  reduce.addEventListener('change', onMotionChange);
  if(window.MutationObserver){
    new MutationObserver(refreshColors).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  play();
})();
