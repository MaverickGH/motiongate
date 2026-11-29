"""Stream a portable MotionGate project and checksums into a ZIP archive."""
import hashlib
import json
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def pack(plan, target):
    checksums = {}
    with ZipFile(target, "w", allowZip64=True) as bundle:
        project = encode(plan["project"])
        bundle.writestr("project.json", project, compress_type=ZIP_DEFLATED)
        checksums["project.json"] = hashlib.sha256(project).hexdigest()
        bundle.writestr("assets/", b"")
        bundle.writestr("project-media/", b"")
        files = sorted(plan["files"].items())
        print("0/100", flush=True)
        for i, (name, source) in enumerate(files, 1):
            digest = hashlib.sha256()
            with Path(source).open("rb") as input_file, bundle.open(name, "w", force_zip64=True) as dest:
                while (chunk := input_file.read(1024 * 1024)):
                    digest.update(chunk)
                    dest.write(chunk)
            checksums[name] = digest.hexdigest()
            print(f"{i * 100 // len(files)}/100", flush=True)
        bundle.writestr("SHA256.json", encode(checksums), compress_type=ZIP_DEFLATED)
        bundle.writestr(
            "OPEN.txt",
            "Extract the complete archive. Run MotionGate from its skill folder:\n"
            "ruby scripts/preview_editor.rb --project /path/to/extracted/project.json\n",
            compress_type=ZIP_STORED,
        )


if __name__ == "__main__":
    pack(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")), Path(sys.argv[2]))
