/** Copy one structured contact, preserving channel and label across destination cells. */
import {extractField} from './extraction-engine.mjs';
let retained=null;
/** Reveal paste only after an explicit contact-copy action in this session. */
export const hasCopiedContact=()=>retained!==null;
export function clipboardContact(text){
 let parsed;try{parsed=JSON.parse(text);}catch{}
 const items=Array.isArray(parsed)?parsed:parsed&&typeof parsed==='object'?[parsed]:null;
 if(items&&items.length!==1)throw Error('Copia un solo recapito valido prima di incollarlo.');
 const result=extractField(items?JSON.stringify(items):text,'contacts');
 if(result.issues.length||result.values.length!==1)throw Error('Copia un solo recapito valido prima di incollarlo.');
 return structuredClone(result.values[0]);
}
export async function copyContact(contact){
 const canonical=clipboardContact(JSON.stringify([contact])),text=JSON.stringify([canonical]);retained={text,contact:canonical};
 globalThis.dispatchEvent?.(new Event('contact-copied'));
 try{await navigator.clipboard.writeText(text);return true;}catch{return false;}
}
export async function readContact(){
 let text;try{text=await navigator.clipboard.readText();}catch{if(retained)return {contact:structuredClone(retained.contact),internal:true};throw Error('Accesso agli appunti non disponibile. Copia prima una targhetta del prototipo.');}
 return {contact:clipboardContact(text),internal:false};
}
