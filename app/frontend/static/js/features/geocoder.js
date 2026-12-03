/** Present version-one resolution without turning proposals into verification. */
export function positionView(result) {
  const point = result.candidates?.find(candidate => candidate.id === result.selected);
  const status = result.outcome === 'ambiguous' ? 'ambiguous' :
    result.assessment === 'verified_registry' ? 'verified' :
      result.assessment === 'reliable_candidate' ? 'candidate' : 'manual';
  return {status, point, attribution: point?.attribution || '', origin: point?.origin || '',
    proposal: result.proposal_token || '', precision: result.precision};
}
