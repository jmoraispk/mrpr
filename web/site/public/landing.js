// The landing page's only script: theme toggle and feature tabs. It is a
// file, not inline, so the page's policy can allow our own scripts and
// nothing else.
(function(){
  var page=document.getElementById('page'), btn=document.getElementById('theme-toggle');
  function setTheme(t){page.setAttribute('data-theme',t);var l=t==='dark'?'Switch to light mode':'Switch to dark mode';btn.setAttribute('aria-label',l);btn.setAttribute('title',l);document.body.style.background=t==='dark'?'#0F1218':'#F4F4F0';}
  setTheme(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  btn.addEventListener('click',function(){setTheme(page.getAttribute('data-theme')==='dark'?'light':'dark');});

  var tabs=[].slice.call(document.querySelectorAll('[data-tab]'));
  function show(id){
    document.querySelectorAll('[data-pane]').forEach(function(p){p.style.display=p.dataset.pane===id?'flex':'none';});
    tabs.forEach(function(x){var on=x.dataset.tab===id;x.style.background=on?'var(--ink)':'transparent';x.style.color=on?'var(--paper)':'var(--ink)';x.style.borderColor=on?'var(--ink)':'var(--line)';x.setAttribute('aria-pressed',on?'true':'false');});
  }
  function fill(tab,share){var f=tab.querySelector('.tab-fill');if(f)f.style.width=(share*100)+'%';}

  // Autoplay: each feature in turn, a fill growing across its tab, then the
  // next. It runs only while the features are on screen, so Tabs is the first
  // one seen; it pauses under the pointer and stops for good on a click.
  var STEP=3000, at=0, spent=0, last=0, inView=false, hover=false, stopped=false;
  function stop(){if(stopped)return;stopped=true;tabs.forEach(function(t){fill(t,0);});}
  tabs.forEach(function(b){b.addEventListener('click',function(){stop();show(b.dataset.tab);});});
  var section=document.getElementById('features');
  if(!section||!tabs.length||!window.IntersectionObserver||!window.requestAnimationFrame||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches))return;
  section.addEventListener('mouseenter',function(){hover=true;});
  section.addEventListener('mouseleave',function(){hover=false;});
  section.addEventListener('focusin',function(){hover=true;});
  section.addEventListener('focusout',function(){hover=false;});
  new IntersectionObserver(function(entries){inView=entries[0].isIntersecting;},{rootMargin:'0px 0px -40% 0px'}).observe(section);
  function frame(now){
    if(stopped)return;
    var dt=last?now-last:0;last=now;
    if(inView&&!hover&&!document.hidden){
      spent+=Math.min(dt,1000);
      if(spent>=STEP){fill(tabs[at],0);spent=0;at=(at+1)%tabs.length;show(tabs[at].dataset.tab);}
      fill(tabs[at],spent/STEP);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
