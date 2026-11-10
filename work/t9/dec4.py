import struct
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
        if z>31: raise ValueError('long ue')
        return (1<<z)-1+(s.u(z) if z else 0)
    def se(s):
        v=s.ue(); return (v+1)//2 if v%2 else -(v//2)
def emu(b):
    o=bytearray();z=0
    for x in b:
        if z>=2 and x==3: z=0; continue
        o.append(x); z=z+1 if x==0 else 0
    return bytes(o)
sps=bytes.fromhex('6742c01eda0280bfe584000003000400000300c83c58ba80')[1:]
r=BR(emu(sps))
prof=r.u(8); cons=r.u(8); lev=r.u(8); sid=r.ue()
print('profile',prof,'constraints',cons,'level',lev>>0,'spsid',sid)
cf=r.ue()
print('chroma_format_idc',cf)
if cf==3: r.u(1)
r.ue(); r.ue(); r.u(1)
for i in range(8 if cf!=3 else 12):   # luma 4x4 + chroma 4x4 (+chroma 4:2:2/4:4:4)
    pass
