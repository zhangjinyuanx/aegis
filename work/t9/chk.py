import struct,json,re
d=open('mulder.fbi','rb').read()
J=json.load(open('vid_idx.json')); sizes=J['sizes'];ent=J['stsc']
def spc(c):
    r=ent[0][1]
    for fc,ns,sd in ent:
        if c>=fc:r=ns
    return r
idx=0; first_of=[]
for ci in range(1,len(J['chunks'])+1):
    first_of.append((ci,J['chunks'][ci-1],idx+1,sizes[idx]))
print('first 6 chunks:',[(c,hex(o),s,sz) for c,o,s,sz in first_of[:6]])
# types at 13-sample chunk starts
for ci,o,s,sz in first_of:
    L=struct.unpack('>I',d[o:o+4])[0]; st=d[o+4]
    if ci<5 or L+4!=sz:
        print(ci,hex(o),'decl',L,'actual',sz,'type',(st>>5)&0x1f)
for ci,o,s,sz in first_of[:4]:
    print(ci,hex(o),'tail',d[o+sz-8:o+sz].hex())
