#!/usr/bin/env python3
"""zipalign.py in.apk out.apk — выравнивает несжатые файлы по 4 байтам.
Без этого Android 11+ отказывается ставить APK с targetSdk 30 и выше."""
import struct, sys, zipfile

ALIGN = 4


def data_offset(raw, info):
    name, extra = struct.unpack('<HH', raw[info.header_offset + 26:info.header_offset + 30])
    return info.header_offset + 30 + name + extra


def main(src, dst):
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, 'w') as zout:
        for i in zin.infolist():
            o = zipfile.ZipInfo(i.filename, i.date_time)
            o.compress_type, o.external_attr = i.compress_type, i.external_attr
            if i.compress_type == zipfile.ZIP_STORED:
                start = zout.fp.tell() + 30 + len(i.filename.encode()) + 6
                pad = -start % ALIGN
                o.extra = struct.pack('<HHH', 0xD935, 2 + pad, ALIGN) + b'\0' * pad  # поле, которое понимает apksigner
            zout.writestr(o, zin.read(i))
    check(dst)


def check(path):
    raw = open(path, 'rb').read()
    with zipfile.ZipFile(path) as z:
        arsc = z.getinfo('resources.arsc')
        assert arsc.compress_type == zipfile.ZIP_STORED, 'resources.arsc должен лежать без сжатия'
        bad = [i.filename for i in z.infolist() if i.compress_type == zipfile.ZIP_STORED and data_offset(raw, i) % ALIGN]
        assert not bad, f'не выровнены: {bad}'
    print('выравнивание в порядке:', path)


if __name__ == '__main__':
    check(sys.argv[2]) if sys.argv[1] == '--check' else main(sys.argv[1], sys.argv[2])
