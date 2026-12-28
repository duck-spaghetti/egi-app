const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ#'
export function initial(title){
 const first=title.normalize('NFD').trim().replace(/^[\p{P}\s]+/u,'').toUpperCase()[0]
 return first && alphabet.includes(first)?first:'#'
}

export function compareTitles(a,b){
 return alphabet.indexOf(initial(a.title))-alphabet.indexOf(initial(b.title)) || a.title.localeCompare(b.title,'it')
}

export function indexResults(nav,list,entries,table){
 const groups=new Map()
 entries.forEach(({title},i)=>{
  const key=initial(title)
  if(!groups.has(key))groups.set(key,{start:i,count:0})
  groups.get(key).count++
 })
 const max=Math.max(1,...Array.from(groups.values(),g=>g.count))
 const head=list.querySelector('thead')
 const links=[]
 nav.replaceChildren()
 for(const key of alphabet){
  const group=groups.get(key),count=group?.count||0
  const button=document.createElement('button')
  button.title=key+' · '+count+(count===1?' risultato':' risultati')
  button.setAttribute('aria-label',button.title)
  button.disabled=!count
  button.innerHTML=`<span>${key}</span><i style="width:${count?Math.max(3,43*count/max):0}px"></i>`
  nav.append(button)
  if(!count)continue
  const target=list.querySelector(table?'#line'+group.start:'#letter'+group.start)
  function distance(){return target.getBoundingClientRect().top-list.getBoundingClientRect().top-(head?.offsetHeight||0)-10}
  links.push({button,distance})
  button.onclick=()=>{
   list.scrollTop+=distance()
   requested={button,top:list.scrollTop}
   highlight(button)
  }
 }
 let active,requested
 function highlight(button){
  if(active===button)return
  active?.removeAttribute('aria-current')
  active=button
  button.setAttribute('aria-current','location')
  if(button.offsetTop-nav.offsetTop<nav.scrollTop || button.offsetTop-nav.offsetTop+button.offsetHeight>nav.scrollTop+nav.clientHeight)
   nav.scrollTop=button.offsetTop-nav.offsetTop-nav.clientHeight/2
 }
 list.onscroll=()=>{
  if(requested?.top===list.scrollTop)return
  requested=null
  const link=links.findLast(x=>x.distance()<=2)||links[0]
  if(link)highlight(link.button)
 }
 list.onscroll()
}
