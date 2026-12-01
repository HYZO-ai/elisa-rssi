#!/usr/bin/env python3
"""Génère rsrc_windows_amd64.syso : icône, manifeste et informations de version de ELISA.exe.
Usage : python3 tools/mksyso.py icone.ico 5.0.0 > rsrc_windows_amd64.syso   (ou voir build.sh)"""
import struct, sys

def u16(v): return struct.pack('<H', v)
def u32(v): return struct.pack('<I', v)
def align(b, n=4): return b + b'\0' * (-len(b) % n)

ico = open(sys.argv[1], 'rb').read()
ver = sys.argv[2]
vp = [int(x) for x in ver.split('.')] + [0, 0, 0, 0]
vp = vp[:4]

# --- icônes ---
_, _, count = struct.unpack_from('<HHH', ico, 0)
icons, grp = [], b''
for i in range(count):
    w, h, cc, res, planes, bpp, size, off = struct.unpack_from('<BBBBHHII', ico, 6 + 16 * i)
    icons.append(ico[off:off + size])
    grp += struct.pack('<BBBBHHIH', w, h, cc, res, planes, bpp, size, i + 1)
grp = struct.pack('<HHH', 0, 1, count) + grp

# --- manifeste ---
manifest = ('''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
 <assemblyIdentity type="win32" name="ELISA.Desktop" version="%d.%d.%d.%d" processorArchitecture="*"/>
 <description>ELISA - Pilotage RSSI</description>
 <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
 <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>
  <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
 </application></compatibility>
 <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
  <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
  <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
  <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
 </windowsSettings></application>
</assembly>''' % tuple(vp)).encode('utf-8')

# --- VS_VERSIONINFO ---
def vnode(key, value=b'', vtype=1, children=b'', vlen=None):
    k = (key + '\0').encode('utf-16-le')
    hdr = u16(0) + u16(vlen if vlen is not None else (len(value) // 2 if vtype == 1 else len(value))) + u16(vtype) + k
    body = align(hdr, 4) + value
    body = align(body, 4) + children
    return u16(len(body) + 2) + body
def sstr(k, v):
    val = (v + '\0').encode('utf-16-le')
    return align(vnode(k, val, 1, vlen=len(val) // 2), 4)
ffi = struct.pack('<IIIIIIIIIIIII', 0xFEEF04BD, 0x10000,
                  (vp[0] << 16) | vp[1], (vp[2] << 16) | vp[3], (vp[0] << 16) | vp[1], (vp[2] << 16) | vp[3],
                  0x3F, 0, 0x4, 0x1, 0, 0, 0)
strings = b''.join([sstr('CompanyName', 'ELISA'), sstr('FileDescription', 'ELISA - Pilotage RSSI'), sstr('FileVersion', ver),
                    sstr('InternalName', 'ELISA'), sstr('LegalCopyright', '\u00a9 2026 ELISA'), sstr('OriginalFilename', 'ELISA.exe'),
                    sstr('ProductName', 'ELISA'), sstr('ProductVersion', ver)])
st = align(vnode('040C04B0', b'', 1, strings, vlen=0), 4)
sfi = align(vnode('StringFileInfo', b'', 1, st, vlen=0), 4)
var = align(vnode('Translation', u16(0x040C) + u16(0x04B0), 0, vlen=4), 4)
vfi = align(vnode('VarFileInfo', b'', 1, var, vlen=0), 4)
versioninfo = vnode('VS_VERSION_INFO', ffi, 0, sfi + vfi, vlen=len(ffi))

# --- arbre de ressources ---
LANG = 0x040C
items = {}  # type -> {id: data}
items[3] = {i + 1: d for i, d in enumerate(icons)}
items[14] = {1: grp}
items[16] = {1: versioninfo}
items[24] = {1: manifest}

def build():
    types = sorted(items)
    # tailles
    def dir_size(n): return 16 + 8 * n
    off = dir_size(len(types))
    type_off = {}
    for t in types:
        type_off[t] = off; off += dir_size(len(items[t]))
    name_off = {}
    for t in types:
        for n in sorted(items[t]):
            name_off[(t, n)] = off; off += dir_size(1)
    entry_off = {}
    for t in types:
        for n in sorted(items[t]):
            entry_off[(t, n)] = off; off += 16
    data_off = off
    out = bytearray(); relocs = []
    def d(n, entries):
        return struct.pack('<IIHHHH', 0, 0, 0, 0, 0, len(entries)) + b''.join(struct.pack('<II', i, o) for i, o in entries)
    out += d(0, [(t, 0x80000000 | type_off[t]) for t in types])
    for t in types: out += d(0, [(n, 0x80000000 | name_off[(t, n)]) for n in sorted(items[t])])
    for t in types:
        for n in sorted(items[t]): out += d(0, [(LANG, entry_off[(t, n)])])
    cur = data_off; blobs = b''
    for t in types:
        for n in sorted(items[t]):
            blob = items[t][n]
            relocs.append(len(out))
            out += struct.pack('<IIII', cur, len(blob), 0, 0)
            padded = align(blob, 8); blobs += padded; cur += len(padded)
    out += blobs
    return bytes(out), relocs

data, relocs = build()
nsym = 2  # symbole de section + aux
hdr_size = 20 + 40
reloc_off = hdr_size + len(data)
symtab_off = reloc_off + 10 * len(relocs)
coff = struct.pack('<HHIIIHH', 0x8664, 1, 0, symtab_off, nsym, 0, 0)
sec = b'.rsrc\0\0\0' + struct.pack('<IIIIIIHHI', 0, 0, len(data), hdr_size, reloc_off, 0, len(relocs), 0, 0xC0000040)
rel = b''.join(struct.pack('<IIH', r, 0, 3) for r in relocs)  # IMAGE_REL_AMD64_ADDR32NB sur le symbole 0
sym = b'.rsrc\0\0\0' + struct.pack('<IhHBB', 0, 1, 0, 3, 1) + struct.pack('<IHHIHBBB', len(data), len(relocs), 0, 0, 0, 0, 0, 0)
sys.stdout.buffer.write(coff + sec + data + rel + sym + u32(4))
