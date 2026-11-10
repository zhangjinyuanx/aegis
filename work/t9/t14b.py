import struct,collections,math
d=open('mulder.fbi','rb').read()
sz=struct.unpack('>I',d[0xd43a34+16:0xd43a34+20])[0]
sizes=list(struct.unpack('>%dI'%sz,d[0xd43a34+20:0xd43a34+20+4*sz]))
def parse(base):
    idx=[];o=base
    for i,s in enumerate(sizes):
        v=struct.unpack('>I',d[o:o+4])[0]
        if v!=s: 
            # maybe skip a byte
            return i,o,v
        idx.append(o+4); o+=v
    return None,o,None
for base in [0x28,0x29,0x27,0x24,0x38,0x0]:
    r=parse(base); print(hex(base),'result',r if r[0] is None else (r[0],hex(r[1]),hex(r[2])))
