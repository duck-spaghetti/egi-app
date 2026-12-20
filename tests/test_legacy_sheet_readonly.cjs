/** The recovered worksheet exposes presentation actions while refusing data/AI mutations. */
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
(async () => {
 const {readonlySheetAction} = await import(pathToFileURL(path.resolve(__dirname,'../app/frontend/static/community/sheet/readonly-policy.mjs')).href);
 for (const action of ['sheet-column-filter-open:raw%3Aname','sheet-column-sort-menu:raw%3Aname','sheet-hide:raw%3Aname','sheet-show:raw%3Aname','sheet-cell-full:1','sheet-clear','sheet-column-rename','sheet-column-move-confirm','sheet-copy-cell']) assert(readonlySheetAction(action),action);
 for (const action of ['sheet-save-cell','sheet-row-delete','sheet-row-delete-confirm','sheet-paste-cell','sheet-column-delete','sheet-magic:name','sheet-column-apply','sheet-review-selected-apply','live-prepare','common-open','apply-mapping']) assert(!readonlySheetAction(action),action);
 assert(!readonlySheetAction(null));assert(!readonlySheetAction({}));
 console.log('Recovered worksheet read-only policy passed');
})().catch(error => {console.error(error);process.exit(1);});
