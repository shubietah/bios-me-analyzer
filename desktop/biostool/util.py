"""Small helpers shared by all modules."""
import hashlib
import math
import struct
import uuid


def u8(b, o):
    return b[o]


def u16(b, o):
    return struct.unpack_from("<H", b, o)[0]


def u32(b, o):
    return struct.unpack_from("<I", b, o)[0]


def u64(b, o):
    return struct.unpack_from("<Q", b, o)[0]


def guid_str(b, o=0):
    return str(uuid.UUID(bytes_le=bytes(b[o:o + 16]))).upper()


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def md5(b):
    return hashlib.md5(b).hexdigest()


def entropy(b, sample_limit=4 * 1024 * 1024):
    """Shannon entropy in bits/byte (0..8). Samples large buffers for speed."""
    if not b:
        return 0.0
    if len(b) > sample_limit:
        step = len(b) // sample_limit + 1
        b = bytes(b[::step])
    counts = [0] * 256
    for v in bytes(b):
        counts[v] += 1
    n = len(b)
    e = 0.0
    for c in counts:
        if c:
            p = c / n
            e -= p * math.log2(p)
    return e


def fill_ratio(b, pad=0xFF):
    """Fraction of bytes that are NOT padding (0..1)."""
    if not b:
        return 0.0
    return 1.0 - bytes(b).count(pad) / len(b)


def is_blank(b):
    bb = bytes(b)
    return bb.count(0xFF) == len(bb) or bb.count(0x00) == len(bb)


def hx(v, w=0):
    return "0x%0*X" % (w, v) if w else "0x%X" % v


def human(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return ("%d %s" % (n, unit)) if unit == "B" else ("%.2f %s" % (n, unit)).replace(".00 ", " ")
        n /= 1024.0


def printable_strings(b, min_len=6, limit=200):
    out, cur = [], bytearray()
    for v in bytes(b):
        if 32 <= v < 127:
            cur.append(v)
        else:
            if len(cur) >= min_len:
                out.append(cur.decode("ascii"))
                if len(out) >= limit:
                    return out
            cur = bytearray()
    if len(cur) >= min_len:
        out.append(cur.decode("ascii"))
    return out


def diff_ranges(a, b, merge_gap=16, max_ranges=5000):
    """Return list of (start, end_exclusive) where a and b differ. Fast block-based."""
    n = min(len(a), len(b))
    ranges = []
    blk = 4096
    i = 0
    ma, mb = memoryview(a), memoryview(b)
    while i < n:
        j = min(i + blk, n)
        if ma[i:j] != mb[i:j]:
            k = i
            while k < j:
                if a[k] != b[k]:
                    s = k
                    while k < j and a[k] != b[k]:
                        k += 1
                    if ranges and s - ranges[-1][1] <= merge_gap:
                        ranges[-1] = (ranges[-1][0], k)
                    else:
                        ranges.append((s, k))
                        if len(ranges) >= max_ranges:
                            return ranges, True
                else:
                    k += 1
        i = j
    if len(a) != len(b):
        ranges.append((n, max(len(a), len(b))))
    return ranges, False


def diff_count(a, b):
    n = min(len(a), len(b))
    if bytes(a[:n]) == bytes(b[:n]):
        return abs(len(a) - len(b))
    ia = int.from_bytes(bytes(a[:n]), "little")
    ib = int.from_bytes(bytes(b[:n]), "little")
    x = ia ^ ib
    # count non-zero bytes of x
    xb = x.to_bytes(n, "little")
    return n - xb.count(0) + abs(len(a) - len(b))
