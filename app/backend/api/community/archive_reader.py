"""Authorized acquisition resolution and file reads through the shared archive package."""
from contextlib import contextmanager
import codecs
from uuid import UUID

from egi_archive.objects import ArchiveError, resolve_content
from .library import LibraryFailure


def excerpt(stream, start=0, end=None, limit=400000):
    """Decode only the selected bounded character range without normalizing Unicode."""
    if type(start) is not int or start<0 or (end is not None and (type(end) is not int or end<start or end-start>limit)):
        raise LibraryFailure(422,'invalid_excerpt_range')
    stop=start+limit if end is None else end
    decoder=codecs.getincrementaldecoder('utf-8')()
    position=0;selected=[]
    while position<stop:
        block=stream.read(65536)
        text=decoder.decode(block,final=not block)
        next_position=position+len(text)
        if next_position>start:
            selected.append(text[max(0,start-position):max(0,stop-position)])
        position=next_position
        if not block:
            if position<start or (end is not None and position<end):
                raise LibraryFailure(422,'invalid_excerpt_range')
            break
    return ''.join(selected),min(position,stop)


class ArchiveReader:
    """Receive the request transaction factory; never infer permission from cached bytes."""

    def __init__(self, stores, cache):
        """Configure explicit stores without reading credentials or enabling a service."""
        self.stores,self.cache=stores,cache

    def resolve(self, transactions, preparation, archive, source_key):
        """Resolve legacy keys inside current authorized SQL context with no S3 calls."""
        with transactions() as db:
            # The provider below returns no alias for inaccessible preparations.
            return db.execute('SELECT evidence_archive.resolve_cm(%s,%s,%s)',
                              (preparation,archive,source_key)).fetchone()[0]

    @contextmanager
    def open(self, transactions, preparation, acquisition, extraction=None):
        """Revalidate scope and permission on every read, including cache hits."""
        def authorize():
            """Read current acquisition and immutable extraction under the existing session."""
            with transactions() as db:
                return db.execute('SELECT evidence_archive.read_acquisition(%s,%s,%s)',
                    (preparation,acquisition,extraction)).fetchone()[0]
        value=authorize()
        content_id=value['extraction']['content_id'] if extraction else value['acquisition']['content_id']
        if content_id is None:
            raise LibraryFailure(404,'archive_original_not_expected')
        content=next(c for c in value['contents'] if c['content_id']==content_id)
        try:
            store,ref=resolve_content(content,self.stores)
            with self.cache.open(ref,store,authorize) as stream:
                yield stream
        except ArchiveError as error:
            known={'archive_original_not_expected','archive_integrity_failed',
                   'archive_unavailable','cache_limit_exceeded'}
            code=str(error) if str(error) in known else 'archive_unavailable'
            raise LibraryFailure(503,code) from None
