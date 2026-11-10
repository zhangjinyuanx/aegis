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
        if z>31: raise ValueError
        return (1<<z)-1+(s.u(z) if z else 0)
    def se(s):
        v=s.ue(); return (v+1)//2 if v%2 else -(v//2)
sps=bytes.fromhex('6742c01eda0280bfe584000003000400000300c83c58ba80')
r=BR(sps)
prof=r.u(8); cons=r.u(8); lev=r.u(8); sid=r.ue()
print('profile',prof,'level',lev,'spsid',sid)
if prof in (100,110,122,244,44,83,86,118,128,138,139,134,135):
    cf=r.ue(); 
    if cf==3: r.u(1)
    r.ue(); r.ue(); r.u(1)
    if r.u(1):
        for i in range(8 if cf!=3 else 12):
            if r.u(1): print('scaling',i)
print('log2fn',r.ue()); pct=r.ue()
w=r.ue(); h=r.ue(); fo=r.u(1)
if not fo: r.u(1)
r.u(1)
print('poc', pct, 'w',(w+1)*16,'h',((2-fo)*(h+1))*16)
