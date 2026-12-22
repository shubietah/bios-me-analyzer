"""Synthetic ME 8-style SPI images (no real firmware) for testing biosme.html.

ME 2-11 images have a 0x10-byte ROM-bypass vector before $FPT and store
HeaderLength=0x30; the 8-bit header checksum covers those 0x30 bytes.
"""
import os, struct, sys

# $SKU attribute value seen in real ME 8.1 1.5MB firmware (Toshiba C50-A, Dell Inspiron 3521).
SKU_1_5MB = bytes.fromhex("e01c11c103220000")


def me8_region(size=0x180000, version=(8, 1, 0, 1248), bad_ck=False, wipe_ftpr=False, used_mfs=True, sku=SKU_1_5MB):
    me = bytearray(b"\xff" * size)
    me[0:0x10] = bytes([0xEB, 0x0E, 0x90, 0x90] + [0] * 12)  # ROM bypass (non-zero)
    entries = [(b"FTPR", 0x2000, 0x90000, 0x00000000), (b"MFS", 0x92000, 0x40000, 0x00000001),
               (b"FLOG", 0xD2000, 0x1000, 0x00000001), (b"NFTP", 0xD3000, 0x80000, 0x00000000)]
    o = 0x10
    me[o:o + 4] = b"$FPT"
    struct.pack_into("<I", me, o + 4, len(entries))
    me[o + 8], me[o + 9], me[o + 10] = 0x20, 0x10, 0x30
    for i, (n, off, ln, fl) in enumerate(entries):
        e = o + 0x20 + i * 0x20
        me[e:e + 0x20] = b"\x00" * 0x20
        me[e:e + len(n)] = n
        struct.pack_into("<III", me, e + 8, off, ln, 0)
        struct.pack_into("<I", me, e + 0x1C, fl)
    me[o + 0x0B] = 0
    me[o + 0x0B] = (0x100 - sum(me[0:0x30])) & 0xFF
    if bad_ck:
        me[o + 0x0B] ^= 0x5A
    for n, off, ln, fl in entries:
        if n in (b"FTPR", b"NFTP"):
            for i in range(off, off + ln - 4, 64):
                struct.pack_into("<I", me, i, (i * 2654435761 + 0x9E3779B9) & 0xFFFFFFFF)
    mn2 = 0x2000 + 0x1C
    struct.pack_into("<I", me, 0x2000 + 0x14, 0x20120621)
    me[mn2:mn2 + 4] = b"$MN2"
    struct.pack_into("<HHHH", me, mn2 + 8, *version)
    if sku is not None:
        me[0x2400:0x2410] = b"$SKU" + struct.pack("<I", 4) + sku
    if used_mfs:
        for i in range(0x92000, 0x92000 + 0x30000, 4):
            struct.pack_into("<I", me, i, (i * 2654435761) & 0xFFFFFFFF)
    if wipe_ftpr:
        me[0x2000:0x92000] = b"\xff" * 0x90000
    return me

def full_image(me, total=4 << 20):
    img = bytearray(b"\xff" * total)
    struct.pack_into("<I", img, 0x10, 0x0FF0A55A)
    fcba, frba, fmba, fpsba, fmsba = 0x30, 0x40, 0x60, 0x100, 0x200
    struct.pack_into("<I", img, 0x14, (fcba >> 4) | ((frba >> 4) << 16) | (2 << 24))
    struct.pack_into("<I", img, 0x18, (fmba >> 4) | (3 << 8) | ((fpsba >> 4) << 16) | (2 << 24))
    struct.pack_into("<I", img, 0x1C, (fmsba >> 4) | (1 << 8))
    struct.pack_into("<I", img, fcba, 0)
    rv = lambda b, l: ((b >> 12) & 0x7FFF) | (((l >> 12) & 0x7FFF) << 16)
    me_base, me_lim = 0x1000, 0x1000 + len(me) - 1
    bios_base = 0x200000
    gbe_base = 0x1F0000
    for i, v in enumerate([rv(0, 0xFFF), rv(bios_base, total - 1), rv(me_base, me_lim), rv(gbe_base, gbe_base + 0x1FFF), 0x7FFF]):
        struct.pack_into("<I", img, frba + 4 * i, v)
    struct.pack_into("<I", img, fmba, 0x0A0B0000)  # locked-ish masters (v1 layout)
    img[me_base:me_base + len(me)] = me
    img[bios_base + 0x28:bios_base + 0x2C] = b"_FVH"
    for bank in (gbe_base, gbe_base + 0x1000):
        img[bank:bank + 0x80] = b"\x00" * 0x80
        img[bank:bank + 6] = bytes([0x3C, 0x4A, 0x92, 0x11, 0x22, 0x33])
        struct.pack_into("<H", img, bank + 0x26, 0x8000 if bank == gbe_base else 0)
        sm = sum(struct.unpack_from("<63H", img, bank)) & 0xFFFF
        struct.pack_into("<H", img, bank + 0x7E, (0xBABA - sm) & 0xFFFF)
    fv = bios_base
    img[fv:fv + 0x48] = b"\x00" * 0x48
    img[fv + 0x10:fv + 0x20] = bytes.fromhex("78E58C8C3D8A1C4F9935896185C32DD3")
    struct.pack_into("<Q", img, fv + 0x20, 0x10000)
    img[fv + 0x28:fv + 0x2C] = b"_FVH"
    struct.pack_into("<IHH", img, fv + 0x2C, 0x4FEFF, 0x48, 0)
    img[fv + 0x37] = 2
    sm = sum(struct.unpack_from("<36H", img, fv)) & 0xFFFF
    struct.pack_into("<H", img, fv + 0x32, (0x10000 - sm) & 0xFFFF)
    dmi = b"$DMI\x01\x04\x00HP ProBook 4540s\x00\x01\x07\x005CG2341XYZ\x00"
    img[bios_base + 0x30000:bios_base + 0x30000 + len(dmi)] = dmi
    tag = b"Hewlett-Packard HP ProBook 4540s"
    img[bios_base + 0x1000:bios_base + 0x1000 + len(tag)] = tag
    return img

def amd_image(total=16 << 20):
    img = bytearray(b"\xff" * total)
    efs = 0x20000
    img[efs:efs + 0x4A] = b"\x00" * 0x4A
    struct.pack_into("<I", img, efs, 0x55AA55AA)
    struct.pack_into("<I", img, efs + 0x14, 0xFF000000 | 0x30000)
    struct.pack_into("<I", img, efs + 0x20, 0xFF000000 | 0x40000)
    img[0x30000:0x30004] = b"$PSP"; struct.pack_into("<I", img, 0x30008, 3)
    img[0x40000:0x40004] = b"$BHD"; struct.pack_into("<I", img, 0x40008, 2)
    fv = 0x800000
    img[fv:fv + 0x48] = b"\x00" * 0x48
    img[fv + 0x10:fv + 0x20] = bytes.fromhex("78E58C8C3D8A1C4F9935896185C32DD3")
    struct.pack_into("<Q", img, fv + 0x20, 0x20000)
    img[fv + 0x28:fv + 0x2C] = b"_FVH"
    struct.pack_into("<IHH", img, fv + 0x2C, 0x4FEFF, 0x48, 0)
    img[fv + 0x37] = 2
    tag = b"InsydeH2O Version"; img[0x900000:0x900000 + len(tag)] = tag
    return img

if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "samples"
    os.makedirs(out, exist_ok=True)
    for name, kw in {"me8_good": {}, "me8_badck": {"bad_ck": True}, "me8_wiped": {"wipe_ftpr": True},
                     "me8_v8_1_0_1250": {"version": (8, 1, 0, 1250)}}.items():
        open(os.path.join(out, name + ".bin"), "wb").write(full_image(me8_region(**kw)))
    open(os.path.join(out, "amd_16m.bin"), "wb").write(amd_image())
    open(os.path.join(out, "random_1m.bin"), "wb").write(os.urandom(1 << 20))
    print("written to", out)
