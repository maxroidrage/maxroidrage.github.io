(function(){
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;

  /* palette toggle (also settable with ?palette=alt) */
  document.getElementById('paletteBtn').addEventListener('click', function(){
    var alt = root.classList.toggle('palette-alt');
    try{ localStorage.setItem('bs-palette', alt ? 'alt' : 'main'); }catch(e){}
  });

  /* mobile menu */
  var nav = document.getElementById('nav'), mb = document.getElementById('menuBtn');
  mb.addEventListener('click', function(){
    var open = nav.classList.toggle('open'); mb.setAttribute('aria-expanded', open);
    if(!open && typeof closeProjects === 'function') closeProjects();
  });
  document.querySelectorAll('#navlinks a').forEach(function(a){ a.addEventListener('click', function(){ nav.classList.remove('open'); mb.setAttribute('aria-expanded','false'); if(typeof closeProjects === 'function') closeProjects(); }); });

  /* projects dropdown */
  var pItem = document.querySelector('.has-menu');
  var pBtn = document.getElementById('projectsBtn');
  var pMenu = document.getElementById('projects-submenu');
  var closeTimer = 0;
  function compactNav(){ return window.matchMedia('(max-width:1120px)').matches; }
  function projectsOpen(){ return pBtn && pBtn.getAttribute('aria-expanded') === 'true'; }
  function openProjects(){
    if(!pItem || !pBtn) return;
    clearTimeout(closeTimer);
    pItem.classList.remove('esc-closed');
    pItem.classList.add('open');
    pBtn.setAttribute('aria-expanded','true');
  }
  function closeProjects(){
    if(!pItem || !pBtn) return;
    clearTimeout(closeTimer);
    pItem.classList.remove('open');
    pBtn.setAttribute('aria-expanded','false');
  }
  function scheduleCloseProjects(){
    clearTimeout(closeTimer);
    closeTimer = setTimeout(closeProjects, 250);
  }
  if(pItem && pBtn && pMenu){
    /* The Projects label is a real link and must navigate.
       This chevron button is the only control that toggles the submenu. */
    pBtn.addEventListener('click', function(e){
      e.preventDefault();
      e.stopPropagation();
      if(projectsOpen()){
        /* Same as Escape: the button still has focus, so block the
           :focus-within rule from keeping the desktop panel open. */
        pItem.classList.add('esc-closed');
        closeProjects();
      } else {
        openProjects();
      }
    });
    pItem.addEventListener('mouseenter', function(){ if(!compactNav()) openProjects(); });
    pItem.addEventListener('mouseleave', function(){ if(!compactNav()) scheduleCloseProjects(); });
    var skipFocusOpen = false;
    pItem.addEventListener('focusin', function(){ if(!compactNav() && !skipFocusOpen) openProjects(); });
    pItem.addEventListener('focusout', function(e){
      if(!compactNav() && !pItem.contains(e.relatedTarget)) closeProjects();
    });
    pBtn.addEventListener('keydown', function(e){
      if(e.key === 'ArrowDown'){
        e.preventDefault();
        openProjects();
        var first = pMenu.querySelector('a');
        if(first) first.focus();
      }
    });
    var pLinks = pMenu.querySelectorAll('a');
    pLinks.forEach(function(a, i){
      a.addEventListener('keydown', function(e){
        if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
          e.preventDefault();
          var next = pLinks[(i + (e.key === 'ArrowDown' ? 1 : pLinks.length - 1)) % pLinks.length];
          next.focus();
        }
      });
    });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && projectsOpen()){
        e.preventDefault();
        pItem.classList.add('esc-closed');
        closeProjects();
        skipFocusOpen = true;
        pBtn.focus();
        skipFocusOpen = false;
      }
    });
    document.addEventListener('click', function(e){
      if(projectsOpen() && !pItem.contains(e.target)) closeProjects();
    });
  }


  /* greeting that cycles through languages */
  var words = ['Hello','Hola','Bonjour','Hallo','Ciao','Olá','Namaste','Konnichiwa','Salut','Hey'];
  var el = document.getElementById('greetWord');
  if(!reduce && el){
    var i = 0;
    setInterval(function(){
      el.classList.add('out');
      setTimeout(function(){
        i = (i + 1) % words.length; el.textContent = words[i];
        el.classList.remove('out'); el.classList.add('in');
        requestAnimationFrame(function(){ requestAnimationFrame(function(){ el.classList.remove('in'); }); });
      }, 450);
    }, 2000);
  }

  /* reveal on scroll */
  var reveals = document.querySelectorAll('.reveal');
  if(reduce || !('IntersectionObserver' in window)){
    reveals.forEach(function(r){ r.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function(es){
      es.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } });
    }, {threshold: .12, rootMargin: '0px 0px -40px 0px'});
    reveals.forEach(function(r){ io.observe(r); });
  }

  /* tabs */
  var tabs = document.querySelectorAll('[role=tab]');
  tabs.forEach(function(t, idx){
    t.addEventListener('click', function(){ select(t); });
    t.addEventListener('keydown', function(e){
      if(e.key === 'ArrowRight' || e.key === 'ArrowLeft'){
        var n = tabs[(idx + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); select(n);
      }
    });
  });
  function select(t){
    tabs.forEach(function(x){
      var on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1;
      var p = document.getElementById(x.getAttribute('aria-controls'));
      p.hidden = !on; p.classList.toggle('on', on);
    });
  }

  /* copy email */
  document.querySelectorAll('[data-copy]').forEach(function(b){
    b.addEventListener('click', function(){
      var txt = b.getAttribute('data-copy');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function(){
        b.textContent = 'Copied'; setTimeout(function(){ b.textContent = 'Copy address'; }, 1600);
      }).catch(function(){ location.href = 'mailto:' + txt; });
    });
  });

  /* laptop: lid opens as you scroll; screen cycles screenshots */
  var laptop = document.getElementById('laptop') || document.getElementById('ad-laptop'), lid = laptop && laptop.querySelector('.lid');
  var shots = document.querySelectorAll('#screen img'), s = 0;
  if(shots.length > 1 && !reduce){
    setInterval(function(){ shots[s].classList.remove('on'); s = (s + 1) % shots.length; shots[s].classList.add('on'); }, 2600);
  }

  /* project showcase: active tab, counter, stacked cards */
  var panels = [].slice.call(document.querySelectorAll('.proj'));
  var links = [].slice.call(document.querySelectorAll('#rail a'));
  var cur = document.getElementById('pcur'), bar = document.getElementById('pbar');
  var total = panels.length, active = -1;
  function setActive(i){
    if(!total) return;
    if(i === active) return; active = i;
    links.forEach(function(a, k){ a.classList.toggle('active', k === i); });
    var ol = links[i] && links[i].closest('ol');
    if(ol){ var a = links[i], left = a.offsetLeft - (ol.clientWidth - a.offsetWidth) / 2;
      if(ol.scrollTo) ol.scrollTo({left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth'}); else ol.scrollLeft = left; }
    if(cur) cur.textContent = String(i + 1).padStart(2, '0');
    if(bar) bar.style.width = ((i + 1) / total * 100) + '%';
  }

  /* ComfyUI-alt walkthrough: same sticky-stack behavior as the project showcase */
  var stages = [].slice.call(document.querySelectorAll('.stage'));
  var altLinks = [].slice.call(document.querySelectorAll('#alt-rail a'));
  var altCur = document.getElementById('altcur'), altBar = document.getElementById('altbar');
  var altTotal = stages.length, altActive = -1;
  function setAlt(i){
    if(!altTotal) return;
    if(i === altActive) return; altActive = i;
    altLinks.forEach(function(a, k){ a.classList.toggle('active', k === i); });
    var ol = altLinks[i] && altLinks[i].closest('ol');
    if(ol){ var a = altLinks[i], left = a.offsetLeft - (ol.clientWidth - a.offsetWidth) / 2;
      if(ol.scrollTo) ol.scrollTo({left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth'}); else ol.scrollLeft = left; }
    if(altCur) altCur.textContent = String(i + 1).padStart(2, '0');
    if(altBar) altBar.style.width = ((i + 1) / altTotal * 100) + '%';
  }

  var ticking = false, lidMax = 0;
  function onScroll(){
    if(ticking) return; ticking = true;
    requestAnimationFrame(function(){
      ticking = false;
      var vh = window.innerHeight;
      if(lid && !reduce){
        var r = laptop.getBoundingClientRect();
        // The result-section laptop sits lower in its section than the home hero
        // laptop, so open it fully once its top is well inside the viewport.
        var span = laptop.id === 'ad-laptop' ? (vh * 0.5) : (vh * 0.75);
        var p = Math.min(1, Math.max(0, (vh - r.top) / span));
        p = lidMax = Math.max(lidMax, p); // once open, it stays open
        lid.style.setProperty('--lid', (-78 + 78 * p).toFixed(1) + 'deg');
      }
      // which panel is in view
      var line = vh * 0.45, idx = 0;
      panels.forEach(function(p, k){ if(p.getBoundingClientRect().top < line) idx = k; });
      setActive(idx);
      if(altTotal){
        var aidx = 0;
        stages.forEach(function(p, k){ if(p.getBoundingClientRect().top < line) aidx = k; });
        setAlt(aidx);
      }
      // shrink cards that are being covered (desktop only)
      if(!reduce && window.innerWidth > 720){
        var shrink = function(list){
          list.forEach(function(p, k){
            var next = list[k + 1]; if(!next){ p.style.transform = ''; p.style.filter = ''; return; }
            var top = p.getBoundingClientRect().top, nt = next.getBoundingClientRect().top;
            var gap = Math.max(0, nt - top), h = p.offsetHeight || 1;
            var cover = 1 - Math.min(1, gap / h);
            p.style.transform = 'scale(' + (1 - cover * 0.06).toFixed(4) + ')';
            p.style.filter = cover > 0.05 ? 'brightness(' + (1 - cover * 0.35).toFixed(3) + ')' : '';
          });
        };
        shrink(panels);
        if(altTotal) shrink(stages);
      }
    });
  }
  window.addEventListener('scroll', onScroll, {passive:true});
  window.addEventListener('resize', onScroll);
  onScroll();

  /* nav highlight: only in-page hash links, so ComfyUI and other pages keep their own active state */
  var navA = document.querySelectorAll('#navlinks a[href^="#"]');
  var secs = [].map.call(navA, function(a){ return document.getElementById(a.getAttribute('href').slice(1)); });
  if(navA.length){
    window.addEventListener('scroll', function(){
      var y = window.scrollY + window.innerHeight * 0.35, on = 0;
      secs.forEach(function(s, k){ if(s && s.offsetTop <= y) on = k; });
      navA.forEach(function(a, k){ a.classList.toggle('active', k === on); });
    }, {passive:true});
  }

  /* ComfyUI v3: sticky laptop crossfades as step text scrolls */
  (function(){
    var walk=document.getElementById('v3-walk');
    if(!walk) return;
    var steps=[].slice.call(document.querySelectorAll('.v3-step'));
    var slides=[].slice.call(document.querySelectorAll('#v3-screen .v3-slide'));
    var lineItems=[].slice.call(document.querySelectorAll('#v3-line > li:not(.v3-track)'));
    var fill=document.getElementById('v3-fill');
    var cap=document.getElementById('v3-cap');
    var video=document.getElementById('v3-video');
    var screen=document.getElementById('v3-screen');
    var caps=[
      'The first ComfyUI image of Luna.',
      '',
      'A few of the captioned training images.',
      '',
      '',
      'The static ad, 1200 × 628.',
      ''
    ];
    var active=-1;
    function setV3(i){
      if(i===active || i<0) return;
      var leaving=active;
      active=i;
      slides.forEach(function(sl,k){ sl.classList.toggle('on', k===i); });
      lineItems.forEach(function(li,k){ li.classList.toggle('on', k===i); });
      if(screen && slides[i]){
        var bg=slides[i].getAttribute('data-bg') || '#0A0A0C';
        screen.style.setProperty('--screen-bg', bg);
      }
      if(fill) fill.style.height=((i+0.5)/steps.length*100)+'%';
      if(cap) cap.textContent=caps[i]||'';
      if(video){
        if(i===6){
          if(!reduce){ video.muted=true; var p=video.play(); if(p&&p.catch)p.catch(function(){}); }
        } else if(leaving===6){
          video.pause();
        }
      }
    }
    function which(){
      var mid=window.innerHeight*0.45, idx=0;
      steps.forEach(function(st,k){ if(st.getBoundingClientRect().top<mid) idx=k; });
      return idx;
    }
    window.addEventListener('scroll', function(){ setV3(which()); }, {passive:true});
    window.addEventListener('resize', function(){ setV3(which()); });
    setV3(which());
  })();

})();
