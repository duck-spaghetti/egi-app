/** Literal completion cannot silently accept fuzzy corrections, civic identity or ambiguous streets. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{const {literalCompletion,exactSuggestion}=await environment().load('features/origin/catalogue.js');
 const row={kind:'street',label:'VIA OSTIENSE, Roma',address:{street:'VIA OSTIENSE',civic:null},display_label:'Via Ostiense, Roma',display_address:{street:'Via Ostiense',civic:null}};
 assert.equal(literalCompletion(row,'Osti'),'Ostiense');assert.equal(literalCompletion(row,'Ostiensse'),null);
 assert.equal(exactSuggestion(row,'Ostiense'),true);assert.equal(exactSuggestion(row,'Ostiensse'),false);
 assert.equal(literalCompletion({...row,kind:'civic',display_address:{street:'Via Ostiense',civic:'12/A'}},'Via Ostiense 12/'),'Via Ostiense 12/A');
 assert.equal(exactSuggestion({...row,kind:'street_type'},'Via'),false);
 console.log('PASS: literal completion, fuzzy rejection, name-only submission and civic suffix preservation');
})().catch(error=>{console.error(error);process.exitCode=1;});
