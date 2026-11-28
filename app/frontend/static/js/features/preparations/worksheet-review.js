/** Attach moderator actions to exact worksheet rows after each page render. */
import {positionView} from '../geocoder.js';
const sheet = document.getElementById('worksheet');
const results = new Map();
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function caption(result) {
  if (result.status === 'manual') return 'Verifica manuale necessaria';
  if (result.status === 'ambiguous') return 'Più posizioni possibili';
  return (result.status === 'candidate' ? 'Candidata' : 'Posizione verificata') + ' · ' +
    result.point.latitude + ', ' + result.point.longitude;
}
sheet?.addEventListener('worksheet-page', async event => {
  const {receipt, page, request} = event.detail;
  const cards = new Map();
  const grid = sheet.querySelector('#worksheet-data');
  let review = grid.querySelector('[data-review-selection]');
  if (!review) {
    review = element('a', ''); review.dataset.reviewSelection = '1';
    grid.prepend(review);
  }
  const selected = page.rows.filter(row => row.selected);
  const params = new URLSearchParams({edition:receipt.edition_id});
  for (const row of selected) params.append('selected',row.row_id);
  review.textContent = 'Verifica la selezione della pagina (' + selected.length + ')';
  review.href = '/moderazione/revisione?' + params;
  review.hidden = selected.length === 0;
  for (const row of page.rows) {
    const card = sheet.querySelector('[data-row="' + row.row_id + '"]');
    if (!card) continue;
    const extra = element('div', '');
    const link = element('a', 'Confronta e rivedi offerta');
    link.href = '/moderazione/revisione?edition=' + receipt.edition_id + '&row=' + row.row_id;
    const state = element('p', '');
    cards.set(row.row_id, state);
    extra.append(link, state);
    card.append(extra);
    const address = row.cells.address?.value;
    if (!address || sheet.dataset.editable !== 'true') continue;
    const line = element('input', '');
    line.value = typeof address === 'string' ? address : address.line1 || address.formatted || '';
    const town = element('input', '');
    town.value = address.locality || '';
    const lineLabel = element('label', 'Via e civico ');
    lineLabel.append(line);
    const townLabel = element('label', 'Comune ');
    townLabel.append(town);
    const check = element('button', 'Verifica posizione');
    check.type = 'button';
    const result = element('output', '');
    const key = JSON.stringify([receipt.edition_id, row.row_id, row.head]);
    const cached = results.get(key);
    if (cached) { line.value = cached.line; town.value = cached.town; result.textContent = cached.text; }
    line.addEventListener('input', () => { result.textContent = ''; });
    town.addEventListener('input', () => { result.textContent = ''; });
    check.addEventListener('click', async () => {
      const body = {country:'IT', municipality:town.value.trim(), line1:line.value.trim()};
      if (!body.municipality || !body.line1) { result.textContent = 'Indica comune, via e civico.'; return; }
      check.disabled = true;
      try {
        const response = await request('/api/geocoder/v1/resolve', {
          address: body, row_id: row.row_id, input_revision: row.head,
        }, false);
        if (!card.isConnected || line.value.trim() !== body.line1 || town.value.trim() !== body.municipality) return;
        const text = caption(positionView(response));
        results.set(key, {line:body.line1,town:body.municipality,text});
        result.textContent = text;
      } catch (error) { result.textContent = error.message; }
      finally { check.disabled = false; }
    });
    extra.append(lineLabel, townLabel, check, result);
  }
  if (!cards.size) return;
  try {
    const params = new URLSearchParams();
    for (const id of cards.keys()) params.append('row', id);
    const {items} = await request('/moderazione/revisione/selezione?' + params);
    for (const row of items) {
      const state = cards.get(row.row_id);
      if (state?.isConnected) state.textContent = row.handoff_id ? 'Consegnata all’amministratore' :
        row.cases.filter(c => ['defer','open','abandon'].includes(c.decision)).map(c => c.field).join(' · ');
    }
  } catch (error) { for (const state of cards.values()) state.textContent = error.message; }
});
