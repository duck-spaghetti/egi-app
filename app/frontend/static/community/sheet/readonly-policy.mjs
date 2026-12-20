/** Presentation-only actions allowed by the recovered worksheet's immutable-data viewer. */
const actions = new Set([
  'close','dialog-back','sheet-clear','sheet-hide','sheet-show','sheet-columns-show','sheet-columns-restore',
  'sheet-column-menu','sheet-column-filter','sheet-column-filter-open','sheet-column-filter-confirm',
  'sheet-column-sort','sheet-column-sort-menu','sheet-column-unique','sheet-column-cancel','sheet-column-hide',
  'sheet-column-rename','sheet-column-rename-confirm','sheet-column-move','sheet-column-move-confirm',
  'sheet-filters-clear','sheet-cell-full','sheet-cell-diagnostics','sheet-cell-menu','sheet-copy-cell',
  'sheet-copy-direct','sheet-row-copy','sheet-color-filter','sheet-problem','sheet-include-visible',
  'sheet-source-column','sheet-contract-count','sheet-group','sheet-group-remove','sheet-group-toggle'
]);
export function readonlySheetAction(action) {
  return typeof action === 'string' && actions.has(action.split(':')[0]);
}
