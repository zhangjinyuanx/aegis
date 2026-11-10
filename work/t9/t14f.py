import struct, collections, math, subprocess, os
m=open('mulder.fbi','rb').read()
g=m[0x28:0x6e0000]
def ent(b):
    if not b: return 0
    c=collections.Counter(b); n=len(b)
    return -sum(v/n*math.log2(v/n) for v in c.values())
print('gap len',len(g),'ent',round(ent(g),3))
# 1) TC/VeraCrypt header check at plausible offsets (custom crates not docd -> scan for TRUE/VERA strings)
for pat in (b'TRUE', b'VERA', b'LUKS', b'\xebR\x90NTFS'):
    print(pat, [hex(i) for i in range(len(g)) if g.startswith(pat,i)][:5])
# 2) test password-variant XOR over whole gap, measure entropy & printable ratio
P=b'A!Vu~jtH#729sLA;h4%'
variants={
 'asis':P,'low':P.lower(),'up':P.upper(),'strip_head':P[1:],'strip_tail':P[:-1],
 'no_pct':P.replace(b'%',b''),'no_bang':P.replace(b'!',b''),
 'mulder_pw':b'mulder.fbi'+P,'pw_mulder':P+b'mulder.fbi','mulder':b'mulder',b'mulder':b'mulder',
 'fbi':b'mulder.fbi','truth':b'Believe to Understand','believe':b'BelievetoUnderstand',
 'reversed':P[::-1],
}
for name,k in variants.items():
    if not k: continue
    kk=(k*((len(g)//len(k))+1))[:len(g)]
    x=bytes(a^b for a,b in zip(g,kk))
    pr=sum(1 for b in x[:200000] if 32<=b<127)
    print('%-16s ent %5.2f printable%% %5.1f head %s'%(name,ent(x[:200000]),pr/2000.0,x[:12].hex()))
# 3) RC4 keystream variants
def rc4(key,n):
    S=list(range(256)); j=0
    for i in range(256):
        j=(j+S[i]+key[i%len(key)])&255; S[i],S[j]=S[j],S[i]
    out=bytearray(); i=j=0
    for _ in range(n):
        i=(i+1)&255; j=(j+S[i])&255; S[i],S[j]=S[j],S[i]
        out.append(S[(S[i]+S[j])&255])
    return bytes(out)
for name,k in list(variants.items()):
    ks=rc4(k,200000)
    x=bytes(a^b for a,b in zip(g[:200000],ks))
    pr=sum(1 for b in x if 32<=b<127)
    print('RC4 %-14s ent %5.2f printable%% %5.1f head %s'%(name,ent(x),pr/2000.0,x[:12].hex()))
