import struct
from collections import Counter
d=open('mulder.fbi','rb').read()
src=open('avc.py').read().split("for dd in tracks:")[0]
exec(src)
def getvideo():
    for dd in tracks:
        if dd.get('hdlr')==b'vide':
            sizes=dd['stsz']; ch=dd['stco']; sc=dd['stsc']
            out=[]; si=0
            for ci,coff in enumerate(ch):
                spc=None
                for first,per,desc in sc:
                    if first-1<=ci: spc=per
                off=coff
                for _ in range(spc):
                    if si>=len(sizes): break
                    out.append((off,sizes[si])); off+=sizes[si]; si+=1
            return out
sm=getvideo()
def find_nal(buf,val):
    # 4-byte start code
    idx=0
    while True:
        i=buf.find(b'\x00\x00\x00\x01',idx)
        if i<0: return None
        if buf[i+4]&0x1f==val: return i+4
        i+=1
def emu(b):
    o=bytearray();z=0
    for x in b:
        if z>=2 and x==3: z=0; continue
        o.append(x); z=z+1 if x==0 else 0
    return bytes(o)
class BR:
    def __init__(s,b): s.b=b; s.p=0
    def u(s,n):
        v=0
        for _ in range(n):
            v=(v<<1)|((s.b[s.p//8]>>(7-s.p%8))&1); s.p+=1
        return v
    def ue(s):
        z=0
        while s.u(1)==0: z+=1
        return (1<<z)-1+(s.u(z) if z else 0)
    def se(s):
        v=s.ue(); return (v+1)//2 if v%2 else -(v//2)
s0=sm[0][0]; s0len=sm[0][1]
buf=d[s0:s0+s0len]
# print hex head
print('sample0 hex head', buf[:60].hex())
# find SPS by trying each offset: parameter set typically first NAL
# Use avcC from stsd
def find_avcc():
    i=d.find(b'avcC', 0xd43645, 0xd43645+52896)
    return i
i=find_avcc()
size=struct.unpack('>I',d[i-4:i])[0]
body=d[i+4:i-4+size- (0)]
print('avcC body', d[i+4:i+4+20].hex())
avcC=d[i+4:i-4+size]
n=avcC[5]&0x1f
p=6
for k in range(n):
    ln=struct.unpack('>H',avcC[p:p+2])[0]; p+=2
    sps=avcC[p:p+ln]; p+=ln
    print('SPS',ln,sps.hex())
npps=avcC[p]; p+=1
for k in range(npps):
    ln=struct.unpack('>H',avcC[p:p+2])[0]; p+=2
    print('PPS',ln,avcC[p:p+ln].hex()); p+=ln
