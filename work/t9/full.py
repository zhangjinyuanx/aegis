import struct,sys
d=open('mulder.fbi','rb').read()
src=open('avc.py').read().split("for dd in tracks:")[0]
exec(src)
def samples(dd):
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
vid=[dd for dd in tracks if dd.get('hdlr')==b'vide'][0]
sm=samples(vid)
print('samples',len(sm),'first offsets',[hex(o) for o,_ in sm[:3]])
# is there data between mdat payload start 0x28 and first sample?
print('mdat payload start',hex(0x28),'first sample',hex(sm[0][0]),'gap',sm[0][0]-0x28)
print('data at 0x28..', d[0x28:0x28+80].hex())
print('last sample end', hex(sm[-1][0]+sm[-1][1]), 'moov at', hex(0xd43645))
