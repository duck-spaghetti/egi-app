/** Preparation coverage of the retained M1 vocabulary, not a canonical aggregate validator. */
export const contractGroups=[
  {key:'organization',label:'Organizzazione',fields:['organization'],unrepresented:'Ruoli e riferimenti canonici, lingua e profilo dell’organizzazione'},
  {key:'location',label:'Luogo',fields:['address','position'],unrepresented:'Tipo e nome del luogo, indirizzo strutturato, territori e relazioni canoniche'},
  {key:'service',label:'Dati del servizio',fields:['name','description','original_language','delivery_mode','cost_state','cost_note','course','declared_offers'],unrepresented:'Stato operativo, validità e chiusura, lingue, copertura e relazioni canoniche'},
  {key:'contacts',label:'Contatti',fields:['phone'],unrepresented:'Scopo, visibilità, ordine e collegamenti ai recapiti di altre entità'},
  {key:'schedules',label:'Orari',fields:['hours','scope'],unrepresented:'Fuso orario, validità, completezza, giorni chiusi/ignoti e calendari'},
  {key:'conditions',label:'Accesso e destinatari',fields:['access','audience'],unrepresented:'Tipi e stato delle condizioni canoniche'},
  {key:'identity',label:'Identità e provenienza',fields:['external_id','provenance'],unrepresented:''},
  {key:'classification',label:'Classificazione',fields:['classification'],unrepresented:'Riferimenti alla tassonomia adottata; etichette fonte separate'}
];
export const requirementLabels={required:'Richiesto',optional:'Facoltativo',conditional:'Condizionale',support:'Supporto alla preparazione'};
/** Required facts must remain visible even when an absence is explicitly accepted. */
export function fieldRequirement(key,row){if(row&&(['address','position'].includes(key)&&row.values.delivery_mode==='in_person'||key==='scope'&&row.values.hours&&!['[]','null'].includes(row.values.hours)))return 'required';return ['name','original_language','delivery_mode','provenance'].includes(key)?'required':['address','position','hours','scope','cost_note','classification'].includes(key)?'conditional':['declared_offers','course','external_id'].includes(key)?'support':'optional';}
export const checklistStateLabels={valid:'Preparati conformi',pending:'Da preparare',partial:'Parziali',error:'Errori',absent:'Assenti accettati',unknown:'Fonte da chiarire',not_applicable:'Non applicabili accettati'};
export const checklistStateColors={valid:'green',pending:'yellow',partial:'yellow',error:'red',absent:'blue',unknown:'yellow',not_applicable:'neutral'};

/** Bind explicit non-applicability to the contextual inputs that can make a field required. */
export function applicabilityGuard(row,key){return JSON.stringify([key,row.values.delivery_mode||'',key==='scope'?row.values.hours||'':'']);}
