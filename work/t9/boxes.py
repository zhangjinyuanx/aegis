import struct,os
size=os.path.getsize('mulder.fbi')
f=open('mulder.fbi','rb')
off=0
while off < size:
    f.seek(off); h=f.read(8)
    if len(h)<8: print('trailing',off,size-off); break
    sz=struct.unpack('>I',h[:4])[0]; typ=h[4:8]
    print(hex(off), sz, typ, 'payload',sz-8)
    if sz<8: print('bad; remaining',size-off); break
    off+=sz
