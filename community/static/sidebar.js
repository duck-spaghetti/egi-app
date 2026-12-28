{
 const lastMap=sessionStorage.getItem('community.lastMap')
 if(/^\/community\/cataloghi\/[\w-]+\/mappa(?:\?|$)/.test(lastMap)){
  document.getElementById('backMap').href=lastMap
 }
 const toggle=document.getElementById('menuToggle')
 const key='community.menu'
 function expand(open){
  document.body.classList.toggle('expanded',open)
  toggle.setAttribute('aria-expanded',String(open))
  toggle.title=open?'Chiudi menu':'Apri menu'
  toggle.setAttribute('aria-label',toggle.title)
 }
 expand(sessionStorage.getItem(key)==='open')
 toggle.onclick=()=>{
  const open=toggle.getAttribute('aria-expanded')!=='true'
  expand(open)
  sessionStorage.setItem(key,open?'open':'closed')
  window.dispatchEvent(new Event('resize'))
 }
}
