"""Match retained facts to their sources without exposing private evidence."""


def semantic(row):
    """Compare fields independently of the source payload."""
    return {k:v for k,v in row.items() if k != 'evidence'}


def matching_index(rows, expected):
    """Ambiguous duplicate values cannot safely inherit a reference."""
    matches = [i for i,row in enumerate(rows) if semantic(row) == semantic(expected)]
    return matches[0] if len(matches) == 1 else None


def retained(assertion, before, edits):
    """Keep row-specific citations across unrelated edits, including contact bindings."""
    field = assertion['field']
    row = assertion['component'].get('row')
    if row is None:
        return before[field] == edits[field]
    if row.get('contact_refs') and before['contacts'] != edits['contacts']:
        return False
    return matching_index(edits[field],row) is not None


def public_references(original, draft, detail, description, web):
    """Use only public links from unchanged original rows or verified accepted facts."""
    sources = {}
    by_name = {}
    for item in original.get('sources',[]):
        url = item.get('url') or ''
        if url.startswith(('https://','http://')):
            name = item.get('name') or url
            sources[url] = dict(name=name,url=url)
            by_name.setdefault(name,set()).add(url)

    def cite(items, url):
        """Pass only a public attribution to the map's evidence control."""
        if url in sources and not any(i['id']==url for i in items):
            items.append(dict(id=url,source=sources[url]['name'],url=url))

    def original_links(proofs):
        """Never trust a client-supplied evidence object or infer ambiguous URLs."""
        items = []
        for proof in proofs or []:
            urls = by_name.get(proof.get('source'),set())
            if len(urls)==1:
                cite(items,next(iter(urls)))
        return items

    description_refs = original_links(original.get('description_evidence')) if description == original.get('description') else []
    values = draft.get('edits',{})
    for field,rows in detail.items():
        previous = original.get(field,[])
        current = values.get(field,previous)
        for i,row in enumerate(rows):
            old = matching_index(previous,current[i])
            row['evidence'] = original_links(previous[old].get('evidence')) if old is not None else []
    for link in draft.get('provenance_links',[]):
        if not link.get('active') or link.get('integrity') != 'verified':
            continue
        assertion = link['assertion']
        field = assertion['field']
        target = description_refs if field == 'description' and assertion['value']==description else None
        row = assertion['component'].get('row')
        if field in detail and row is not None:
            index = matching_index(values.get(field,[]),row)
            if index is not None:
                target = detail[field][index]['evidence']
        for proof in assertion.get('supports',[]):
            url = web.get(proof.get('source_id'),{}).get('final_url') or ''
            if not url and not proof.get('source_id'):
                matches = by_name.get(proof.get('source'),set())
                if len(matches)==1:
                    url = next(iter(matches))
            if url.startswith(('https://','http://')):
                sources.setdefault(url,dict(name=url,url=url))
                if target is not None:
                    cite(target,url)
    detail.update(description_evidence=description_refs,sources=list(sources.values()))
