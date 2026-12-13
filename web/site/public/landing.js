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

  // Autoplay: each feature in turn (four seconds), a fill growing across its tab, then the
  // next, and after the last one Tabs again. It runs only while the features
  // are on screen, so Tabs is the first one seen. A click or a key inside the
  // features holds it for a while; then it goes on from the tab on show.
  var STEP=4000, IDLE=8000, at=0, spent=0, last=0, inView=false, heldUntil=0;
  var section=document.getElementById('features');
  function hold(){heldUntil=performance.now()+IDLE;spent=0;tabs.forEach(function(t){fill(t,0);});}
  tabs.forEach(function(b,i){b.addEventListener('click',function(){at=i;show(b.dataset.tab);});});
  if(section){section.addEventListener('pointerdown',hold);section.addEventListener('keydown',hold);}
  if(!section||!tabs.length||!window.IntersectionObserver||!window.requestAnimationFrame||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches))return;
  new IntersectionObserver(function(entries){inView=entries[0].isIntersecting;},{rootMargin:'0px 0px -40% 0px'}).observe(section);
  function frame(now){
    var dt=last?now-last:0;last=now;
    if(inView&&now>=heldUntil&&!document.hidden){
      spent+=Math.min(dt,1000);
      if(spent>=STEP){fill(tabs[at],0);spent=0;at=(at+1)%tabs.length;show(tabs[at].dataset.tab);}
      fill(tabs[at],spent/STEP);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
