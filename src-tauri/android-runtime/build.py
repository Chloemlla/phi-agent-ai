"""Build the APK's self-contained PRoot engine with a stock Android NDK.

No Termux installation, bootstrap, prefix or package repositories are used.
The Android-compatible PRoot fork and talloc are built from pinned sources.
"""

import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request

HERE = Path(__file__).resolve().parent
CACHE = HERE / ".cache"
SOURCES = {
    "proot": (
        "https://codeload.github.com/termux/proot/tar.gz/refs/tags/v5.1.107.104",
        "9d9d0901d6838c4f8d09240c69c40417e59c13dd836f77c12cfdb74ab97665dd",
    ),
    "talloc": (
        "https://www.samba.org/ftp/talloc/talloc-2.4.3.tar.gz",
        "dc46c40b9f46bb34dd97fe41f548b0e8b247b77a918576733c528e83abd854dd",
    ),
}
ABIS = ("arm64-v8a", "armeabi-v7a", "x86_64", "x86")


def sources():
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, (url, digest) in SOURCES.items():
        archive = CACHE / f"{name}.tar.gz"
        if not archive.exists() or hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
            print(f"Downloading {name} sources", flush=True)
            with urllib.request.urlopen(url, timeout=120) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise RuntimeError(f"Source checksum mismatch: {name}")
            archive.write_bytes(data)
        destination = CACHE / name
        if destination.exists():
            continue
        destination.mkdir()
        with tarfile.open(archive) as bundle:
            for member in bundle.getmembers():
                # Upstream tarballs have one versioned enclosing directory.
                parts = Path(member.name).parts[1:]
                if not parts:
                    continue
                member.name = Path(*parts).as_posix()
                bundle.extract(member, destination, filter="data")
    makefile = (CACHE / "proot/src/GNUmakefile").read_text()
    objects = makefile.split("OBJECTS +=", 1)[1].split("define define_from_arch.h", 1)[0]
    names = re.findall(r"[\w/-]+\.o", objects)
    source_list = "set(PROOT_SOURCES\n" + "".join(
        f'  "{(CACHE / "proot/src" / (name[:-2] + ".c")).as_posix()}"\n'
        for name in names
    ) + ")\n"
    (CACHE / "proot-sources.cmake").write_text(source_list)


def loader_info(nm, loader, output):
    symbols = subprocess.check_output([nm, "--defined-only", loader], text=True)
    values = {}
    for line in symbols.splitlines():
        parts = line.split()
        if len(parts) == 3 and parts[2] in ("_start", "pokedata_workaround"):
            values[parts[2]] = int(parts[0], 16)
    offset = values["pokedata_workaround"] - values["_start"]
    Path(output).write_text(
        f"#include <unistd.h>\nconst ssize_t offset_to_pokedata_workaround = {offset};\n"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--loader-info", nargs=3, metavar=("NM", "LOADER", "OUTPUT"))
    parser.add_argument("--ndk", default=os.environ.get("NDK_HOME") or os.environ.get("ANDROID_NDK_HOME"))
    parser.add_argument("--sdk", default=os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT"))
    parser.add_argument("--output", type=Path)
    parser.add_argument("--assets", type=Path)
    parser.add_argument("--abis", nargs="+", choices=ABIS, default=list(ABIS))
    parser.add_argument("--sources-only", action="store_true")
    args = parser.parse_args()
    if args.loader_info:
        loader_info(*args.loader_info)
        return
    sources()
    if args.sources_only:
        return
    ndk = Path(args.ndk) if args.ndk else Path(args.sdk or "") / "ndk/27.2.12479018"
    toolchain = ndk.resolve() / "build/cmake/android.toolchain.cmake"
    if not toolchain.is_file():
        parser.error("Set NDK_HOME or install Android NDK 27.2.12479018 in the SDK")
    if not args.output:
        parser.error("--output is required")
    if args.assets:
        notices = args.assets / "linux-runtime"
        notices.mkdir(parents=True, exist_ok=True)
        (notices / "NOTICE").write_text(
            "PRoot 5.1.107.104 (GPL-2.0-or-later), statically linked with talloc 2.4.3 (LGPL-3.0-or-later).\n"
            + "\n".join(f"{name}: {url}\nSHA-256: {digest}" for name, (url, digest) in SOURCES.items())
            + "\nBuild recipe and modifications: src-tauri/android-runtime/ in phi-agent (GPL-3.0-only).\n"
        )
        for name in SOURCES:
            for pattern in ("COPYING*", "LICENSE*"):
                for license_file in (CACHE / name).glob(pattern):
                    if license_file.is_file():
                        shutil.copy2(license_file, notices / f"{name}-{license_file.name}")
    cmake = shutil.which("cmake")
    if not cmake and args.sdk:
        candidates = sorted((Path(args.sdk) / "cmake").glob("*/bin/cmake*"))
        cmake = str(candidates[-1]) if candidates else None
    if not cmake:
        parser.error("Install CMake and Ninja (or an available CMake build tool)")
    for abi in args.abis:
        build = CACHE / "build" / abi
        configure = [cmake, "-S", str(HERE), "-B", str(build),
            f"-DCMAKE_TOOLCHAIN_FILE={toolchain}", f"-DANDROID_ABI={abi}",
            "-DANDROID_PLATFORM=android-24", "-DCMAKE_BUILD_TYPE=Release",
            f"-DENGINE_SOURCES={CACHE.as_posix()}",
            f"-DCMAKE_INSTALL_PREFIX={(args.output.resolve() / abi).as_posix()}"]
        if shutil.which("ninja"):
            configure += ["-G", "Ninja"]
        subprocess.run(configure, check=True)
        subprocess.run([cmake, "--build", str(build), "--parallel", "2"], check=True)
        subprocess.run([cmake, "--install", str(build)], check=True)


if __name__ == "__main__":
    main()
