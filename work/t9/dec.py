import struct,collections
d=open('mulder.fbi','rb').read()
exec(open('avc.py').read().split("for dd in tracks:")[0])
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
# SPS width check
sps_nal=d[sm[0][0]:sm[0][0]+sm[0][1]]
i=sps_nal.find(b'\x00\x00\x00\x01\x67')
print('first sample head',sps_nal[:8].hex(), 'sps idx',i)
sps=sps_nal[i+5: i+5+40]
print('sps',sps.hex())
def emu(b):
    # remove emulation prevention
    o=bytearray();z=0
    for x in b:
        if z>=2 and x==3: z=0; continue
        o.append(x); z = z+1 if x==0 else 0
    return bytes(o)
sps=emu(sps)
prof=sps[1]; 
# parse chroma & limits
sps_id=sps[0]&0x1f
bits=''
pos=3*8  # after profile(1) compat(1) level(1)
def bitsread(data,start,n):
    v=0
    for k in range(n):
        byte=data[(start+k)//8]; bit=(byte>>(7-((start+k)%8)))&1
        v=(v<<1)|bit
    return v
def ue(data,pos):
    z=0
    while True:
        b=bitsread(data,pos,1); pos+=1
        if b==0: z+=1
        else: break
    if z==0: return 0,pos
    return (1<<z)-1+bitsread(data,pos,z), pos+z
seq,_=ue(sps,pos)
w,_=ue(sps,seq); h,_=ue(sps,seq)
print('log2maxframe',seq,'w',w,'h',h)
