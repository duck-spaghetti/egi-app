"""Separate coarse provider bounds, returned-region checks and soft city priority."""


LAZIO_BOUNDS = '11,40.5,14.5,43'
ROME_LON, ROME_LAT = 12.4964, 41.9028


def region_matches(expected, returned):
    """Require returned administrative evidence; a rectangle alone is not a region."""
    aliases = {'lazio': 'lazio', 'latium': 'lazio', 'it-62': 'lazio'}
    def fold(value):
        """Compare bounded, case-insensitive administrative labels."""
        value = ' '.join((value or '').split()).casefold()
        return aliases.get(value, value)
    return bool(returned) and fold(expected) == fold(returned)


def provider_context(provider, request):
    """Add documented geographic parameters without turning city priority into a filter."""
    params = {}
    # Deliberately broad coarse bounds enclose mainland/island Lazio. Returned
    # state evidence performs the actual hard region check, not these bounds.
    lazio = request.country.upper() == 'IT' and region_matches('Lazio', request.region)
    rome = request.country.upper() == 'IT' and request.prefer_city.casefold() in ('roma', 'rome')
    if provider == 'photon.komoot.io':
        if lazio:
            params['bbox'] = LAZIO_BOUNDS
        if rome:
            params.update(lon=ROME_LON, lat=ROME_LAT, zoom=12, location_bias_scale=.1)
    elif provider == 'geoapify':
        if lazio:
            params['filter'] = 'countrycode:it|rect:' + LAZIO_BOUNDS
        if rome:
            params['bias'] = f'proximity:{ROME_LON},{ROME_LAT}'
    elif provider == 'locationiq' and lazio:
        params.update(viewbox=LAZIO_BOUNDS, bounded=1)
    return params
