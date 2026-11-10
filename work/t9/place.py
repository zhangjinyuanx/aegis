import struct,json,pickle,collections
d=open('mulder.fbi','rb').read()
J=json.load(open('vid_idx.json'))
sizes=J['sizes']; ch=J['chunks']; ent=J['stsc']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc:r=ns
    return r
found=pickle.load(open('found.pkl','rb'))
assign=[]; s=0
for ci in range(len(ch)):
    n=spc(ci+1); assign.append(sizes[s:s+n]); s+=n
# region: chunk i may extend to chunk i+1 or +30194
locs=[]; gidx=1
for ci in range(len(ch)):
    n=spc(ci+1)
    lo=ch[ci]
    hi=(ch[ci+1] if ci+1<len(ch) else lo+30194)
    used=set(); prev_end=lo
    for k in range(n):
        sz=assign[ci][k]; L=sz-4
        cands=[o for o in found.get(L,[]) if lo<=o<hi and o>=prev_end and o not in used]
        if not cands:
            # loose: search anywhere in ascending
            cands=[o for o in found.get(L,[]) if o>=prev_end]
        if cands:
            o=min(cands); used.add(o); prev_end=o+sz
            locs.append([gidx,o,sz,sz, (d[o+4]>>5)&0x1f])
        else:
            locs.append([gidx,None,sz,sz,None])
        gidx+=1
nul=[l for l in locs if l[1] is None]
print('placed',len(locs)-len(nul),'unplaced',len(nul), nul[:10])
import collections
print('type hist',collections.Counter(l[4] for l in locs))
json.dump(locs,open('locs.json','w'))
