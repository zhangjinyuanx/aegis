class BR:
    def __init__(s,b,p=0): s.b=b; s.p=p
    def u(s,n):
        v=0
        for _ in range(n):
            v=(v<<1)|((s.b[s.p>>3]>>(7-(s.p&7)))&1); s.p+=1
        return v
    def ue(s):
        z=0
        while s.u(1)==0: z+=1
        if z>30: raise ValueError('ue overflow')
        return (1<<z)-1+(s.u(z) if z else 0)
    def se(s):
        v=s.ue(); return (v+1)//2 if v%2 else -(v//2)
def parse(raw):
    r=BR(raw); out={}
    out['pps_id']=r.ue(); out['sps_id']=r.ue()
    out['cabac']=r.u(1)
    if out['cabac']: out['cabac_init']=r.u(1)
    n=r.ue()+1; out['nsg']=n
    if n>1:
        t=r.ue(); out['sgtype']=t
        if t==0:
            for _ in range(n-1): out.setdefault('runlen',[]).append(r.ue())
        elif t==2:
            for _ in range(n-1): r.ue(); r.ue()
    out['nref']=r.ue(); out['wpd']=r.u(1)
    if out['wpd']: out['w']=r.ue()+1
    out['cqpi']=r.ue(); out['qp']=r.se()+26; out['qs']=r.se(); out['cqoff']=r.se()
    out['dbctrl']=r.u(1); out['constrained']=r.u(1); out['redundant']=r.u(1)
    out['pos']=r.p; out['bits']=len(raw)*8
    return out
if __name__=='__main__':
    raw=bytes.fromhex('68ce3c80')[1:]
    print(parse(raw))
