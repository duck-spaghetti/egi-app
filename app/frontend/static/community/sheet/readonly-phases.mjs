/** Retain the original phase order; show saved evidence without inventing pipeline outcomes. */
import {steps,stepOrder} from './model.mjs';
export const readonlyPhases = stepOrder.filter(index => ![0,2,5].includes(index)).map(index => ({index,label:index === 8 ? 'Revisione' : steps[index][1]}));
const keys = {
  12: /^(Lavoro|Bozza) · /u,
  6: /category|categor|taxonomy|needs|offers|conditions|audience/iu,
  7: /identity|canonical_service_id|preview_member_count|preview_logical_id|source_key|name|organization|address|variants/iu,
  8: /^(Lavoro|Bozza|Riferimento) · /u,
  9: /^(Bozza|Riferimento) · |data_status|operational_status|pending|normalization|preview_member_count|preview_source_count/iu
};
export function phaseColumns(headers, index) {
  if (index === 3) return [...headers];
  if (!readonlyPhases.some(phase => phase.index === index)) throw Error('Fase non valida');
  return headers.filter(key => keys[index].test(key) || key === 'Lavoro · name' || key === 'Riferimento · item_id');
}
export const phaseNotes = {
  3: 'Tutte le colonne originali e i dati di lavoro conservati nella preparazione.',
  12: 'Campi di lavoro e bozze conservate. Questa vista non compila né conferma il contratto.',
  6: 'Categorie, bisogni e prestazioni presenti nei dati. Nessuna nuova classificazione viene applicata.',
  7: 'Nomi, organizzazioni e riferimenti per confrontare le schede. Nessuna ricerca o unione viene eseguita.',
  8: 'Dati di lavoro e riferimenti conservati per la revisione. Nessuna scheda viene dichiarata pronta.',
  9: 'Stati e riferimenti registrati. I dati presenti non attestano il completamento delle fasi del Foglio.'
};
