from PIL import Image
import sys
fn=sys.argv[1]
im=Image.open(fn).convert('RGBA'); w,h=im.size; px=im.load()
for ch,idx in [('R',0),('G',1),('B',2),('A',3)]:
    bits=[px[x,y][idx]&1 for y in range(h) for x in range(w)]
    for order in ('msb','lsb'):
        out=bytearray()
        for i in range(0,len(bits)//8*8,8):
            byte=0
            if order=='msb':
                for b in bits[i:i+8]: byte=(byte<<1)|b
            else:
                for k,b in enumerate(bits[i:i+8]): byte|= b<<k
            out.append(byte)
        printable=sum(1 for c in out[:200] if 32<=c<127)
        print(ch,order,'printable/200=',printable, bytes(out[:90]))
