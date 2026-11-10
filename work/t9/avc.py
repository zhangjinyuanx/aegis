import struct
d=open('mulder.fbi','rb').read()
# build sample table for track1
moov=d[0xd43645+8:0xd43645+52896]
def chunks(buf):
    res=[];o=0
    while o+8<=len(buf):
        sz=struct.unpack('>I',buf[o:o+4])[0]; t=buf[o+4:o+8]
        if sz<8 or o+sz>len(buf): break
        res.append((t,buf[o+8:o+sz])); o+=sz
    return res
tracks=[]
def walk(buf,path):
    for t,p in chunks(buf):
        if t in (b'trak',b'mdia',b'minf',b'stbl'): walk(p,path)
        elif t==b'stco':
            n=struct.unpack('>I',p[4:8])[0]; path['stco']=struct.unpack('>%dI'%n,p[8:8+4*n])
        elif t==b'stsc':
            n=struct.unpack('>I',p[4:8])[0]; path['stsc']=[struct.unpack('>III',p[8+12*i:20+12*i]) for i in range(n)]
        elif t==b'stsz':
            ss=struct.unpack('>I',p[4:8])[0]; n=struct.unpack('>I',p[8:12])[0]
            path['stsz']=[ss]*n if ss else list(struct.unpack('>%dI'%n,p[12:12+4*n]))
        elif t==b'hdlr':
            path['hdlr']=p[8:12]
for t,p in chunks(moov):
    if t==b'trak':
        dd={}; walk(p,dd); tracks.append(dd)
def samples(dd):
    sizes=dd['stsz']; chunks_=dd['stco']; sc=dd['stsc']
    out=[]; si=0
    for ci,coff in enumerate(chunks_):
        # find samples per chunk
        spc=None
        for k,(first,per,desc) in enumerate(sc):
            if first-1<=ci: spc=per
        off=coff
        for _ in range(spc):
            if si>=len(sizes): break
            out.append((off,sizes[si])); off+=sizes[si]; si+=1
    return out
for dd in tracks:
    if dd.get('hdlr')==b'vide':
        sm=samples(dd)
        print('video samples',len(sm), sm[:3])
