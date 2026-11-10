import struct,sys
d=open('gap.bin','rb').read()
sz=struct.unpack('>I',open('mulder.fbi','rb').read()[0xd43a34+16:0xd43a34+20])[0]
md=open('mulder.fbi','rb').read()
sizes=list(struct.unpack('>%dI'%sz,md[0xd43a34+20:0xd43a34+20+4*sz]))
o=0
for k,s in enumerate(sizes):
    if s>0x1000 or o in (0xb108-4,):
        print(k, hex(o), hex(s), d[o:o+16].hex())
    o+=s
