import struct,collections
d=open('mulder.fbi','rb').read()
WAVE={6,7,8,9,14,20}
J=__import__('json').load(open('vid_idx.json'))
sizes=J['sizes'];ent=J['stsc']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc:r=ns
    return r
hits=collections.Counter(); ex=[]
for ci in range(1,len(J['chunks'])+1):
    base=J['chunks'][ci-1]
    if 4+struct.unpack('>I',d[base:base+4])[0]!=sizes[sum(spc(c) for c in range(1,ci))]:
        hits['LEN_MISMATCH']+=1
    s=d[base+4]
    if s&0x80: hits['forbidden']+=1
    t=(s>>5)&0x1f
    if t in WAVE: ex.append((ci,hex(base),t))
print(hits, len(ex), ex[:3])
# scan entire mdat for 0x00000001 start codes
import re
pat=re.compile(b'\x00\x00\x00\x01')
n=0; types=collections.Counter()
for m in pat.finditer(d,0x28,0xd43645):
    o=m.start()+4
    if o+1<=len(d):
        s=d[o]
        if not s&0x80: types[(s>>5)&0x1f]+=1
    n+=1
print('startcodes',n,types.most_common(10))
