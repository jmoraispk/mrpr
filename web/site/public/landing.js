// The landing page's only script: theme toggle and the features tour. It is a
// file, not inline, so the page's policy can allow our own scripts and
// nothing else.
(function(){
  var page=document.getElementById('page'), btn=document.getElementById('theme-toggle');
  function setTheme(t){page.setAttribute('data-theme',t);var l=t==='dark'?'Switch to light mode':'Switch to dark mode';btn.setAttribute('aria-label',l);btn.setAttribute('title',l);document.body.style.background=t==='dark'?'#0F1218':'#F4F4F0';}
  setTheme(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  btn.addEventListener('click',function(){setTheme(page.getAttribute('data-theme')==='dark'?'light':'dark');});

  // The features mock explains itself. Each feature in turn outlines its
  // part of the mock, with a see-through callout beside it whose bar fills
  // until the next one. Pointing at a part shows that one and holds the tour;
  // it goes on when the pointer leaves.
  var app=document.querySelector('.px-app'), callout=app&&app.querySelector('.px-callout');
  if(!app||!callout)return;
  var parts=[].slice.call(app.querySelectorAll('[data-spot]')).sort(function(a,b){return a.dataset.spot-b.dataset.spot;});
  var bar=callout.querySelector('.px-bar');
  var STEP=4500, at=0, spent=0, last=0, inView=false, held=false;
  var still=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

  function show(n){
    at=n;
    var target=parts[n];
    parts.forEach(function(t){t.classList.toggle('is-lit',t===target);});
    callout.querySelector('b').textContent=target.dataset.title;
    callout.querySelector('span').textContent=target.dataset.text;
    bar.style.width='0';
    // Beside the part when there is room on its right, else under it, else inside its bottom edge.
    var box=app.getBoundingClientRect(), r=target.getBoundingClientRect(), w=callout.offsetWidth, h=callout.offsetHeight;
    var left=r.right-box.left+10, top=r.top-box.top;
    if(left+w>box.width-8){left=r.left-box.left+12;top=r.bottom-box.top+8;}
    if(top+h>box.height-8)top=r.bottom-box.top-h-10;
    callout.style.left=Math.max(8,Math.min(left,box.width-w-8))+'px';
    callout.style.top=Math.max(8,top)+'px';
    callout.classList.add('is-on');
  }
  parts.forEach(function(t,i){
    t.addEventListener('mouseenter',function(){held=true;spent=0;show(i);});
    t.addEventListener('mouseleave',function(){held=false;});
  });
  window.addEventListener('resize',function(){show(at);});
  // Fonts change the layout after the first paint: place the callout again.
  window.addEventListener('load',function(){show(at);});
  if(document.fonts)document.fonts.ready.then(function(){show(at);});
  show(0);
  if(still||!window.IntersectionObserver)return;
  new IntersectionObserver(function(e){inView=e[0].isIntersecting;},{threshold:0.5}).observe(app);
  function frame(now){
    var dt=last?now-last:0;last=now;
    if(inView&&!held&&!document.hidden){
      spent+=Math.min(dt,1000);
      if(spent>=STEP){spent=0;show((at+1)%parts.length);}
      bar.style.width=(spent/STEP*100)+'%';
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
