import struct,json,collections,pickle,bisect
d=open('mulder.fbi','rb').read()
J=json.load(open('vid_idx.json')); ent=J['stsc']; sizes=J['sizes']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc:r=ns
    return r
found=pickle.load(open('found.pkl','rb'))
pos={}
for L,offs in found.items():
    for o in offs: pos.setdefault(o,set()).add(L)
keys=sorted(pos)
s=0; seq=[]; skipped=collections.Counter()
for ci,c in enumerate(J['chunks']):
    n=spc(ci+1); off=c; i=0
    while i<n:
        sz=sizes[s+i]; L=sz-4
        if L in pos.get(off,()):
            seq.append((s+i+1,off,sz)); off+=sz; i+=1
        else:
            j=bisect.bisect_left(keys,off)
            if j>=len(keys): break
            skipped[ci+1]+=1
            off=keys[j]
    s+=n
print('matched',len(seq),'of',len(sizes),'chunks with skip',len(skipped))
print(collections.Counter((d[o+4]>>5)&0x1f for _,o,_ in seq))
print([(i,hex(o),sz,(d[o+4]>>5)&0x1f) for i,o,sz in seq[:24]])
json.dump(seq,open('seq.json','w'))
