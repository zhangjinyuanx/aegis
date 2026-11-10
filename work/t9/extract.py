import struct,json
d=open('mulder.fbi','rb').read()
J=json.load(open('vid_idx.json')); sizes=J['sizes']; ch=J['chunks']; ent=J['stsc']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc: r=ns
    return r
samples=[]; sidx=0
for ci,cstart in enumerate(ch, start=1):
    off=cstart
    for k in range(spc(ci)):
        sz=sizes[sidx]
        samples.append((sidx+1, off, sz))
        off+=sz; sidx+=1
print('samples built',len(samples))
bad=[s for s in samples if s[1]+s[2] > len(d)]
print('overflow samples',len(bad))
outs=[]
for i,off,sz in samples:
    if off+sz>len(d): continue
    nals=[]; o=off
    while o+4<=off+sz:
        ln=struct.unpack('>I',d[o:o+4])[0]
        if 4+ln>off+sz-o: nals.append(('BAD',ln)); break
        hdr=d[o+4:o+5]
        if hdr:
            nals.append(((hdr[0]>>5)&0x1f, ln))
        o+=4+ln
    if o!=off+sz: nals.append(('TAIL',off+sz-o))
    outs.append((i,off,sz,nals))
import collections
print('NAL types hist',collections.Counter(t for _,_,_,ns in outs for t,_ in ns))
print('first 3 samples:',[(i,hex(off),sz,ns) for i,off,sz,ns in outs[:3]])
json.dump(outs,open('vid_samples.json','w'))
