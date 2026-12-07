"""Pack a compiled addon folder into one embedded VPK and verify every file byte for byte."""
import sys
from pathlib import Path


def main(directory, output):
    import vpk
    directory, output = Path(directory).resolve(), Path(output).resolve()
    files = sorted(p for p in directory.rglob("*") if p.is_file())
    if not files:
        raise SystemExit(f"no compiled files in {directory}")
    if output.exists():
        raise SystemExit(f"refusing to overwrite {output}")
    new = vpk.new(str(directory))
    new.save(str(output))
    archive = vpk.open(str(output))
    expected = {p.relative_to(directory).as_posix(): p for p in files}
    if set(archive) != set(expected):
        raise SystemExit("packed paths differ from compiler output")
    for name, path in expected.items():
        with archive[name] as handle:
            if handle.read() != path.read_bytes():
                raise SystemExit(f"packed file differs: {name}")
    print(f"Verified {len(expected)} files: {output}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
