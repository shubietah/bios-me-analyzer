"""Generate synthetic SPI dumps to exercise the toolkit (no real firmware)."""
import struct
import os
import binascii

OUT = os.path.join(os.path.dirname(__file__), "samples")
os.makedirs(OUT, exist_ok=True)


def build_me_region(size, version=(11, 8, 50, 3425), bad_checksum=False, used_mfs=True):
    me = bytearray(b"\xff" * size)
    # $FPT header v2.0
    entries = [
        (b"FTPR", 0x1000, 0x80000, 0),
        (b"NFTP", 0x81000, 0x60000, 0),
        (b"MFS", 0xE1000, 0x10000, 0x01),
        (b"FITC", 0xF1000, 0x1000, 0x01),
    ]
    n = len(entries)
    hdr = bytearray(0x20)
    hdr[0:4] = b"$FPT"
    struct.pack_into("<I", hdr, 4, n)
    hdr[8] = 0x20  # header version 2.0
    hdr[9] = 0x10  # entry version
    hdr[10] = 0x20  # header length
    me[0:0x20] = hdr
    for i, (name, off, ln, fl) in enumerate(entries):
        e = bytearray(0x20)
        e[0:len(name)] = name
        struct.pack_into("<I", e, 8, off)
        struct.pack_into("<I", e, 12, ln)
        struct.pack_into("<I", e, 0x1C, fl << 24 if False else fl)
        me[0x20 + i * 0x20:0x40 + i * 0x20] = e
    # checksum (8-bit sum of header == 0)
    me[0x0B] = 0
    s = sum(me[0:0x20]) & 0xFF
    me[0x0B] = (0x100 - s) & 0xFF
    if bad_checksum:
        me[0x0B] ^= 0x5A
    # fill code partitions with pseudo-code so they don't read as blank
    for (name, off, ln, fl) in entries:
        if name in (b"FTPR", b"NFTP"):
            for i in range(off, min(off + ln, size) - 4, 64):
                struct.pack_into("<I", me, i, (i * 2654435761 + 0x9E3779B9) & 0xFFFFFFFF)
    # FTPR with $CPD + $MN2 manifest carrying version
    ftpr_off = 0x1000
    me[ftpr_off:ftpr_off + 4] = b"$CPD"
    struct.pack_into("<I", me, ftpr_off + 4, 1)
    me[ftpr_off + 10] = 0x10
    # $MN2 at ftpr+0x200, with a header 0x1C before it for date
    mn2 = ftpr_off + 0x200
    me[mn2 - 0x1C + 0x14:mn2 - 0x1C + 0x18] = struct.pack("<I", 0x20210607)
    me[mn2:mn2 + 4] = b"$MN2"
    struct.pack_into("<HHHH", me, mn2 + 8, *version)
    # MFS data
    if used_mfs:
        for i in range(0xE1000, 0xE1000 + 0x8000, 4):
            struct.pack_into("<I", me, i, (i * 2654435761) & 0xFFFFFFFF)
    return me


def build_bios_region(size, with_password=True):
    bios = bytearray(b"\xff" * size)
    # a firmware volume header at 0
    fv = bios
    guid = binascii.unhexlify("78E58C8C3D8A1C4F9935896185C32DD3")  # FFS2 le-ish placeholder
    fv[0x10:0x20] = guid
    struct.pack_into("<Q", fv, 0x20, min(size, 0x200000))
    fv[0x28:0x2C] = b"_FVH"
    struct.pack_into("<I", fv, 0x2C, 0x800)  # attributes, erase polarity 1
    fv[0x37] = 2
    # vendor strings
    blob = b"AMITSESetup\x00Aptio Setup Utility - Copyright (C) 2015 American Megatrends AMI_"
    boff = 0x300000 if size > 0x300000 else size // 2
    bios[boff:boff + len(blob)] = blob
    # a $VSS NVRAM store with an AMITSESetup variable
    vss_off = size - 0x40000
    store = bytearray(b"\xff" * 0x1000)
    store[0:4] = b"$VSS"
    struct.pack_into("<I", store, 4, 0x1000)
    # one variable (VSS format): 0xAA55, state, attr, namelen, datalen, guid, name(utf16), data
    name = "AMITSESetup".encode("utf-16-le") + b"\x00\x00"
    data = (b"\x01" + os.urandom(31)) if with_password else b"\x00" * 32
    var = bytearray()
    var += struct.pack("<H", 0x55AA)  # VSS StartId, LE -> bytes AA 55
    var += bytes([0x7F, 0x00])  # state, reserved
    var += struct.pack("<I", 0x07)  # attr
    var += struct.pack("<I", len(name))
    var += struct.pack("<I", len(data))
    var += binascii.unhexlify("38FA11C8C8427945A9BB60E94EDDFB34")  # AMITSE GUID le
    var += name
    var += data
    store[0x10:0x10 + len(var)] = var
    bios[vss_off:vss_off + len(store)] = store
    return bios


def build_full_image(total=16 << 20, bad_me_checksum=False, with_password=True, apple=False):
    img = bytearray(b"\xff" * total)
    # descriptor
    desc_sig = 0x0FF0A55A
    struct.pack_into("<I", img, 0x10, desc_sig)
    # layout: Desc 0..0xFFF, ME 0x1000.., GbE, BIOS at top
    me_base, me_limit = 0x3000, 0x4FFFFF
    gbe_base, gbe_limit = 0x1000, 0x2FFF
    bios_base, bios_limit = 0x500000, total - 1
    frba = 0x40
    struct.pack_into("<I", img, 0x04, (frba >> 4) | (0 << 8) | ((0x60 >> 4) << 16) | (4 << 24))  # flmap0: fcba=?, frba
    # Simpler: set FLMAP0 fields precisely
    fcba, nc, frba, nr = 0x30, 1, 0x40, 4
    flmap0 = ((fcba >> 4) & 0xFF) | (((nc - 1) & 3) << 8) | (((frba >> 4) & 0xFF) << 16) | ((nr & 7) << 24)
    struct.pack_into("<I", img, 0x14, flmap0)
    fmba, nm, fpsba, isl = 0x80, 3, 0x100, 2
    flmap1 = ((fmba >> 4) & 0xFF) | ((nm & 7) << 8) | (((fpsba >> 4) & 0xFF) << 16) | ((isl & 0xFF) << 24)
    struct.pack_into("<I", img, 0x18, flmap1)
    fmsba, msl = 0x140, 1
    struct.pack_into("<I", img, 0x1C, ((fmsba >> 4) & 0xFF) | ((msl & 0xFF) << 8))
    # FLCOMP (component) at fcba: read freq nonzero => v2
    struct.pack_into("<I", img, fcba, (2 << 17) | (5 << 4) | 5)
    # region records at frba: [desc, bios, me, gbe, pdr]
    def regval(base, limit):
        return ((base >> 12) & 0x7FFF) | (((limit >> 12) & 0x7FFF) << 16)
    struct.pack_into("<I", img, frba + 0, regval(0, 0xFFF))                 # descriptor
    struct.pack_into("<I", img, frba + 4, regval(bios_base, bios_limit))    # BIOS
    struct.pack_into("<I", img, frba + 8, regval(me_base, me_limit))        # ME
    struct.pack_into("<I", img, frba + 12, regval(gbe_base, gbe_limit))     # GbE
    struct.pack_into("<I", img, frba + 16, 0x00007FFF)                      # PDR unused
    # masters at fmba (v2): bios master full
    struct.pack_into("<I", img, fmba + 0, 0x00000000 | (0xFFF << 8) | (0xFFF << 20))
    struct.pack_into("<I", img, fmba + 4, 0x00000000 | (0xFFF << 8) | (0xFFF << 20))
    struct.pack_into("<I", img, fmba + 8, 0x00000000 | (0xFFF << 8) | (0xFFF << 20))
    # straps blank
    # GbE MAC
    img[gbe_base:gbe_base + 6] = bytes([0x00, 0x1B, 0x21, 0xAA, 0xBB, 0xCC])
    # ME region
    me = build_me_region(me_limit - me_base + 1, bad_checksum=bad_me_checksum)
    img[me_base:me_base + len(me)] = me
    # BIOS region
    bios = build_bios_region(bios_limit - bios_base + 1, with_password=with_password)
    img[bios_base:bios_base + len(bios)] = bios
    if apple:
        img[bios_base + 0x1000:bios_base + 0x1004] = b"$SVS"
        img[bios_base + 0x1004:bios_base + 0x1044] = os.urandom(0x40)
        tag = b"Apple ROM Version\x00MBP81.88Z"
        img[bios_base + 0x2000:bios_base + 0x2000 + len(tag)] = tag
    return img


if __name__ == "__main__":
    good = build_full_image()
    open(os.path.join(OUT, "good_16mb.bin"), "wb").write(good)

    bad = build_full_image(bad_me_checksum=True)
    open(os.path.join(OUT, "bad_me_checksum.bin"), "wb").write(bad)

    nopw = build_full_image(with_password=False)
    open(os.path.join(OUT, "no_password.bin"), "wb").write(nopw)

    apple = build_full_image(total=8 << 20, apple=True)
    open(os.path.join(OUT, "apple_locked_8mb.bin"), "wb").write(apple)

    # a bare ME region
    open(os.path.join(OUT, "me_region_only.bin"), "wb").write(build_me_region(0x100000))

    # truncated dump
    open(os.path.join(OUT, "truncated.bin"), "wb").write(good[:0x400000])

    print("Wrote samples to", OUT)
    for f in sorted(os.listdir(OUT)):
        print("  ", f, os.path.getsize(os.path.join(OUT, f)))
