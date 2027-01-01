#!/usr/bin/env python3
"""Pure-Python Spec-Compliant Fedora RPM v4 Binary Package Builder for Grapital Rumble.

Generates a real installable Fedora `.rpm` (validated by /usr/bin/rpm & python3-rpm)
containing the entire Grapital Rumble game, hardware-accelerated fullscreen launcher,
desktop entry, and 256x256 PNG app icon.
"""
import gzip
import hashlib
import io
import os
import stat
import struct
import sys
import time

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(PROJECT_DIR, 'dist')

PKG_NAME = 'grapital-rumble'
PKG_VERSION = '1.0.0'
PKG_RELEASE = '1'
PKG_ARCH = 'noarch'
PKG_SUMMARY = 'Grapital Rumble — 3D Brawler Battle Royale'
PKG_DESC = (
    'Rumbleverse-style 3D Brawler Battle Royale set across 1.36 km Grapital City. '
    'Features hardware-accelerated fullscreen native launch, 12 special moves, '
    'Ultra AI bots, Golden Supply Drops, Tactical Map, and full OST.'
)
PKG_LICENSE = 'MIT'
PKG_GROUP = 'Amusements/Games'

# RPM Header Type Constants
RPM_CHAR_TYPE = 1
RPM_INT8_TYPE = 2
RPM_INT16_TYPE = 3
RPM_INT32_TYPE = 4
RPM_INT64_TYPE = 5
RPM_STRING_TYPE = 6
RPM_BIN_TYPE = 7
RPM_STRING_ARRAY_TYPE = 8
RPM_I18NSTRING_TYPE = 9

# RPM Dependency Flags
RPMSENSE_LESS = 1 << 1
RPMSENSE_GREATER = 1 << 2
RPMSENSE_EQUAL = 1 << 3
RPMSENSE_RPMLIB = 1 << 24


def pad_to(buf: bytearray, align: int):
    rem = len(buf) % align
    if rem:
        buf.extend(b'\x00' * (align - rem))


def build_header_section(entries, immutable_tag):
    """Encode an RPM header structure with immutable region tag (62 for sig, 63 for main)."""
    # Sort tags ascending as required by RPM specification
    entries = sorted(entries, key=lambda e: e[0])

    data = bytearray()
    index = bytearray()

    def encode_entry(tag, rtype, val):
        if rtype == RPM_INT16_TYPE:
            pad_to(data, 2)
            offset = len(data)
            vals = val if isinstance(val, (list, tuple)) else [val]
            for v in vals:
                data.extend(struct.pack('>H', v))
            count = len(vals)
        elif rtype == RPM_INT32_TYPE:
            pad_to(data, 4)
            offset = len(data)
            vals = val if isinstance(val, (list, tuple)) else [val]
            for v in vals:
                data.extend(struct.pack('>I', v))
            count = len(vals)
        elif rtype == RPM_INT64_TYPE:
            pad_to(data, 8)
            offset = len(data)
            vals = val if isinstance(val, (list, tuple)) else [val]
            for v in vals:
                data.extend(struct.pack('>Q', v))
            count = len(vals)
        elif rtype in (RPM_STRING_TYPE, RPM_I18NSTRING_TYPE):
            offset = len(data)
            b = val.encode('utf-8') if isinstance(val, str) else val
            data.extend(b + b'\x00')
            count = 1
        elif rtype == RPM_STRING_ARRAY_TYPE:
            offset = len(data)
            for s in val:
                b = s.encode('utf-8') if isinstance(s, str) else s
                data.extend(b + b'\x00')
            count = len(val)
        elif rtype == RPM_BIN_TYPE:
            offset = len(data)
            data.extend(val)
            count = len(val)
        else:
            raise ValueError(f'Unsupported RPM type {rtype}')
        return struct.pack('>IIII', tag, rtype, offset, count)

    for tag, rtype, val in entries:
        index.extend(encode_entry(tag, rtype, val))

    # Append immutable region tag pointing back over all index entries (standard RPM v4)
    n_entries = len(entries) + 1
    region_offset = len(data)
    region_trailer = struct.pack('>iiii', immutable_tag, RPM_BIN_TYPE, -(n_entries * 16), 16)
    data.extend(region_trailer)
    region_idx = struct.pack('>IIII', immutable_tag, RPM_BIN_TYPE, region_offset, 16)

    # Region tag goes FIRST in the index table
    full_index = region_idx + index
    header_magic = b'\x8e\xad\xe8\x01\x00\x00\x00\x00'
    header_counts = struct.pack('>II', n_entries, len(data))
    return header_magic + header_counts + full_index + bytes(data)


def build_cpio_newc(files):
    """Build an SVR4 newc (070701) CPIO archive from list of file dicts."""
    out = bytearray()
    ino = 1
    for f in files:
        cpio_name = ('.' + f['install_path']).encode('utf-8') + b'\x00'
        content = f['content']
        mode = f['mode']
        mtime = f['mtime']
        fsize = len(content)
        hdr = (
            f'070701'
            f'{ino:08X}'
            f'{mode:08X}'
            f'{0:08X}'          # uid
            f'{0:08X}'          # gid
            f'{1:08X}'          # nlink
            f'{mtime:08X}'
            f'{fsize:08X}'
            f'{0:08X}'          # devmajor
            f'{0:08X}'          # devminor
            f'{0:08X}'          # rdevmajor
            f'{0:08X}'          # rdevminor
            f'{len(cpio_name):08X}'
            f'{0:08X}'          # check
        ).encode('ascii')
        out.extend(hdr)
        out.extend(cpio_name)
        pad_to(out, 4)
        out.extend(content)
        pad_to(out, 4)
        ino += 1

    # Standard TRAILER!!! record
    trailer_name = b'TRAILER!!!\x00'
    hdr = (
        f'070701'
        f'{0:08X}{0:08X}{0:08X}{0:08X}{1:08X}{0:08X}{0:08X}'
        f'{0:08X}{0:08X}{0:08X}{0:08X}{len(trailer_name):08X}{0:08X}'
    ).encode('ascii')
    out.extend(hdr)
    out.extend(trailer_name)
    pad_to(out, 4)
    return bytes(out)


def collect_files():
    """Collect all application files to install in the RPM."""
    items = []
    now = int(time.time())

    def add_file(src_path, install_path, mode=0o100644):
        with open(src_path, 'rb') as fp:
            content = fp.read()
        st = os.stat(src_path)
        items.append({
            'install_path': install_path,
            'content': content,
            'mode': mode,
            'mtime': int(st.st_mtime) or now,
            'sha256': hashlib.sha256(content).hexdigest(),
        })

    # 1. Native fullscreen launcher, desktop file, and icon
    add_file(
        os.path.join(PROJECT_DIR, 'packaging', 'grapital-rumble-launcher.py'),
        '/usr/bin/grapital-rumble',
        mode=0o100755,
    )
    add_file(
        os.path.join(PROJECT_DIR, 'packaging', 'grapital-rumble.desktop'),
        '/usr/share/applications/grapital-rumble.desktop',
        mode=0o100644,
    )
    add_file(
        os.path.join(PROJECT_DIR, 'packaging', 'grapital-rumble.png'),
        '/usr/share/icons/hicolor/256x256/apps/grapital-rumble.png',
        mode=0o100644,
    )

    # 2. Core game files under /usr/share/grapital-rumble/
    for top_file in ('index.html', 'style.css', 'vercel.json'):
        p = os.path.join(PROJECT_DIR, top_file)
        if os.path.isfile(p):
            add_file(p, f'/usr/share/grapital-rumble/{top_file}', mode=0o100644)

    for folder in ('src', 'vendor', 'assets'):
        root_dir = os.path.join(PROJECT_DIR, folder)
        if not os.path.isdir(root_dir):
            continue
        for dirpath, dirnames, filenames in os.walk(root_dir):
            dirnames.sort()
            dirnames[:] = [d for d in dirnames if d != '__pycache__']
            for fn in sorted(filenames):
                if fn.endswith('.pyc'):
                    continue
                full = os.path.join(dirpath, fn)
                rel = os.path.relpath(full, PROJECT_DIR).replace(os.sep, '/')
                add_file(full, f'/usr/share/grapital-rumble/{rel}', mode=0o100644)

    items.sort(key=lambda x: x['install_path'])
    return items


def build_rpm(version=PKG_VERSION, release=PKG_RELEASE):
    os.makedirs(DIST_DIR, exist_ok=True)
    files = collect_files()
    now = int(time.time())

    # Build directory table + per-file arrays
    dir_list = []
    dir_map = {}
    dir_indexes = []
    basenames = []
    file_sizes = []
    file_modes = []
    file_rdevs = []
    file_mtimes = []
    file_digests = []
    file_linktos = []
    file_flags = []
    file_users = []
    file_groups = []
    total_size = 0

    for f in files:
        dname = os.path.dirname(f['install_path'])
        if not dname.endswith('/'):
            dname += '/'
        bname = os.path.basename(f['install_path'])
        if dname not in dir_map:
            dir_map[dname] = len(dir_list)
            dir_list.append(dname)
        dir_indexes.append(dir_map[dname])
        basenames.append(bname)
        sz = len(f['content'])
        total_size += sz
        file_sizes.append(sz)
        file_modes.append(f['mode'])
        file_rdevs.append(0)
        file_mtimes.append(f['mtime'])
        file_digests.append(f['sha256'])
        file_linktos.append('')
        file_flags.append(0)
        file_users.append('root')
        file_groups.append('root')

    # Build gzipped SVR4 newc CPIO payload
    cpio_raw = build_cpio_newc(files)
    gz_buf = io.BytesIO()
    with gzip.GzipFile(fileobj=gz_buf, mode='wb', compresslevel=6, mtime=now) as gz:
        gz.write(cpio_raw)
    payload_gz = gz_buf.getvalue()
    payload_sha256 = hashlib.sha256(payload_gz).hexdigest()
    payload_sha256_alt = hashlib.sha256(cpio_raw).hexdigest()

    # Main RPM Header (tags sorted strictly ascending)
    main_entries = [
        (1000, RPM_STRING_TYPE, PKG_NAME),                         # NAME
        (1001, RPM_STRING_TYPE, version),                          # VERSION
        (1002, RPM_STRING_TYPE, release),                          # RELEASE
        (1004, RPM_I18NSTRING_TYPE, PKG_SUMMARY),                  # SUMMARY
        (1005, RPM_I18NSTRING_TYPE, PKG_DESC),                     # DESCRIPTION
        (1006, RPM_INT32_TYPE, now),                               # BUILDTIME
        (1007, RPM_STRING_TYPE, 'grapital-builder'),               # BUILDHOST
        (1009, RPM_INT32_TYPE, total_size),                        # SIZE
        (1014, RPM_STRING_TYPE, PKG_LICENSE),                      # LICENSE
        (1016, RPM_I18NSTRING_TYPE, PKG_GROUP),                    # GROUP
        (1021, RPM_STRING_TYPE, 'linux'),                          # OS
        (1022, RPM_STRING_TYPE, PKG_ARCH),                         # ARCH
        (1028, RPM_INT32_TYPE, file_sizes),                        # FILESIZES
        (1030, RPM_INT16_TYPE, file_modes),                        # FILEMODES
        (1033, RPM_INT16_TYPE, file_rdevs),                        # FILERDEVS
        (1034, RPM_INT32_TYPE, file_mtimes),                       # FILEMTIMES
        (1035, RPM_STRING_ARRAY_TYPE, file_digests),               # FILEDIGESTS
        (1036, RPM_STRING_ARRAY_TYPE, file_linktos),               # FILELINKTOS
        (1037, RPM_INT32_TYPE, file_flags),                        # FILEFLAGS
        (1039, RPM_STRING_ARRAY_TYPE, file_users),                 # FILEUSERNAME
        (1040, RPM_STRING_ARRAY_TYPE, file_groups),                # FILEGROUPNAME
        (1047, RPM_STRING_ARRAY_TYPE, [PKG_NAME]),                 # PROVIDENAME
        (1048, RPM_INT32_TYPE, [0, RPMSENSE_RPMLIB | RPMSENSE_LESS | RPMSENSE_EQUAL]),  # REQUIREFLAGS
        (1049, RPM_STRING_ARRAY_TYPE, ['python3', 'rpmlib(FileDigests)']),              # REQUIRENAME
        (1050, RPM_STRING_ARRAY_TYPE, ['', '4.6.0-1']),                                 # REQUIREVERSION
        (1112, RPM_INT32_TYPE, [RPMSENSE_EQUAL]),                  # PROVIDEFLAGS
        (1113, RPM_STRING_ARRAY_TYPE, [f'{version}-{release}']),   # PROVIDEVERSION
        (1116, RPM_INT32_TYPE, dir_indexes),                       # DIRINDEXES
        (1117, RPM_STRING_ARRAY_TYPE, basenames),                  # BASENAMES
        (1118, RPM_STRING_ARRAY_TYPE, dir_list),                   # DIRNAMES
        (1124, RPM_STRING_TYPE, 'cpio'),                           # PAYLOADFORMAT
        (1125, RPM_STRING_TYPE, 'gzip'),                           # PAYLOADCOMPRESSOR
        (1126, RPM_STRING_TYPE, '6'),                              # PAYLOADFLAGS
        (5011, RPM_INT32_TYPE, 8),                                 # FILEDIGESTALGO = SHA256
        (5092, RPM_STRING_ARRAY_TYPE, [payload_sha256]),           # PAYLOADSHA256
        (5093, RPM_INT32_TYPE, 8),                                 # PAYLOADSHA256ALGO = SHA256
        (5097, RPM_STRING_ARRAY_TYPE, [payload_sha256_alt]),       # PAYLOADSHA256ALT
    ]
    main_header = build_header_section(main_entries, immutable_tag=63)

    # Signature Header digests
    hdr_sha1 = hashlib.sha1(main_header).hexdigest()
    hdr_sha256 = hashlib.sha256(main_header).hexdigest()
    hp_md5 = hashlib.md5(main_header + payload_gz).digest()
    hp_size = len(main_header) + len(payload_gz)

    sig_entries = [
        (269, RPM_STRING_TYPE, hdr_sha1),          # RPMSIGTAG_SHA1
        (273, RPM_STRING_TYPE, hdr_sha256),        # RPMSIGTAG_SHA256
        (1000, RPM_INT32_TYPE, hp_size),           # RPMSIGTAG_SIZE
        (1004, RPM_BIN_TYPE, hp_md5),              # RPMSIGTAG_MD5
        (1007, RPM_INT32_TYPE, len(cpio_raw)),     # RPMSIGTAG_PAYLOADSIZE
    ]
    sig_header = bytearray(build_header_section(sig_entries, immutable_tag=62))
    pad_to(sig_header, 8)

    # 96-byte RPM v3.0 Binary Lead (archnum=255 for noarch, osnum=1 for Linux, sigtype=5)
    nevra = f'{PKG_NAME}-{version}-{release}.{PKG_ARCH}'.encode('ascii')[:65]
    nevra_padded = nevra + b'\x00' * (66 - len(nevra))
    lead = struct.pack('>4sBBHH66sHH16s', b'\xed\xab\xee\xdb', 3, 0, 0, 255, nevra_padded, 1, 5, b'\x00' * 16)
    assert len(lead) == 96

    out_path = os.path.join(DIST_DIR, f'{PKG_NAME}-{version}-{release}.{PKG_ARCH}.rpm')
    with open(out_path, 'wb') as fp:
        fp.write(lead)
        fp.write(sig_header)
        fp.write(main_header)
        fp.write(payload_gz)

    mb = os.path.getsize(out_path) / (1024 * 1024)
    print(f'Built RPM: {out_path} ({mb:.2f} MB, {len(files)} files)')
    return out_path


if __name__ == '__main__':
    ver = sys.argv[1] if len(sys.argv) > 1 else PKG_VERSION
    rel = sys.argv[2] if len(sys.argv) > 2 else PKG_RELEASE
    build_rpm(ver, rel)
