// Preserve punctuation, spaces and spelling so either input can be reconstructed.
const tokens = text => String(text ?? '').match(/[\p{L}\p{M}\p{N}]+|\s+|./gu) || []

export function changes(before, after) {
 const rows=Array.isArray(before) && Array.isArray(after)
 const a=rows?before:tokens(before), b=rows?after:tokens(after), parts=[]
 function push(kind,text){
  if(!text)return
  if(!rows && parts.at(-1)?.kind===kind)parts.at(-1).text+=text
  else parts.push({kind,text})
 }
 function range(kind,values){
  if(rows)values.forEach(value=>push(kind,value))
  else push(kind,values.join(''))
 }
 let i=0,m=a.length,n=b.length
 while(i<m && i<n && a[i]===b[i])i++
 range('same',a.slice(0,i))
 while(m>i && n>i && a[m-1]===b[n-1]){m--;n--}
 let j=i
 // Bound memory for long unrelated fields, retaining the shared prefix and suffix.
 if(m>i && n>j && (m-i)*(n-j)<=500000){
  const start=i, width=n-start+1
  const lengths=new Uint32Array((m-start+1)*width)
  const pos=(x,y)=>(x-start)*width+y-start
  for(let x=m-1;x>=start;x--)for(let y=n-1;y>=start;y--){
   const k=pos(x,y)
   lengths[k]=a[x]===b[y]?1+lengths[k+width+1]:Math.max(lengths[k+width],lengths[k+1])
  }
  while(i<m && j<n){
   const k=pos(i,j)
   if(a[i]===b[j]){push('same',a[i++]);j++}
   else if(lengths[k+width]>=lengths[k+1])push('del',a[i++])
   else push('ins',b[j++])
  }
 }
 range('del',a.slice(i,m))
 range('ins',b.slice(j,n))
 range('same',a.slice(m))
 return parts
}
