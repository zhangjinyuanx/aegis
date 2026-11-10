import struct,os
d=open('mulder.fbi','rb').read()
# parse stco/stsz for track1 and track2
def find(buf, tag):
    i=0; hits=[]
    while True:
        i=buf.find(tag,i)
        if i<0: return hits
        hits.append(i-4); i+=1
moov=d[0xd43645:0xd43645+52896]
# parse simply: walk stbl children
def chunks(buf):
    res=[];o=0
    while o+8<=len(buf):
        sz=struct.unpack('>I',buf[o:o+4])[0]; t=buf[o+4:o+8]
        if sz<8: break
        res.append((t,buf[o+8:o+sz])); o+=sz
    return res
out=[]
def walk(buf,path):
    for t,p in chunks(buf):
        if t in (b'mdia',b'minf',b'stbl'):
            walk(p,path)
        elif t==b'stco':
            n=struct.unpack('>I',p[4:8])[0]
            offs=struct.unpack('>%dI'%n,p[8:8+4*n])
            path['stco']=offs
        elif t==b'stsz':
            ss=struct.unpack('>I',p[4:8])[0]; n=struct.unpack('>I',p[8:12])[0]
            if ss==0:
                path['stsz']=struct.unpack('>%dI'%n,p[12:12+4*n])
            else:
                path['stsz']=[ss]*n
for t,p in chunks(moov):
    if t==b'trak':
        d2={}; walk(p,d2); out.append(d2)
for i,d2 in enumerate(out):
    print('track',i,'chunks',len(d2.get('stco',[])),'samples',len(d2.get('stsz',[])))
# compute coverage
cov=bytearray(os.path.getsize('mulder.fbi'))
for d2 in out:
    for c,s in zip(d2['stco'],d2['stsz']):
        cov[c:c+s]=b'\x01'*s
gaps=[];i=0;n=len(cov)
while i<n:
    if cov[i]==0:
        j=i
        while j<n and cov[j]==0: j+=1
        gaps.append((i,j-i)); i=j
    else: i+=1
print('total gaps',len(gaps),'covered bytes',cov.count(1))
for g in gaps:
    if g[1]>=32: print('GAP',hex(g[0]),g[1], d[g[0]:g[0]+64])
