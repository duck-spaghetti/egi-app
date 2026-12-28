// Conservative display normalization. Only complete schedules get a day/time grid.
const days=['Lun','Mar','Mer','Gio','Ven','Sab','Dom']
const longDays=['lunedì','martedì','mercoledì','giovedì','venerdì','sabato','domenica']
function dayName(day){
 const i=days.findIndex((d,i)=>[d.toLowerCase(),longDays[i]].includes(day.toLowerCase()))
 return days[i]
}
function spans(list){
 const numbers=days.map((d,i)=>list.includes(d)?i:-1).filter(i=>i>=0)
 const out=[]
 for(let i=0;i<numbers.length;i++){
  const start=numbers[i]
  while(numbers[i+1]===numbers[i]+1)i++
  const end=numbers[i]
  out.push(days[start]+(end===start?'':(end===start+1?' · ':'–')+days[end]))
 }
 return out.join(' · ')
}
function weekly(text){
 const slots=new Map()
 for(const line of text.trim().split(/\n+/)){
  const match=line.trim().match(/^([a-zì]+(?:\s*,\s*[a-zì]+)*)\s+(.+)$/i)
  if(!match)return null
  const keys=match[1].split(/\s*,\s*/).map(dayName)
  if(keys.some(d=>!d))return null
  for(const time of match[2].split(/\s*[,;]\s*/)){
   const t=time.match(/^([01]?\d|2[0-3])[:.]([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3])[:.]([0-5]\d)$/)
   if(!t)return null
   const start=t[1].padStart(2,'0')+':'+t[2],end=t[3].padStart(2,'0')+':'+t[4]
   if(start>=end)return null
   for(const day of keys){
    if(!slots.has(day))slots.set(day,new Set())
    slots.get(day).add(start+'–'+end)
   }
  }
 }
 const groups=new Map()
 for(const day of days){
  if(!slots.has(day))continue
  const times=[...slots.get(day)].sort()
  if(times.some((s,i)=>i&&s.slice(0,5)<times[i-1].slice(-5)))return null
  const key=times.join('\n')
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(day)
 }
 return groups
}
export function schedule(text){
 const groups=weekly(text)
 return groups&&[...groups].map(([time,d])=>[spans(d),time])
}
export function intervals(text){
 const groups=text&&weekly(text)
 if(!groups)return []
 return [...groups].flatMap(([times,d])=>d.flatMap(day=>times.split('\n').map(range=>{
  const [start,end]=range.split('–')
  return {weekday:days.indexOf(day)+1,start,end}
 })))
}
export function contact(type,raw){
 const x=String(raw).trim()
 if(type==='phone'){
  const n=x.replace(/[\s().-]/g,'')
  if(/^\+?\d{6,15}$/.test(n))return ['Tel',n]
 }
 if(type==='email'&&/^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$/.test(x)){
  const [user,domain]=x.split('@')
  return ['Email',user+'@'+domain.toLowerCase()]
 }
 if(type==='site'&&/^https?:\/\/[^\s]+$/i.test(x)){
  try{
   const url=new URL(x)
   if(url.hostname.includes('.')&&!url.username&&!url.password)return ['Sito',url.href]
  }catch{}
 }
 return ['Testo fonte',x]
}

// Combine linked candidates for display only. Only directly suggested pairs can be acted on.
export function clusters(visible,lookup){
 const seen=new Set(),blocks=[]
 for(const row of visible){
  if(seen.has(row.key))continue
  const members=[row]
  seen.add(row.key)
  if(row.state==='duplicate'){
   for(const r of members){
    for(const key of Object.keys(r.peers||{})){
     if(seen.has(key)||!lookup.has(key))continue
     seen.add(key)
     members.push(lookup.get(key).row)
    }
   }
  }
  blocks.push(members)
 }
 return blocks
}
