"""Private bounded evidence cache with process locking and authorization before hits."""
from contextlib import contextmanager
import fcntl
import hashlib
import os
from pathlib import Path
import stat
import time
from uuid import uuid4

from egi_archive.objects import ArchiveError, CHUNK, fingerprint


class ArchiveCache:
    """Serialize fills and reader leases so eviction never hides still-open disk usage."""

    def __init__(self, directory, limit=2*1024**3):
        """Use a dedicated private directory and an explicit positive byte ceiling."""
        self.directory=Path(directory)
        if type(limit) is not int or limit<=0:
            raise ArchiveError('invalid_cache_limit')
        self.limit=limit
        self.directory.mkdir(mode=0o700,parents=True,exist_ok=True)
        info=self.directory.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o077:
            raise ArchiveError('cache_directory_not_private')

    def _entries(self):
        """Refuse links or foreign files inside this module's private cache root."""
        entries=[]
        for path in self.directory.iterdir():
            info=path.lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o077:
                raise ArchiveError('cache_entry_not_private')
            if path.name=='.lock':
                continue
            if path.name.startswith('.partial-'):
                path.unlink()
            elif len(path.name)==64 and all(c in '0123456789abcdef' for c in path.name):
                entries.append((info.st_mtime_ns,path,info.st_size))
            else:
                raise ArchiveError('cache_unknown_entry')
        return entries

    @contextmanager
    def open(self, ref, store, authorize):
        """Authorize every request, verify bytes and hold the lease until reader close."""
        authorize()
        identity=hashlib.sha256(f'{ref.region}/{ref.bucket}/{ref.key}/{ref.sha256}'.encode()).hexdigest()
        target=self.directory/identity
        lock=os.open(self.directory/'.lock',os.O_RDWR|os.O_CREAT|os.O_NOFOLLOW,0o600)
        with os.fdopen(lock,'rb') as guard:
            fcntl.flock(guard,fcntl.LOCK_EX)
            entries=self._entries()
            used=sum(size for _,_,size in entries)
            for _,path,size in sorted(entries):
                if used<=self.limit:
                    break
                path.unlink();used-=size
            if ref.size>self.limit:
                store.verify(ref)
                stream=store.open(ref)
                try:
                    yield stream
                finally:
                    stream.close()
                return
            if target.exists():
                with target.open('rb') as stream:
                    if fingerprint(stream)!=(ref.sha256,ref.size):
                        target.unlink()
            if not target.exists():
                used=sum(size for _,p,size in entries if p.exists())
                for _,path,size in sorted(entries):
                    if used+ref.size<=self.limit:
                        break
                    if path.exists():
                        path.unlink(); used-=size
                partial=self.directory/('.partial-'+str(uuid4()))
                fd=os.open(partial,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
                digest=hashlib.sha256(); size=0
                try:
                    with os.fdopen(fd,'wb') as out:
                        stream=store.open(ref)
                        try:
                            while block:=stream.read(min(CHUNK,self.limit+1)):
                                size+=len(block)
                                if size>ref.size or used+size>self.limit:
                                    raise ArchiveError('cache_limit_exceeded')
                                out.write(block); digest.update(block)
                        finally:
                            stream.close()
                    if (digest.hexdigest(),size)!=(ref.sha256,ref.size):
                        raise ArchiveError('archive_integrity_failed')
                    partial.replace(target)
                finally:
                    partial.unlink(missing_ok=True)
            os.utime(target,ns=(time.time_ns(),time.time_ns()))
            with target.open('rb') as stream:
                yield stream
