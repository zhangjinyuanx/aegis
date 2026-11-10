import struct
d=open('mulder.fbi','rb').read()
d0=0x20; dl=struct.unpack('>I',d[d0:d0+4])[0]
print('mdat hdr size',dl,'payload',hex(d0+8),dl-8)
def sub(buf, base, off, end, depth=0):
    while off+8<=end:
        sz=struct.unpack('>I',buf[off:off+4])[0]; t=buf[off+4:off+8]
        if sz<8: print(' '*depth,'BAD',hex(base+off),sz,t); return
        print(' '*depth,hex(base+off),sz,t)
        if t in (b'trak',b'mdia',b'minf',b'stbl'):
            sub(buf,base,off+8,off+sz,depth+2)
        off+=sz
moov=0xd43645
sub(d,0,moov+8,moov+52896)
