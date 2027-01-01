export function installBackToTop() {
  const button=document.createElement('button');
  button.type='button';
  button.className='back-to-top';
  button.setAttribute('aria-label','Vissza az oldal tetejére');
  button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 12 6-6 6 6M12 6v14"/></svg>';
  button.hidden=true;
  document.body.append(button);
  const wrapped=document.getElementById('yearWrappedScreen');
  const scroller=()=>wrapped && getComputedStyle(wrapped).display!=='none' && wrapped.getClientRects().length ? wrapped : window;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0, hideTimer;
  function refresh(){
    frame=0;
    const target=scroller(), y=target===window ? window.scrollY : target.scrollTop;
    const visible=y>=300;
    if(visible){
      clearTimeout(hideTimer);button.hidden=false;
      requestAnimationFrame(()=>button.classList.add('is-visible'));
    } else {
      button.classList.remove('is-visible');
      clearTimeout(hideTimer);
      if(reduced.matches)button.hidden=true;
      else hideTimer=setTimeout(()=>{if(!button.classList.contains('is-visible'))button.hidden=true},180);
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
  window.addEventListener('scroll',schedule,{passive:true});
  wrapped?.addEventListener('scroll',schedule,{passive:true});
  if(wrapped)new MutationObserver(schedule).observe(wrapped,{attributes:true,attributeFilter:['style','class']});
  window.addEventListener('pageshow',schedule);
  button.addEventListener('click',()=>scroller().scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'}));
  schedule();
}
