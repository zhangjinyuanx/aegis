import struct
d=open('mulder.fbi','rb').read()
def chunks(buf):
    res=[];o=0
    while o+8<=len(buf):
        sz=struct.unpack('>I',buf[o:o+4])[0]; t=buf[o+4:o+8]
        if sz<8 or o+sz>len(buf): break
        res.append((t,buf[o+8:o+sz],o)); o+=sz
    return res
moov=d[0xd43645+8:0xd43645+52896]
tracks=[]
def walk(buf,path):
    for t,p,o in chunks(buf):
        if t in (b'mdia',b'minf',b'stbl'):
            walk(p,path)
        elif t==b'stco':
            n=struct.unpack('>I',p[4:8])[0]
            path['stco']=list(struct.unpack('>%dI'%n,p[8:8+4*n]))
        elif t==b'stsc':
            n=struct.unpack('>I',p[4:8])[0]
            path['stsc']=[struct.unpack('>III',p[8+12*i:20+12*i]) for i in range(n)]
        elif t==b'stsz':
            ss=struct.unpack('>I',p[4:8])[0]; n=struct.unpack('>I',p[8:12])[0]
            path['stsz']=[ss]*n if ss else list(struct.unpack('>%dI'%n,p[12:12+4*n]))
for t,p,o in chunks(moov):
    if t==b'trak':
        d2={}; walk(p,d2); tracks.append(d2)
def sample_offsets(tr):
    stsz=tr['stsz']; stco=tr['stco']; stsc=tr['stsc']
    # build per-chunk sample counts
    res=[]; si=0
    for ci,co in enumerate(stco):
        cnt=None
        for k in range(len(stsc)):
            first,pers,idxs=stsc[k]
            nxt = stsc[k+1][0] if k+1<len(stsc) else 10**9
            if first-1 <= ci < nxt-1:
                cnt=pers; break
        o=co
        for j in range(cnt):
            res.append((o,stsz[si])); o+=stsz[si]; si+=1
    return res
allo=[]
for i,tr in enumerate(tracks):
    s=sample_offsets(tr)
    print('track',i,'samples',len(s),'bytes',sum(x[1] for x in s), 'stbl off?', tr.get('stco')[:2])
    allo+=s
n=len(d); cov=bytearray(n)
for o,sz in allo: cov[o:o+sz]=b'\x01'*sz
gaps=[];i=0
while i<n:
    if cov[i]==0:
        j=i
        while j<n and cov[j]==0: j+=1
        gaps.append((i,j-i)); i=j
    else: i+=1
print('covered',cov.count(1),'gaps',len(gaps))
tot=0
for g in sorted(gaps,key=lambda x:-x[1])[:15]: print('GAP',hex(g[0]),g[1],d[g[0]:g[0]+48].hex())

print('=== first chunk addrs sorted')
import statistics
def info(tr,i):
    s=sample_offsets(tr)
    addrs=[x[0] for x in s]
    print('track',i,'min',hex(min(addrs)),'max',hex(max(addrs)+s[-1][1]),'first10',[hex(a) for a in addrs[:6]])
for i,tr in enumerate(tracks): info(tr,i)
print('mdat range', hex(0x20+8), hex(0x20+13907493))
