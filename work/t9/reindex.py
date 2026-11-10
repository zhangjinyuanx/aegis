import struct,json
d=open('mulder.fbi','rb').read()
J=json.load(open('vid_idx.json'))
sizes=J['sizes']; ch=J['chunks']; ent=J['stsc']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc:r=ns
    return r
def valid(o,sz):
    if o+4>len(d): return None
    L=struct.unpack('>I',d[o:o+4])[0]
    if L!=sz-4: return None
    st=d[o+4]; t=(st>>5)&0x1f
    if st&0x80 or not (1<=t<=23): return None
    return t
locations=[]  # per sample: (global idx, abs offset, size, nal type)
s=0; unpl=[]
for ci in range(len(ch)):
    base=ch[ci]; n=spc(ci+1)
    starts=[]
    for k in range(n):
        sz=sizes[s+k]; cand=None
        for o in range(base, min(base+30194, len(d)-sz)+1):
            t=valid(o,sz)
            if t is not None: cand=(o,t); break
        locations.append((s+k+1, cand[0] if cand else None, sz, cand[1] if cand else None))
        if cand is None: unpl.append(s+k+1)
    s+=n
print('total',len(locations),'unplaced',unpl[:20],len(unpl))
ok=[l for l in locations if l[1] is not None]
print('placed',len(ok),'first5',[(i,hex(o),sz,t) for i,o,sz,t in ok[:5]])
import collections
print('type hist',collections.Counter(t for _,_,_,t in ok))
json.dump([list(l) for l in locations],open('locations.json','w'))
