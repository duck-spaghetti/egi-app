import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changes} from '../community/static/moderation-diff.mjs'

test('only new words are inserted when the previous description is extended',()=>{
 const original='Colloquio di ingresso. · Invio Sala Operativa Sociale'
 assert.deepEqual(changes(original,original+' · Posti letto'),[
  {kind:'same',text:original},{kind:'ins',text:' · Posti letto'}])
})
test('both values survive substitutions, whitespace, repetitions and long fields',()=>{
 for(const [a,b] of [['',''],['','test'],['test',''],['ora 10 ora 20','ora 12 ora 21'],
  ['Lunedì\nRoma, 9','Lunedì\nRoma, 8'],['a '.repeat(900),'b '.repeat(900)]]){
  const parts=changes(a,b)
  const without=kind=>parts.filter(p=>p.kind!==kind).map(p=>p.text).join('')
  assert.equal(without('ins'),a)
  assert.equal(without('del'),b)
 }
})

test('prestations are compared as whole labels',()=>{
 assert.deepEqual(changes(['Cure mediche e farmaci','Ginecologia'],['Salute mentale','Ginecologia']),[
  {kind:'del',text:'Cure mediche e farmaci'},{kind:'ins',text:'Salute mentale'},{kind:'same',text:'Ginecologia'}])
})
test('each schedule stays separate, including adjacent additions and internal dots',()=>{
 const kept='Psicologia · lunedì 15:30', old='Consultorio aperto lunedì 15:30', added=['Apertura lunedì 9–19','Apertura venerdì 15–19']
 assert.deepEqual(changes([kept,old],[kept,...added]),[
  {kind:'same',text:kept},{kind:'del',text:old},...added.map(text=>({kind:'ins',text}))])
})
