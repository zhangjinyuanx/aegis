import struct
d=open('mulder.fbi','rb').read()
def boxes(off,end):
    while off+8<=end:
        sz=struct.unpack('>I',d[off:off+4])[0]; t=d[off+4:off+8]
        yield off,sz,t
        off+=sz
VS=0xd437eb; VE=VS+18769
for off,sz,t in boxes(VS+8,VE):
    print(hex(off),sz,t)
# stsd avc1
s=0xd43803
print('avc1:', d[s+8:s+8+153].hex()[:200])
# stts
o=0xd4389c; n=struct.unpack('>I',d[o+12:o+16])[0]
print('stts entries',n, [struct.unpack('>II',d[o+16+8*i:o+24+8*i]) for i in range(n)])
o=0xd438b4; n=struct.unpack('>I',d[o+12:o+16])[0]; print('stss count',n,'first',struct.unpack('>I',d[o+16:o+20])[0],'last',struct.unpack('>I',d[o+16+4*(n-1):o+20+4*(n-1)])[0])
o=0xd43a00; n=struct.unpack('>I',d[o+12:o+16])[0]; print('stsc',n,[struct.unpack('>III',d[o+16+12*i:o+28+12*i]) for i in range(min(n,10))])
o=0xd43a34; ss=struct.unpack('>I',d[o+8:o+12])[0]; cnt=struct.unpack('>I',d[o+12:o+16])[0]
print('stsz sample_size',ss,'count',cnt)
sizes=[struct.unpack('>I',d[o+16+4*i:o+20+4*i])[0] for i in range(cnt)]
print('first20',sizes[:20]); print('sum',sum(sizes),'min',min(sizes),'max',max(sizes))
o=0xd47bb8; n=struct.unpack('>I',d[o+12:o+16])[0]
ch=[struct.unpack('>I',d[o+16+4*i:o+20+4*i])[0] for i in range(n)]
print('stco count',n,'first5',ch[:5],'last',ch[-1], 'min',min(ch),'max',max(ch))
import json; json.dump({'sizes':sizes,'chunks':ch},open('vid_idx.json','w'))
