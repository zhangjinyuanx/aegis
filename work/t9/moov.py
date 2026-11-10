import struct
d=open('mulder.fbi','rb').read()
# moov at 0xd43645 size 52896
start=0xd43645; size=52896
moov=d[start:start+size]
CONT={b'moov',b'trak',b'mdia',b'minf',b'stbl',b'udta',b'edts',b'dinf'}
def walk(buf, base, depth):
    off=0
    while off+8<=len(buf):
        sz=struct.unpack('>I',buf[off:off+4])[0]; typ=buf[off+4:off+8]
        if sz<8: print(' '*depth,'bad',hex(base+off),sz,typ); return
        print(' '*depth, hex(base+off), sz, typ)
        if typ in CONT: walk(buf[off+8:off+sz], base+off+8, depth+2)
        if typ==b'stsd': walk(buf[off+16:off+sz], base+off+16, depth+2)
        off+=sz
walk(moov,start,0)
