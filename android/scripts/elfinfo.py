#!/usr/bin/env python3
"""Minimal ELF64 dynamic-section reader (DT_NEEDED / DT_SONAME / DT_RUNPATH).

Used to work out which of the Termux shared libraries the node binary really
loads, so the APK ships each library once under the exact name the linker asks
for instead of every versioned alias.
"""
import struct
import sys

DT_NEEDED, DT_STRTAB, DT_SONAME, DT_RPATH, DT_RUNPATH, DT_FLAGS_1 = 1, 5, 14, 15, 29, 0x6ffffffb
PT_LOAD, PT_DYNAMIC = 1, 2


def read(path):
    with open(path, "rb") as fh:
        data = fh.read()
    if data[:4] != b"\x7fELF" or data[4] != 2:
        raise ValueError(f"{path}: not an ELF64 file")
    e_type, e_machine = struct.unpack_from("<HH", data, 16)
    e_phoff, = struct.unpack_from("<Q", data, 32)
    e_phentsize, e_phnum = struct.unpack_from("<HH", data, 54)
    loads, dyn = [], None
    for i in range(e_phnum):
        off = e_phoff + i * e_phentsize
        p_type, _flags, p_offset, p_vaddr, _paddr, p_filesz = struct.unpack_from("<IIQQQQ", data, off)
        if p_type == PT_LOAD:
            loads.append((p_vaddr, p_offset, p_filesz))
        elif p_type == PT_DYNAMIC:
            dyn = (p_offset, p_filesz)
    info = {"type": e_type, "machine": e_machine, "needed": [], "soname": None, "runpath": None, "flags1": 0}
    if not dyn:
        return info
    entries = []
    for off in range(dyn[0], dyn[0] + dyn[1], 16):
        tag, val = struct.unpack_from("<qQ", data, off)
        if tag == 0:
            break
        entries.append((tag, val))
    strtab_vaddr = next(v for t, v in entries if t == DT_STRTAB)
    strtab = next(o + (strtab_vaddr - va) for va, o, sz in loads if va <= strtab_vaddr < va + sz)

    def string(offset):
        end = data.index(b"\0", strtab + offset)
        return data[strtab + offset:end].decode()

    for tag, val in entries:
        if tag == DT_NEEDED:
            info["needed"].append(string(val))
        elif tag == DT_SONAME:
            info["soname"] = string(val)
        elif tag in (DT_RUNPATH, DT_RPATH):
            info["runpath"] = string(val)
        elif tag == DT_FLAGS_1:
            info["flags1"] = val
    return info


if __name__ == "__main__":
    for path in sys.argv[1:]:
        print(path, read(path))
