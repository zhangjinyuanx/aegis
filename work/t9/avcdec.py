import struct, math
from collections import Counter
class BR:
    __slots__=('b','p')
    def __init__(s,b,p=0): s.b=b; s.p=p
    def u(s,n):
        b=s.b; p=s.p; v=0
        for _ in range(n):
            v=(v<<1)|((b[p>>3]>>(7-(p&7)))&1); p+=1
        s.p=p; return v
    def ue(s):
        z=0
        while s.u(1)==0: z+=1
        if z>31: raise ValueError('ue')
        return (1<<z)-1+(s.u(z) if z else 0)
    def se(s):
        v=s.ue(); return (v+1)//2 if v%2 else -(v//2)
def emu(b):
    o=bytearray();z=0
    for x in b:
        if z>=2 and x==3: z=0; continue
        o.append(x); z=z+1 if x==0 else 0
    return bytes(o)  # RBSP
ZZ=[0,1,4,8,5,2,3,6,9,12,13,10,7,11,14,15]
class Frame:
    pass
class Dec:
    def __init__(s,sps,ppslist):
        sps=emu(sps); r=BR(sps)
        r.u(8); r.u(8); r.u(8); r.ue()
        r.ue(); s.poc_type=r.ue(); s.log2max=r.ue(); r.ue(); r.u(1)
        w=r.ue(); h=r.ue(); s.fo=r.u(1)
        s.W=(w+1)*16; s.H=(2-s.fo)*(h+1)*16
        r.u(1)
        if r.u(1):
            r.ue();r.ue();r.ue();r.ue()
        r.u(1)
        s.frameMBSonly=s.fo
        s.PPS={}
        s.dc_prev4=[[0]*16 for _ in range(3)]
        s.nonzero=set()
        s.mbw=(s.W+15)//16; s.mbh=(s.H+15)//16
        s.frames=[]
        s.prev_mv=None
    def parse_pps(s,p):
        r=BR(emu(p))
        pid=r.ue(); sid=r.ue()
        d={}
        d['cabac']=r.u(1); d['cabac_init']=r.u(1) if d['cabac'] else 0
        n=r.ue()+1; d['nslicegroups']=n
        if n>1:
            t=r.ue()
            if t==0:
                for i in range(n): r.ue()
            elif t==2:
                for i in range(n-1): r.ue(); r.ue()
            elif t in (3,4,5):
                r.u(1); r.ue()
            elif t==6:
                cnt=r.ue()+1
                for i in range(cnt): r.ue()
        d['nref']=r.ue()
        d['wpd']=r.u(1)
        d['w']=r.ue()+1 if d['wpd'] else 0
        d['chroma_qp_idx']=r.ue()
        d['qp']=r.se()+26
        d['qs']=r.se()
        d['chroma_qp_offset']=r.se()
        d['dbctrl']=r.u(1)  # deblocking_filter_control_present_flag
        d['constrained']=r.u(1)
        d['redundant']=r.u(1)
        if r.u(1):
            d['alpha']=r.se(); d['beta']=r.se()
        s.PPS[pid]=d
        return d
    def mb4x4scan(s,bx,by):
        for y in range(4):
            for x in range(4):
                yield (by*4+y, bx*4+x)
    def decode_slice_IPCM(s, data, off, end, isIDR):
        r=BR(data, off*8)
        def bits():
            return r.p/8.0
        try:
            sh={'first_mb':r.ue(),'st':r.ue(),'pps':r.ue()}
        except Exception:
            return 'hdrmiss'
        pps=s.PPS.get(sh['pps'])
        if not pps: return 'nopps'
        if pps['nslicegroups']>1: return 'slicegroup'
        if pps['cabac']: return 'cabac'
        if pps['wpd']: return 'wpd'
        if isIDR: sh['idr_pic_id']=r.ue()
        if s.poc_type==0: sh['poclsb']=r.u(s.log2max)
        r.se()  # slice_qp_delta
        # deblocking syntax omitted -> would desync; skip if constraint applies
        W=s.mbw; H=s.mbh
        total=W*H
        start=sh['first_mb']
        found=[]
        nskip=0
        for m in range(start,total):
            try:
                bt=r.u(1)
            except Exception:
                break
            if bt:
                found.append(m); nskip+=0; break
        return {'hdr':sh,'pos':bits(),'end':end,'btype':bt,'mb':start,'valid':True}
def scan(data, decoder):
    pos=[]; i=0
    while True:
        i=data.find(b'\x00\x00\x01',i)
        if i<0: break
        pos.append(i); i+=3
    out=[]
    for k,p in enumerate(pos):
        t=data[p+3]&0x1f
        end=pos[k+1] if k+1<len(pos) else len(data)
        rbsp=emu(data[p+3:end])
        out.append((t,p,end,rbsp))
    return out

if __name__=='__main__':
    d=open('/home/jinyuan/aegis/work/t9/mulder.fbi','rb').read()
    region=d[0x28:0x6e0000]
    sps=bytes.fromhex('6742c01eda0280bfe584000003000400000300c83c58ba80')
    pps=bytes.fromhex('68ce3c80')
    dec=Dec(sps,None)
    p=dec.parse_pps(pps)
    print('PPS',p)
    print('W,H',dec.W,dec.H)
    nals=scan(region,dec)
    for t,p0,e,rb in nals:
        print('NAL',t,'at',hex(p0),'len',e-p0)

def decode_region(data, sps_hex, pps_hex, verbose=False):
    d=None
    sps=bytes.fromhex(sps_hex); pps=bytes.fromhex(pps_hex)
    dec=Dec(sps,None); p=dec.parse_pps(pps)
    r=BR(emu(sps)); r.u(8);r.u(8);r.u(8);r.ue()
    r.ue(); poc=r.ue(); log2=r.ue(); r.ue(); r.u(1)
    W=(r.ue()+1)*16; H=2*(r.ue()+1)*16
    nals=scan(data,dec)
    return dec,W,H,nals
