import struct,json,collections
d=open('mulder.fbi','rb').read()
J=json.load(open('vid_idx.json'))
sizes=J['sizes']; ent=J['stsc']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc:r=ns
    return r
# per-chunk sample sizes
assign=[]; s=0
for ci in range(len(J['chunks'])):
    n=spc(ci+1); assign.append(sizes[s:s+n]); s+=n
# global brute force: scan whole mdat for (L,S) pairs
pairs=collections.Counter()
for csl in assign:
    for sz in csl: pairs[(sz-4, d and True)]+=1
need=set(sz-4 for csl in assign for sz in csl)
print('distinct L values needed',len(need))
targets=[csl for csl in assign]
hits=[]  # (offset,L,S)
i=0x28
data=d
end=0xd43645
Lset=need
cnt=0
# build 4-byte sliding window index for needed L
needb={struct.pack('>I',L):L for L in need}
import re
pat=re.compile(b'(?=' + b'|'.join(re.escape(k) for k in sorted(needb,key=len)) + b')')
positions={}
for m in re.finditer(b'.',b''):
    pass
