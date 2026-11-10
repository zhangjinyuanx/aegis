import struct,json
d=open('mulder.fbi','rb').read()
def u32(o): return struct.unpack('>I',d[o:o+4])[0]
o=0xd43a34
assert d[o+4:o+8]==b'stsz'
ss=u32(o+12); cnt=u32(o+16)
sizes=[u32(o+20+4*i) for i in range(cnt)]
o=0xd47bb8; assert d[o+4:o+8]==b'stco'
n=u32(o+12); ch=[u32(o+16+4*i) for i in range(n)]
print('sample_size',ss,'samples',cnt,'chunks',n)
print('sum',sum(sizes),'min',min(sizes),'max',max(sizes))
print('sizes[:24]',sizes[:24])
print('chunks[:5]',[hex(x) for x in ch[:5]],'last',hex(ch[-1]),'monotonic',all(ch[i]<ch[i+1] for i in range(n-1)))
o=0xd43a00; assert d[o+4:o+8]==b'stsc'
sn=u32(o+12); ent=[tuple(u32(o+16+12*i+4*k) for k in range(3)) for i in range(sn)]
print('stsc',ent)
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc: r=ns
    return r
print('spc 1,13,14,348,349:',spc(1),spc(13),spc(14),spc(348),spc(349))
print('total samples via stsc',sum(spc(c) for c in range(1,n+1)))
print('mdat payload',hex(0x28),hex(0x20+13907493),'file size',hex(len(d)))
json.dump({'sizes':sizes,'chunks':ch,'stsc':ent},open('vid_idx.json','w'))
