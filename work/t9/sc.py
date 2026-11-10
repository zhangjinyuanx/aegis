import re
d=open('mulder.fbi','rb').read()
for m in re.finditer(b'\x00\x00\x00\x01', d):
    o=m.start()
    if o+4>=0xd43645: break
    s=d[o+4]
    print(hex(o),'type',(s>>5)&0x1f,'nri',(s>>6)&3,'fb',s>>7, 'ctx',d[o-8:o+16].hex(' '))
