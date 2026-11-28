/** Match source headings to worksheet fields; competing columns require a human choice. */
const aliases = {
  name: ['nome', 'nome servizio', 'denominazione servizio', 'titolo'],
  description: ['descrizione', 'descrizione servizio'],
  organization_name: ['ente', 'nome ente', 'ente gestore', 'organizzazione', 'associazione', 'nome organizzazione'],
  address: ['sede', 'indirizzo', 'indirizzo sede', 'indirizzo completo'],
  schedules: ['orario', 'orari', 'orari apertura', 'orario di apertura', 'giorni e orari'],
  course: ['corso', 'livello', 'livello corso'],
  scope: ['ambito', 'ambito orario'],
  category_label: ['categoria', 'categoria servizio'],
  contacts: ['contatti', 'recapiti'],
};

function normalized(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function suggestMapping(columns, fields, labels) {
  const dictionary = new Map();
  for (const field of fields) {
    for (const name of [field, labels[field], ...(aliases[field] || [])].filter(Boolean)) {
      const key = normalized(name);
      if (dictionary.has(key) && dictionary.get(key) !== field) dictionary.set(key, null);
      else dictionary.set(key, field);
    }
  }
  const matches = columns.map(({label, selector, structured}) => {
    if (structured) return null;
    const path = selector.relative_path;
    if (!path) return dictionary.get(normalized(label));
    const keys = path.filter(key => typeof key === 'string');
    if (!keys.length) return null;
    const last = keys.at(-1);
    if (keys.length > 1) {
      const parent = keys.at(-2);
      const specific = dictionary.get(normalized(last + ' ' + parent));
      if (specific) return specific;
    }
    return dictionary.get(normalized(last));
  });
  const counts = new Map();
  for (const field of matches) if (field) counts.set(field, (counts.get(field) || 0) + 1);
  return matches.map(field => counts.get(field) === 1 ? field : null);
}
